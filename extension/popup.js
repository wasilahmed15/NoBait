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
  try {
    scanBtn.disabled = true;
    setStatus("Scanning", "scanning", "Capturing viewport and inspecting DOM...");

    const tab = await getActiveTab();
    currentUrl = tab.url || "";
    currentScreenshot = await captureScreenshot(tab.windowId);

    // Ask Person 2's content.js to tag interactive elements and return them
    const domResult = await sendTabMessage(tab.id, { type: "COLLECT_ELEMENTS" });
    const elements = domResult?.elements || [];

    let data;
    if (USE_MOCK) {
      data = MOCK_RESPONSE;
    } else {
      const response = await fetch(`${API_BASE_URL}/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: currentUrl,
          screenshot_base64: currentScreenshot,
          elements
        })
      });

      if (!response.ok) {
        throw new Error(`Backend returned ${response.status}`);
      }
      data = await response.json();
    }

    currentFindings = data.findings || [];
    renderFindings(currentFindings);

    // Tell content.js to draw the glowing red highlight boxes
    await sendTabMessage(tab.id, {
      type: "HIGHLIGHT_FINDINGS",
      findings: currentFindings
    });

    setStatus(
      "Scanned",
      "done",
      currentFindings.length > 0
        ? `Found ${currentFindings.length} dark pattern(s). Ready to auto-fix.`
        : "No dark patterns detected on this viewport."
    );
  } catch (err) {
    setStatus("Error", "error", err.message || "Scan failed.");
  } finally {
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
    const html = await response.text();
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    chrome.tabs.create({ url });
    setStatus("Exported", "done", "Opened printable audit report.");
  } catch (err) {
    setStatus("Error", "error", err.message || "Export failed.");
  }
});