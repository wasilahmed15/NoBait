const API = "http://localhost:8000";
const KEY = "nobaitCombinedAudit";
const scanBtn = document.getElementById("scan-btn");
const fixBtn = document.getElementById("fix-btn");
const exportBtn = document.getElementById("export-btn");
const statusBadge = document.getElementById("status-badge");
const statusText = document.getElementById("status-text");
const patternCount = document.getElementById("pattern-count");
const savingsCount = document.getElementById("savings-count");
const section = document.getElementById("findings-section");
const list = document.getElementById("findings-list");
let currentJob = null;

function status(label, type, message) {
  statusBadge.textContent = label;
  statusBadge.className = "badge " + type;
  statusText.textContent = message;
}
async function active() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  return tab;
}
function running(job) {
  return job?.status === "running" && Date.now() - job.updatedAt < 65000;
}
function render(job) {
  if (!job) return;
  currentJob = job;
  const isRunning = running(job);
  const rows = job.pages.flatMap(p => p.findings.map(f => ({ f, scope: p.scope })));
  const amounts = new Map();
  for (const { f, scope } of rows) {
    const k = scope + ":" + f.element_id;
    amounts.set(k, Math.max(amounts.get(k) || 0, f.estimated_savings || 0));
  }
  patternCount.textContent = rows.length;
  savingsCount.textContent = "\u20b9" + Array.from(amounts.values()).reduce((a,b) => a+b,0);
  list.replaceChildren();
  for (const {f, scope} of rows) {
    const li = document.createElement("li");
    li.className = "finding-item " + f.severity;
    const top = document.createElement("div");
    top.className = "finding-top";
    const title = document.createElement("span");
    title.textContent = scope + " · " + f.pattern;
    top.append(title);
    const desc = document.createElement("div");
    desc.className = "finding-desc";
    desc.textContent = f.explanation;
    li.append(top, desc);
    list.append(li);
  }
  section.classList.toggle("hidden", !rows.length);
  scanBtn.disabled = isRunning;
  exportBtn.disabled = isRunning || !job.pages.length;
  fixBtn.disabled = isRunning || job.pages.length !== 1 || job.pages[0].scope !== "Page" ||
    !job.pages[0].findings.some(f => f.action === "uncheck_checkbox" || f.action === "neutralize_text");
  const state = isRunning ? "Scanning" :
    job.status === "scanned" ? "Scanned" : job.status === "error" ? "Error" : "Partial";
  let message = job.status === "running" && !isRunning
    ? "Scan interrupted. Start a new scan; captured evidence remains available."
    : job.message;
  if (!isRunning && job.pages.some(p => p.scope === "Cart")) {
    message += " Cart findings are read-only; Auto-Fix is disabled for the combined audit.";
  }
  status(state, isRunning ? "scanning" : state === "Scanned" ? "done" : "error", message);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes[KEY]) render(changes[KEY].newValue);
});
chrome.storage.session.get(KEY).then(result => render(result[KEY]));
setInterval(() => {
  if (currentJob?.status === "running") render(currentJob);
}, 3000);

scanBtn.addEventListener("click", async () => {
  scanBtn.disabled = true;
  exportBtn.disabled = true;
  fixBtn.disabled = true;
  status("Scanning", "scanning", "Starting automatic page and cart scan...");
  try {
    const tab = await active();
    const result = await chrome.runtime.sendMessage({
      type: "NB_START_COMBINED_SCAN",
      tabId: tab.id,
      windowId: tab.windowId
    });
    if (!result?.ok) throw new Error(result?.error || "Could not start scan.");
  } catch (err) {
    scanBtn.disabled = false;
    status("Error", "error", err.message);
  }
});

fixBtn.addEventListener("click", async () => {
  const job = currentJob;
  if (!job || job.pages.length !== 1 || job.pages[0].scope !== "Page") return;
  try {
    const tab = await active();
    if (tab.id !== job.tabId || tab.url !== job.pages[0].url) {
      throw new Error("Scan the current page again before applying changes.");
    }
    const findings = job.pages[0].findings.filter(f => ["uncheck_checkbox","neutralize_text"].includes(f.action));
    const result = await chrome.tabs.sendMessage(tab.id, { type: "APPLY_FIXES", findings });
    if (!result?.ok) throw new Error("Could not apply fixes to the scanned document.");
    status("Fixed", "done", "Requested corrections applied to matching controls.");
  } catch (err) {
    status("Error", "error", err.message);
  }
});

const allowedTags = new Set(["DIV","SECTION","HEADER","H1","H2","H3","H4","P","SPAN","STRONG","B","I","EM","UL","OL","LI","TABLE","THEAD","TBODY","TR","TH","TD","BR","HR","SMALL","BLOCKQUOTE"]);
const skipTags = new Set(["SCRIPT","STYLE","IMG","IFRAME","OBJECT","EMBED","FORM","BUTTON","INPUT","LINK","META","NOSCRIPT","SVG","CANVAS"]);
function appendSafe(target, source, doc) {
  for (const node of source.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.append(doc.createTextNode(node.textContent || ""));
    } else if (node.nodeType === Node.ELEMENT_NODE && !skipTags.has(node.tagName)) {
      if (/^H[1-6]$/.test(node.tagName) && /captured evidence screenshot/i.test(node.textContent || "")) continue;
      if (allowedTags.has(node.tagName)) {
        const el = doc.createElement(node.tagName.toLowerCase());
        target.append(el);
        appendSafe(el, node, doc);
      } else {
        appendSafe(target, node, doc);
      }
    }
  }
}
function addText(doc, parent, tag, value) {
  const el = doc.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
async function report(job) {
  const doc = document.implementation.createHTMLDocument("NoBait Combined Audit Report");
  const style = doc.createElement("style");
  style.textContent = "body{font:16px Arial,sans-serif;color:#142637;background:#fff;max-width:1080px;padding:24px;margin:auto} h1,h2,h3{color:#142637} section{border-top:2px solid #14a689;padding:18px 0;margin:20px 0} figure{margin:16px 0;break-inside:avoid} img{max-width:100%;height:auto;border:1px solid #ccd6d6} p{overflow-wrap:anywhere;line-height:1.5} small{color:#475569} @media print{body{padding:0}section{break-before:page}}";
  doc.head.append(style);
  addText(doc, doc.body, "h1", "NoBait Combined Audit Report");
  addText(doc, doc.body, "p", job.message);
  addText(doc, doc.body, "p", "Scope: focused purchase/payment controls and the recognized loaded cart, where an accessible same-site cart link exists. Findings are suspected patterns, not proof of unlawful behavior. Estimated amounts are not confirmed savings.");
  for (const page of job.pages) {
    const sec = doc.createElement("section");
    doc.body.append(sec);
    addText(doc, sec, "h2", page.scope + " audit");
    addText(doc, sec, "p", page.url);
    addText(doc, sec, "p", `${page.visited} areas visited; ${page.analyzedSections} analyzed; ${page.uniqueElements} unique evidence elements. ${page.reason}`);
    try {
      const response = await fetch(API + "/report", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          url: page.url,
          screenshot_base64: page.sections.find(s => s.screenshot)?.screenshot || "",
          findings: page.findings
        })
      });
      if (!response.ok) throw new Error("Backend report unavailable");
      const rendered = new DOMParser().parseFromString(await response.text(), "text/html");
      appendSafe(sec, rendered.body, doc);
    } catch (_) {
      addText(doc, sec, "p", "Backend-formatted report unavailable. Recorded findings:");
      for (const f of page.findings) {
        addText(doc, sec, "h3", f.pattern + " (" + f.severity + ")");
        addText(doc, sec, "p", f.explanation);
      }
    }
    if (!page.findings.length) addText(doc, sec, "p", "No findings recorded in the analyzed evidence; this does not establish a clean page.");
    addText(doc, sec, "h3", "Section evidence");
    page.sections.forEach((s,i) => {
      if (!s.screenshot) return;
      const fig = doc.createElement("figure");
      const caption = doc.createElement("figcaption");
      caption.textContent = `Area ${i+1} · scroll position ${s.y}px${s.analyzed ? "" : " · analysis incomplete"}`;
      const img = doc.createElement("img");
      img.src = s.screenshot;
      fig.append(caption, img);
      sec.append(fig);
    });
    if (page.omittedEvidence) addText(doc, sec, "small", `${page.omittedEvidence} screenshots not retained due to the local report size limit.`);
  }
  const blob = new Blob(["<!DOCTYPE html>" + doc.documentElement.outerHTML], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  await chrome.tabs.create({ url });
}
exportBtn.addEventListener("click", async () => {
  if (!currentJob || running(currentJob)) return;
  exportBtn.disabled = true;
  status("Exporting", "scanning", "Preparing the combined report...");
  try {
    await report(currentJob);
    status("Exported", "done", "Combined audit report opened.");
  } catch (err) {
    status("Error", "error", err.message);
  } finally { exportBtn.disabled = false; }
});
