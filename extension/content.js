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

  let nextId = 1;
  const elementIds = new WeakMap();

  const cartEvidence = new WeakSet();

  function getCartEvidenceElements() {
    const selectors = [
      '#sc-active-cart',
      '#sc-buy-box',
      '#ewc-content',
      '#ewc-compact-body',
      '#ewc-items-container',
      '#nav-flyout-cart',
      '#cart-drawer',
      '[data-testid="cart-drawer"]',
      '[data-testid="cart-summary"]',
      '.cart-items',
      '.cart-summary',
      '.basket-items'
    ];

    const roots = new Set(
      document.querySelectorAll(selectors.join(","))
    );

    for (const button of document.querySelectorAll('button, a, [role="button"]')) {
      if (!/^(go to cart|view cart|view basket)$/i.test(
        getElementText(button)
      )) continue;

      let parent = button.parentElement;

      for (let i = 0; parent && i < 8; i++) {
        const text = parent.innerText || "";
        const rect = parent.getBoundingClientRect();

        if (
          /subtotal/i.test(text) &&
          /\bqty\b|quantity|remove|delete/i.test(text) &&
          rect.width < window.innerWidth * 0.8
        ) {
          roots.add(parent);
          break;
        }

        parent = parent.parentElement;
      }
    }

    const evidence = new Set();

    for (const root of roots) {
      if (!isVisible(root)) continue;

      if ((root.innerText || "").length < 2400) {
        evidence.add(root);
      }

      root.querySelectorAll(
        '[data-itemid], [data-asin], .sc-list-item, .cart-item, .basket-item, [data-testid="cart-item"]'
      ).forEach(el => {
        if (isVisible(el)) evidence.add(el);
      });
    }

    evidence.forEach(el => cartEvidence.add(el));

    return Array.from(evidence);
  }

  function getCartEvidenceText(el) {
    const images = Array.from(el.querySelectorAll("img[alt]"))
      .slice(0, 8)
      .map(img => img.alt)
      .join(" ");

    return (
      "Cart evidence (authorization unknown): " +
      (el.innerText || "") + " " + images
    ).replace(/\s+/g, " ").trim().slice(0, 600);
  }

  function getPurchaseControls() {
    const selector = [
      'input[type="checkbox"]',
      'input[type="radio"]',
      '[role="checkbox"]',
      '[role="radio"]',
      'input[type="submit"]',
      'button',
      'a[href]',
      '[role="button"]',
      'select'
    ].join(",");

    const ignored = [
      '#reviews',
      '#reviewsMedley',
      '#customer-reviews',
      '#cm-cr-dp-review-list',
      '[data-hook="review"]',
      '.customer-reviews',
      '.product-recommendations',
      '#s-refinements',
      '[aria-hidden="true"]'
    ].join(",");

    const keywords = /checkout|payment|pay now|buy now|add to cart|add to basket|place order|insurance|protection plan|extended warranty|exchange|credit card|debit card|\bupi\b|\bemi\b|cash on delivery|installment|subscription|paid add-on/i;

    const controls = Array.from(document.querySelectorAll(selector))
      .filter(el => {
        if (!isVisible(el) || el.closest(ignored)) return false;

        if (el.matches(
          'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]'
        )) return true;

        return keywords.test(
          getElementText(el) + " " +
          (el.getAttribute("aria-label") || "")
        );
      });

    return Array.from(new Set([
      ...controls,
      ...getCartEvidenceElements()
    ]));
  }

  function getTargetPlan() {
    const controls = getPurchaseControls();
    const targets = [];
    const ids = [];
    const vh = window.innerHeight;
    const maxY = Math.max(0, getPageInfo().height - vh);

    const sorted = controls.map(el => {
      if (!elementIds.has(el)) {
        elementIds.set(el, `nb_${nextId++}`);
      }

      const id = elementIds.get(el);
      el.setAttribute("data-nobait-id", id);
      ids.push(id);

      const rect = el.getBoundingClientRect();
      return {
        id,
        center: rect.top + window.scrollY + rect.height / 2
      };
    }).sort((a, b) => a.center - b.center);

    for (const item of sorted) {
      const last = targets[targets.length - 1];

      if (last && item.center >= last.y &&
          item.center <= last.y + vh * 0.85) continue;

      const y = Math.round(Math.max(
        0, Math.min(maxY, item.center - vh * 0.35)
      ));

      if (!last || last.y !== y) {
        targets.push({ id: item.id, y });
      }
    }

    return { targets, ids };
  }

  function collectElements(viewportOnly = false, targetedOnly = false) {
    const selectors = [
      'input[type="checkbox"]',
      'input[type="radio"]',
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

    const elements = [];

    const candidates = targetedOnly
      ? getPurchaseControls()
      : document.querySelectorAll(selectors.join(","));

    for (const el of candidates) {
      if (!isVisible(el)) continue;

      const rect = el.getBoundingClientRect();

      if (viewportOnly && (
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        rect.right <= 0 ||
        rect.left >= window.innerWidth
      )) continue;

      const text = cartEvidence.has(el)
        ? getCartEvidenceText(el)
        : getElementText(el);
      if (!text && el.type !== "checkbox") continue;

      if (!elementIds.has(el)) {
        elementIds.set(el, `nb_${nextId++}`);
      }

      const id = elementIds.get(el);
      el.setAttribute("data-nobait-id", id);

      elements.push({
        id,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type") || null,
        checked: el.type === "checkbox" ? el.checked : undefined,
        text
      });

      if (!viewportOnly && elements.length >= 80) break;
    }

    return { elements };
  }

  function getPageInfo() {
    return {
      height: Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        window.innerHeight
      ),
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY,
      scrollX: window.scrollX
    };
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
    if (message.type === "NB_TARGET_PLAN") {
      sendResponse(getTargetPlan());
      return true;
    }

    if (message.type === "NB_TARGET_SCROLL") {
      const el = document.querySelector(
        `[data-nobait-id="${CSS.escape(message.id)}"]`
      );

      if (!el) {
        sendResponse({ missing: true });
        return true;
      }

      window.scrollTo({
        top: el.getBoundingClientRect().top +
          window.scrollY - window.innerHeight * 0.35,
        left: 0,
        behavior: "instant"
      });

      setTimeout(() => sendResponse(getPageInfo()), 600);
      return true;
    }

    if (message.type === "NB_PAGE_INFO") {
      clearOldOverlays();
      sendResponse(getPageInfo());
      return true;
    }

    if (message.type === "NB_SCROLL_TO") {
      window.scrollTo({
        top: message.y,
        left: message.x || 0,
        behavior: "instant"
      });

      setTimeout(() => {
        sendResponse(getPageInfo());
      }, 600);

      return true;
    }

    if (message.type === "NB_COLLECT_VIEWPORT") {
      sendResponse(collectElements(true, true));
      return true;
    }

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