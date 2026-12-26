const API = "http://localhost:8000";
const KEY = "nobaitCombinedAudit";
const MAX_PAGE_AREAS = 6;
const MAX_CART_AREAS = 50;
const MAX_REQUESTS = 80;
let busy = false;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function save(job, message) {
  if (message !== undefined) job.message = message;
  job.updatedAt = Date.now();
  await chrome.storage.session.set({ [KEY]: job });
}

async function activeTab(job, expectedUrl) {
  const [tab] = await chrome.tabs.query({ active: true, windowId: job.windowId });
  if (!tab || tab.id !== job.tabId || (expectedUrl && tab.url !== expectedUrl)) {
    throw new Error("The audited tab changed. Start a new scan on the intended page.");
  }
  return tab;
}

async function send(job, message) {
  try {
    return await chrome.tabs.sendMessage(job.tabId, message);
  } catch (_) {
    return null;
  }
}

function newPage(scope, url) {
  return {
    scope, url, findings: [], sections: [], visited: 0,
    analyzedSections: 0, uniqueElements: 0, complete: false,
    reason: "", evidenceSize: 0, omittedEvidence: 0
  };
}

async function screenshot(job, url) {
  await activeTab(job, url);
  const data = await chrome.tabs.captureVisibleTab(job.windowId, {
    format: "jpeg", quality: 60
  });
  await activeTab(job, url);
  return data;
}

function addEvidence(page, data, y) {
  const max = page.scope === "Cart" ? 4000000 : 1400000;
  const section = { y, screenshot: "", analyzed: false };
  if (data && page.evidenceSize + data.length <= max) {
    page.evidenceSize += data.length;
    section.screenshot = data;
  } else {
    page.omittedEvidence++;
  }
  page.sections.push(section);
  return section;
}

async function analyze(job, page, elements, data, y, seen) {
  const fresh = elements.filter(e => typeof e.id === "string" && !seen.has(e.id));
  if (!fresh.length) return false;
  const section = addEvidence(page, data, y);
  for (let i = 0; i < fresh.length; i += 80) {
    if (job.requests >= MAX_REQUESTS) throw new Error("API request safety limit reached.");
    const batch = fresh.slice(i, i + 80);
    job.requests++;
    await save(job, `Analyzing ${page.scope.toLowerCase()} area ${page.visited}...`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    let response;
    try {
      response = await fetch(API + "/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          url: page.url, screenshot_base64: data, elements: batch
        })
      });
      if (!response.ok) throw new Error(`Backend returned ${response.status}.`);
      const result = await response.json();
      if (!Array.isArray(result.findings)) throw new Error("Invalid backend response.");
      const valid = new Set(batch.map(e => e.id));
      for (const finding of result.findings) {
        if (!finding || !valid.has(finding.element_id) || typeof finding.pattern !== "string") continue;
        const exists = page.findings.some(f => f.element_id === finding.element_id && f.pattern === finding.pattern);
        if (exists) continue;
        const cart = page.scope === "Cart";
        const allowed = ["uncheck_checkbox", "neutralize_text", "highlight"];
        page.findings.push({
          element_id: finding.element_id,
          pattern: finding.pattern.slice(0, 120),
          severity: ["low","medium","high"].includes(finding.severity) ? finding.severity : "low",
          explanation: String(finding.explanation || "").slice(0, 1000),
          action: cart || !allowed.includes(finding.action) ? "highlight" : finding.action,
          replacement_text: cart ? null : (typeof finding.replacement_text === "string" ? finding.replacement_text.slice(0, 300) : null),
          estimated_savings: cart ? 0 : Math.max(0, Number.isFinite(finding.estimated_savings) ? finding.estimated_savings : 0)
        });
      }
      batch.forEach(e => seen.add(e.id));
      page.uniqueElements = seen.size;
    } finally { clearTimeout(timeout); }
  }
  section.analyzed = true;
  page.analyzedSections++;
  await save(job);
  return true;
}

async function scanPurchase(job, url) {
  const page = newPage("Page", url);
  job.pages.push(page);
  const seen = new Set();
  let original = null;
  try {
    original = await send(job, { type: "NB_PAGE_INFO" });
    if (!original) throw new Error("Refresh the webpage so the NoBait content script can respond.");
    const plan = await send(job, { type: "NB_PURCHASE_PLAN" });
    if (!plan || !Array.isArray(plan.targets) || !Array.isArray(plan.ids)) {
      throw new Error("Focused purchase detection is not responding.");
    }
    for (const target of plan.targets.slice(0, MAX_PAGE_AREAS)) {
      await activeTab(job, url);
      page.visited++;
      await save(job, `Checking purchase/payment area ${page.visited}/${Math.min(plan.targets.length, MAX_PAGE_AREAS)}...`);
      const view = await send(job, {
        type: "NB_TARGET_SCROLL", id: target.id, y: target.y
      });
      if (!view) throw new Error("Could not reach purchase controls.");
      const dom = await send(job, { type: "NB_PURCHASE_COLLECT" });
      if (!dom) throw new Error("Could not collect purchase controls.");
      if (!(dom.elements || []).some(e => !seen.has(e.id))) continue;
      await analyze(job, page, dom.elements, await screenshot(job, url), view.scrollY, seen);
    }
    page.complete = plan.ids.every(id => seen.has(id));
    page.reason = !plan.ids.length
      ? "No matching purchase/payment controls were found; no unrelated sections were scanned."
      : page.complete
        ? "All identified purchase/payment controls were checked."
        : "Some purchase controls were not reached, or the six-area limit was reached.";
  } catch (err) {
    page.complete = false;
    page.reason = err.message || "Purchase scan interrupted.";
  } finally {
    try {
      await activeTab(job, url);
      if (original) await send(job, {
        type: "NB_RESTORE_SCROLL", y: original.scrollY, x: original.scrollX
      });
      if (page.findings.length) await send(job, {
        type: "HIGHLIGHT_FINDINGS", findings: page.findings
      });
    } catch (_) {}
    await save(job);
  }
  return page;
}

async function scanCart(job, url) {
  const page = newPage("Cart", url);
  job.pages.push(page);
  const seen = new Set();
  let started = false;
  try {
    let view = await send(job, { type: "NB_CART_START" });
    if (!view) throw new Error("Cart content script did not respond.");
    started = true;
    for (let i = 0; i < MAX_CART_AREAS; i++) {
      await activeTab(job, url);
      page.visited++;
      await save(job, `Automatically checking cart area ${page.visited}...`);
      const dom = await send(job, { type: "NB_CART_COLLECT" });
      if (!dom) throw new Error("Could not collect cart evidence.");
      if ((dom.elements || []).some(e => !seen.has(e.id))) {
        await analyze(job, page, dom.elements, await screenshot(job, url), view.position, seen);
      }
      if (view.atEnd) {
        page.complete = seen.size > 0;
        page.reason = seen.size
          ? "Reached end of the recognized, loaded cart area."
          : "No cart evidence elements were recognized by the scanner.";
        break;
      }
      const previous = view.position;
      view = await send(job, { type: "NB_CART_NEXT" });
      if (!view) throw new Error("Could not continue scrolling cart.");
      if (view.position <= previous && !view.atEnd) {
        page.reason = "Cart stopped scrolling before reaching the end.";
        break;
      }
    }
    if (!page.reason) page.reason = "Cart area safety limit reached.";
  } catch (err) {
    page.complete = false;
    page.reason = err.message || "Cart scan interrupted.";
  } finally {
    try {
      await activeTab(job, url);
      if (started) await send(job, { type: "NB_CART_RESTORE" });
      if (page.findings.length) await send(job, {
        type: "HIGHLIGHT_FINDINGS", findings: page.findings
      });
    } catch (_) {}
    await save(job);
  }
  return page;
}

function sameCartRoute(actual, target) {
  try {
    const a = new URL(actual), b = new URL(target);
    return a.origin === b.origin && a.pathname === b.pathname &&
      a.hash.split("?")[0] === b.hash.split("?")[0];
  } catch (_) { return false; }
}

async function openCart(job, target, original) {
  const dest = new URL(target);
  if (!["http:", "https:"].includes(dest.protocol) || dest.origin !== new URL(original).origin) {
    throw new Error("No safe same-site cart route was found.");
  }
  await activeTab(job, original);
  await save(job, "Opening the full cart automatically...");
  await chrome.tabs.update(job.tabId, { url: target });
  for (let i = 0; i < 40; i++) {
    await delay(500);
    const active = await activeTab(job);
    if (active.status === "complete" && sameCartRoute(active.url, target)) {
      const info = await send(job, { type: "NB_CART_DESTINATION" });
      if (info && info.alreadyCart) return active.url;
    }
  }
  throw new Error("The cart did not open at the expected route. No checkout or login page was scanned.");
}

async function audit(tabId, windowId) {
  const job = { tabId, windowId, status: "running", pages: [], requests: 0,
    originalUrl: "", cartStatus: "Pending", message: "Preparing focused scan..." };
  try {
    await save(job);
    const initial = await activeTab(job);
    if (!/^https?:\/\//i.test(initial.url || "")) throw new Error("Open a regular HTTP or HTTPS webpage.");
    job.originalUrl = initial.url;
    const destination = await send(job, { type: "NB_CART_DESTINATION" });
    if (!destination) throw new Error("Refresh the webpage and reload NoBait if needed.");
    if (destination.alreadyCart) {
      await scanCart(job, initial.url);
      job.cartStatus = "Cart scanned directly.";
    } else {
      await scanPurchase(job, initial.url);
      if (destination.available && destination.url) {
        if (/\/(checkout|payment|billing)(\/|$)/i.test(new URL(initial.url).pathname)) {
          job.cartStatus = "Cart navigation skipped to avoid interrupting checkout or payment.";
        } else {
          try {
            const cartUrl = await openCart(job, destination.url, initial.url);
            await scanCart(job, cartUrl);
            job.cartStatus = "Cart opened automatically and checked.";
          } catch (err) {
            job.cartStatus = err.message;
          }
        }
      } else {
        job.cartStatus = "No safe same-site cart link was found.";
      }
    }
    const analyzed = job.pages.reduce((n,p) => n+p.analyzedSections, 0);
    const cartAttempt = destination.alreadyCart || destination.available;
    const cartOK = !cartAttempt || job.pages.some(p => p.scope === "Cart" && p.complete);
    job.status = analyzed && job.pages.every(p => p.complete) && cartOK ? "scanned" : "partial";
    const count = job.pages.reduce((n,p) => n+p.findings.length, 0);
    await save(job, `${count} suspected patterns. ${analyzed} areas analyzed. ${job.cartStatus}`);
  } catch (err) {
    job.status = job.pages.length ? "partial" : "error";
    await save(job, err.message || "Scan failed.");
  } finally { busy = false; }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type !== "NB_START_COMBINED_SCAN") return false;
  if (busy) {
    respond({ ok: false, error: "A scan is already running." });
    return false;
  }
  if (!Number.isInteger(message.tabId) || !Number.isInteger(message.windowId)) {
    respond({ ok: false, error: "No active webpage found." });
    return false;
  }
  busy = true;
  // Send acknowledgement immediately; session storage preserves progress when the popup closes.
  respond({ ok: true });
  void audit(message.tabId, message.windowId);
  return false;
});
