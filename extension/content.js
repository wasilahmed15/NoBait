// extension/content.js — NoBait DOM Tagger & Live Action Script

(() => {
  const STYLE_ID = "nobait-injected-styles";

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .nobait-highlight {
        outline: 3px solid #ef4444 !important;
        outline-offset: 2px !important;
        box-shadow: 0 0 12px rgba(239, 68, 68, 0.85) !important;
        position: relative !important;
        border-radius: 4px !important;
        transition: all 0.2s ease !important;
      }
      .nobait-fixed {
        outline: 3px solid #10b981 !important;
        outline-offset: 2px !important;
        box-shadow: 0 0 12px rgba(16, 185, 129, 0.75) !important;
      }
      .nobait-tooltip {
        position: absolute;
        z-index: 2147483647;
        background: #0f1115;
        color: #f9fafb;
        border: 1px solid #ef4444;
        border-radius: 6px;
        padding: 6px 10px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        line-height: 1.35;
        max-width: 260px;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
        pointer-events: none;
      }
      .nobait-tooltip strong {
        color: #f87171;
        display: block;
        margin-bottom: 2px;
      }
      .nobait-tooltip.fixed {
        border-color: #10b981;
      }
      .nobait-tooltip.fixed strong {
        color: #34d399;
      }
    `;
    document.head.appendChild(style);
  }

  function clearOldOverlays() {
    document.querySelectorAll(".nobait-tooltip").forEach((el) => el.remove());
    document.querySelectorAll(".nobait-highlight").forEach((el) => {
      el.classList.remove("nobait-highlight");
    });
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  }

  function getElementText(el) {
    // Check associated <label> for checkboxes/inputs
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label && label.innerText.trim()) return label.innerText.trim().slice(0, 160);
    }
    const parentLabel = el.closest("label");
    if (parentLabel && parentLabel.innerText.trim()) {
      return parentLabel.innerText.trim().slice(0, 160);
    }
    return (
      el.innerText ||
      el.getAttribute("aria-label") ||
      el.value ||
      el.closest("div, li, p")?.innerText ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160);
  }

  function collectElements() {
    const selectors = [
      'input[type="checkbox"]',
      "button",
      'a[href]',
      '[role="button"]',
      '[class*="price"]',
      '[class*="fee"]',
      '[class*="urgency"]',
      '[class*="timer"]',
      '[class*="countdown"]',
      '[class*="addon"]',
      '[class*="insurance"]'
    ];

    const candidates = Array.from(document.querySelectorAll(selectors.join(",")));
    const elements = [];
    let counter = 1;

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      if (counter > 80) break; // keep payload fast for the LLM

      const text = getElementText(el);
      if (!text && el.type !== "checkbox") continue;

      const id = `nb_${counter++}`;
      el.setAttribute("data-nobait-id", id);

      elements.push({
        id,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type") || null,
        checked: el.type === "checkbox" ? Boolean(el.checked) : undefined,
        text
      });
    }

    return { elements };
  }

  function createTooltip(targetEl, title, message, isFixed = false) {
    const rect = targetEl.getBoundingClientRect();
    const tooltip = document.createElement("div");
    tooltip.className = `nobait-tooltip${isFixed ? " fixed" : ""}`;
    tooltip.innerHTML = `<strong>${title}</strong><span>${message}</span>`;

    const top = window.scrollY + rect.top - 58;
    const left = Math.max(8, window.scrollX + rect.left);
    tooltip.style.top = `${Math.max(8, top)}px`;
    tooltip.style.left = `${left}px`;

    document.body.appendChild(tooltip);
  }

  function highlightFindings(findings = []) {
    injectStyles();
    clearOldOverlays();

    findings.forEach((f) => {
      const el = document.querySelector(`[data-nobait-id="${CSS.escape(f.element_id)}"]`);
      if (!el) return;

      const target = el.type === "checkbox" ? el.closest("label") || el.parentElement || el : el;
      target.classList.add("nobait-highlight");

      const savingsNote =
        f.estimated_savings > 0 ? ` (Save ₹${f.estimated_savings})` : "";
      createTooltip(
        target,
        `${f.pattern}${savingsNote}`,
        f.explanation || "Potential dark pattern detected."
      );
    });
  }

  function applyFixes(findings = []) {
    injectStyles();
    document.querySelectorAll(".nobait-tooltip").forEach((el) => el.remove());

    findings.forEach((f) => {
      const el = document.querySelector(`[data-nobait-id="${CSS.escape(f.element_id)}"]`);
      if (!el) return;

      const target = el.type === "checkbox" ? el.closest("label") || el.parentElement || el : el;

      if (f.action === "uncheck_checkbox" && el.type === "checkbox") {
        if (el.checked) {
          el.click(); // triggers site JS listeners so cart totals update
          if (el.checked) {
            el.checked = false;
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }
        target.classList.remove("nobait-highlight");
        target.classList.add("nobait-fixed");
        createTooltip(target, "Auto-Fixed", "Pre-selected add-on unchecked.", true);
      } else if (f.action === "neutralize_text" && f.replacement_text) {
        if (el.tagName.toLowerCase() === "input") {
          el.value = f.replacement_text;
        } else {
          el.innerText = f.replacement_text;
        }
        target.classList.remove("nobait-highlight");
        target.classList.add("nobait-fixed");
        createTooltip(target, "Neutralized", "Manipulative text rewritten.", true);
      } else {
        target.classList.add("nobait-highlight");
        createTooltip(
          target,
          `Flagged: ${f.pattern}`,
          f.explanation || "Review this element carefully."
        );
      }
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "COLLECT_ELEMENTS") {
      sendResponse(collectElements());
      return true;
    }
    if (message.type === "HIGHLIGHT_FINDINGS") {
      highlightFindings(message.findings || []);
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "APPLY_FIXES") {
      applyFixes(message.findings || []);
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });
})();