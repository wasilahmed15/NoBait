const API_BASE_URL = "http://localhost:8000"; // Replace with Person 3's Render/Railway URL
const USE_MOCK = false; // Set to false once backend is running

const MOCK_RESPONSE = {
  findings: [
    {
      element_id: "nb_1",
      pattern: "Basket Sneaking",
      severity: "high",
      explanation: "Pre-selected paid add-on hidden in checkout.",
      action: "uncheck_checkbox",
      replacement_text: null,
      estimated_savings: 299
    },
    {
      element_id: "nb_2",
      pattern: "Confirm Shaming",
      severity: "medium",
      explanation: "Uses guilt-tripping language to discourage opting out.",
      action: "neutralize_text",
      replacement_text: "Skip insurance",
      estimated_savings: 0
    }
  ]
};

const scanBtn = document.getElementById("scan-btn");
const fixBtn = document.getElementById("fix-btn");
const exportBtn = document.getElementById("export-btn");
const statusBadge = document.getElementById("status-badge");
const statusText = document.getElementById("status-text");
const patternCountEl = document.getElementById("pattern-count");
const savingsCountEl = document.getElementById("savings-count");
const findingsSection = document.getElementById("findings-section");
const findingsList = document.getElementById("findings-list");

let currentFindings = [];
let currentUrl = "";
let currentScreenshot = "";
let currentSections = [];
let currentCoverage = "";
let scannedTabId = null;

function setStatus(label, type, message) {
  statusBadge.textContent = label;
  statusBadge.className = `badge ${type}`;
  statusText.textContent = message;
}

function renderFindings(findings) {
  findingsList.innerHTML = "";
  let totalSavings = 0;

  findings.forEach((item) => {
    totalSavings += Number(item.estimated_savings || 0);

    const li = document.createElement("li");
    li.className = `finding-item ${item.severity || "high"}`;
    li.innerHTML = `
      <div class="finding-top">
        <span>${item.pattern}</span>
        ${item.estimated_savings > 0 ? `<span class="finding-savings">Save ₹${item.estimated_savings}</span>` : ""}
      </div>
      <div class="finding-desc">${item.explanation}</div>
    `;
    findingsList.appendChild(li);
  });

  patternCountEl.textContent = String(findings.length);
  savingsCountEl.textContent = `₹${totalSavings}`;
  findingsSection.classList.toggle("hidden", findings.length === 0);

  fixBtn.disabled = findings.length === 0;
  exportBtn.disabled = findings.length === 0;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function captureScreenshot(windowId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        reject(new Error(chrome.runtime.lastError?.message || "Failed to capture screenshot."));
      } else {
        resolve(dataUrl);
      }
    });
  });
}

function sendTabMessage(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
      } else {
        resolve(response);
      }
    });
  });
}

scanBtn.addEventListener("click", async () => {
  const merged = new Map();
  const seen = new Set();
  const MAX_SECTIONS = 40;
  const MAX_REQUESTS = 80;

  let tab;
  let original;
  let complete = false;
  let requests = 0;
  let reason = "Section limit reached.";

  scanBtn.disabled = true;
  currentFindings = [];
  currentSections = [];
  currentScreenshot = "";
  currentCoverage = "";
  renderFindings([]);

  try {
    tab = await getActiveTab();
    scannedTabId = tab.id;
    currentUrl = tab.url || "";

    original = await sendTabMessage(tab.id, {
      type: "NB_PAGE_INFO"
    });

    if (!original) {
      throw new Error("Refresh the webpage and try again.");
    }

    if (USE_MOCK) {
      throw new Error("Disable mock mode first.");
    }

    const plan = await sendTabMessage(tab.id, {
      type: "NB_TARGET_PLAN"
    });

    if (!plan || !Array.isArray(plan.targets)) {
      throw new Error("Refresh the webpage and try again.");
    }

    for (let i = 0; i < Math.min(MAX_SECTIONS, plan.targets.length); i++) {
      setStatus(
        "Scanning",
        "scanning",
        `Scanning purchase area ${i + 1}/${plan.targets.length}...`
      );

      const active = await getActiveTab();

      if (active.id !== tab.id || active.url !== currentUrl) {
        throw new Error("The active webpage changed.");
      }

      const view = await sendTabMessage(tab.id, {
        type: "NB_TARGET_SCROLL",
        id: plan.targets[i].id
      });

      if (!view || view.missing) {
        throw new Error("Purchase area changed during scanning.");
      }

      const dom = await sendTabMessage(tab.id, {
        type: "NB_COLLECT_VIEWPORT"
      });

      if (!dom) throw new Error("Could not collect webpage elements.");

      const elements = (dom.elements || [])
        .filter(e => !seen.has(e.id));

      if (!elements.length) continue;

      const screenshot = await captureScreenshot(tab.windowId);

      const section = {
        y: view.scrollY,
        screenshot: screenshot,
        analyzed: false
      };

      currentSections.push(section);

      if (!currentScreenshot) {
        currentScreenshot = screenshot;
      }


      const batches = [];

      for (let j = 0; j < elements.length; j += 80) {
        batches.push(elements.slice(j, j + 80));
      }

      if (!batches.length) batches.push([]);

      for (const batch of batches) {
        if (requests >= MAX_REQUESTS) {
          throw new Error("API request limit reached.");
        }

        requests++;

        const response = await fetch(`${API_BASE_URL}/scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: currentUrl,
            screenshot_base64: screenshot,
            elements: batch
          })
        });

        if (!response.ok) {
          throw new Error(`Backend returned ${response.status}`);
        }

        const data = await response.json();

        if (!Array.isArray(data.findings)) {
          throw new Error("Invalid scan response.");
        }

        const validIds = new Set(batch.map(e => e.id));

        batch.forEach(e => seen.add(e.id));

        for (const finding of data.findings) {
          if (!validIds.has(finding.element_id)) continue;

          const key = `${finding.element_id}:${finding.pattern}`;

          if (!merged.has(key)) {
            merged.set(key, finding);
          }
        }
      }

      section.analyzed = true;

    }

    complete = plan.targets.length <= MAX_SECTIONS &&
      plan.ids.every(id => seen.has(id));

    reason = plan.targets.length === 0
      ? "No matching purchase or payment controls found."
      : complete
        ? "Relevant purchase and payment areas checked."
        : "Some planned controls were not reached.";

  } catch (err) {
    reason = err.message || "Scan failed.";
  } finally {
    currentFindings = Array.from(merged.values());

    if (tab && original) {
      try {
        const active = await getActiveTab();

        if (active.id === tab.id && active.url === currentUrl) {
          await sendTabMessage(tab.id, {
            type: "NB_SCROLL_TO",
            y: original.scrollY,
            x: original.scrollX
          });

          await sendTabMessage(tab.id, {
            type: "HIGHLIGHT_FINDINGS",
            findings: currentFindings
          });
        }
      } catch (_) {}
    }

    const count = currentSections.filter(s => s.analyzed).length;

    currentCoverage =
      `${complete ? "Targeted" : "Partial targeted"} scan: ` +
      `${count} sections analyzed, ${seen.size} unique elements. ${reason}`;

    renderFindings(currentFindings);

    exportBtn.disabled = currentSections.length === 0;

    setStatus(
      complete ? "Scanned" : "Partial",
      complete ? "done" : "error",
      `${currentFindings.length} suspected patterns. ${currentCoverage}`
    );

    scanBtn.disabled = false;
  }
});

fixBtn.addEventListener("click", async () => {
  try {
    const tab = await getActiveTab();
    await sendTabMessage(tab.id, {
      type: "APPLY_FIXES",
      findings: currentFindings
    });
    setStatus("Fixed", "done", "Autonomous fixes applied to the page.");
  } catch (err) {
    setStatus("Error", "error", "Could not apply fixes.");
  }
});

exportBtn.addEventListener("click", async () => {
  try {
    setStatus("Exporting", "scanning", "Generating CCPA audit report...");

    if (USE_MOCK) {
      const reportHtml = `
        <!DOCTYPE html>
        <html><head><title>NoBait Compliance Audit</title>
        <style>body{font-family:sans-serif;padding:24px;} .item{border-left:4px solid #ef4444;padding:8px 12px;margin:12px 0;background:#f9fafb;}</style>
        </head><body>
        <h1>NoBait — CCPA Dark Pattern Audit Report</h1>
        <p><strong>URL:</strong> ${currentUrl}</p>
        <p><strong>Total Patterns Found:</strong> ${currentFindings.length}</p>
        ${currentFindings.map((f) => `<div class="item"><h3>${f.pattern} (${f.severity})</h3><p>${f.explanation}</p><p><strong>Estimated Savings:</strong> ₹${f.estimated_savings || 0}</p></div>`).join("")}
        <script>window.print();</script>
        </body></html>
      `;
      const blob = new Blob([reportHtml], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      chrome.tabs.create({ url });
      setStatus("Exported", "done", "Opened printable audit report.");
      return;
    }

    const response = await fetch(`${API_BASE_URL}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: currentUrl,
        screenshot_base64: currentScreenshot,
        findings: currentFindings
      })
    });

    if (!response.ok) throw new Error(`Report endpoint returned ${response.status}`);
    const rawHtml = await response.text();
    const doc = new DOMParser().parseFromString(rawHtml, "text/html");

    const section = doc.createElement("section");
    section.style.padding = "24px";

    const heading = doc.createElement("h2");
    heading.textContent = "Purchase and Payment Scan Evidence";
    section.appendChild(heading);

    const coverage = doc.createElement("p");
    coverage.textContent = currentCoverage;
    section.appendChild(coverage);

    currentSections.forEach((item, index) => {
      const figure = doc.createElement("figure");
      figure.style.margin = "24px 0";
      figure.style.breakInside = "avoid";

      const caption = doc.createElement("h3");
      caption.textContent =
        `Section ${index + 1} - Scroll position ${item.y}px` +
        (item.analyzed ? "" : " (not fully analyzed)");

      const img = doc.createElement("img");
      img.src = item.screenshot;
      img.style.width = "100%";

      figure.appendChild(caption);
      figure.appendChild(img);
      section.appendChild(figure);
    });

    doc.body.appendChild(section);

    const html = "<!DOCTYPE html>" + doc.documentElement.outerHTML;
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    chrome.tabs.create({ url });
    setStatus("Exported", "done", "Opened printable audit report.");
  } catch (err) {
    setStatus("Error", "error", err.message || "Export failed.");
  }
});