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

  function isCartRoute(value) {
    try {
      const url = new URL(value, location.href);

      if (url.origin !== location.origin) return false;
      if (!["http:", "https:"].includes(url.protocol)) return false;

      if (/\/(add|remove|delete|update|purchase)(\/|\.|$)/i.test(url.pathname)) {
        return false;
      }

      for (const key of url.searchParams.keys()) {
        if (/^(add|remove|delete|update|quantity|action)$/i.test(key)) {
          return false;
        }
      }

      return /(^|\/)(cart|basket|bag|viewcart|shoppingcart|shopping-cart|shopping-bag|shopping-basket)(\/|\.|$)/i.test(
        url.pathname + url.hash.split("?")[0]
      );
    } catch (_) {
      return false;
    }
  }

  function findCartDestination() {
    if (isCartRoute(location.href)) {
      return { available: true, alreadyCart: true, url: location.href };
    }

    const links = Array.from(document.querySelectorAll("a[href]"))
      .filter(el => isCartRoute(el.href));

    links.sort((a, b) => {
      const score = el =>
        /go to cart|view cart|shopping cart|view basket|view bag/i
          .test(getControlLabel(el)) ? 1 : 0;

      return score(b) - score(a);
    });

    if (links.length) {
      return {
        available: true,
        alreadyCart: false,
        url: links[0].href
      };
    }

    return { available: false };
  }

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
      '.basket-items',
      '[id="cart"]',
      '[id="basket"]',
      '[class*="cart-drawer" i]',
      '[class*="cart-summary" i]',
      '[class*="mini-cart" i]',
      '[data-testid*="cart-item" i]',
      '[data-testid*="cart-summary" i]',
      '[aria-label="Shopping cart" i]'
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

    if (isCartRoute(location.href)) {
      const scope = document.querySelector('main, [role="main"]')
        || document.body;

      const candidates = scope.querySelectorAll(
        'li, article, [role="listitem"], [data-product-id], [data-itemid], [data-asin], [class*="cart-item" i], [class*="line-item" i], [class*="basket-item" i]'
      );

      for (const el of candidates) {
        if (!isVisible(el)) continue;

        if (el.closest('.related-products, .product-recommendations, .customer-reviews')) {
          continue;
        }

        const text = (el.innerText || "").trim();

        if (
          text.length > 3 &&
          text.length < 2000 &&
          /\bqty\b|quantity|remove|delete|save for later/i.test(text)
        ) {
          evidence.add(el);
        }
      }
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

  function isDecisionChoice(el) {
    return el.matches(
      'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"], [role="switch"]'
    );
  }

  function getControlLabel(el) {
    const labels = Array.from(el.labels || [])
      .map(label => label.innerText || "")
      .join(" ");

    const referenced = (el.getAttribute("aria-labelledby") || "")
      .split(/\s+/)
      .map(id => document.getElementById(id)?.innerText || "")
      .join(" ");

    const context = isDecisionChoice(el) && !labels.trim()
      ? (el.parentElement?.innerText || "").slice(0, 160)
      : "";

    return [
      el.getAttribute("aria-label"),
      labels,
      referenced,
      el.innerText,
      el.getAttribute("title"),
      context,
      el.getAttribute("name"),
      el.matches('input[type="submit"], input[type="button"]')
        ? el.value : ""
    ].filter(Boolean).join(" ")
      .replace(/\s+/g, " ").trim().slice(0, 350);
  }

  function getPurchaseControls() {
    const selector = [
      'input[type="checkbox"]',
      'input[type="radio"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      'button',
      'a[href]',
      '[role="button"]',
      'input[type="submit"]',
      'input[type="button"]',
      'select',
      'dialog[open]',
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[aria-modal="true"]',
      '[role="timer"]',
      '[class*="countdown" i]',
      '[class*="cookie-banner" i]',
      '[class*="consent-banner" i]',
      '[class*="extra-fee" i]',
      '[class*="surcharge" i]',
      '[class*="service-fee" i]',
      '[class*="urgency" i]',
      'a[rel~="sponsored"]'
    ].join(",");

    const ignored = [
      '#reviews',
      '#reviewsMedley',
      '[data-hook="review"]',
      '.customer-reviews',
      '.product-reviews',
      '.product-recommendations',
      '.related-products',
      '.review-list',
      '[aria-hidden="true"]',
      '[hidden]'
    ].join(",");

    const keywords = /checkout|payment|pay now|purchase|buy now|add to cart|add to bag|add to basket|view cart|book now|reservation|insurance|protection plan|extended warranty|\bemi\b|\bupi\b|subscription|subscribe|unsubscribe|free trial|auto.?renew|cancel|opt.out|opt.in|accept|reject|decline|consent|cookie|privacy settings|manage preferences|no thanks|not now|skip|continue without|sign up|register|limited time|only \d+ left|hurry|offer expires|countdown|sponsored|advertisement|hidden fee|service fee|convenience fee|handling charge|processing fee|subtotal/i;

    const candidates = Array.from(
      document.querySelectorAll(selector)
    ).filter(el =>
      isVisible(el) && !el.closest(ignored)
    );

    let controls = candidates.filter(el => {
      if (isDecisionChoice(el)) return true;

      if (el.matches(
        'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
      )) return true;

      if (el.closest(
        'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
      )) return true;

      if (el.matches('a[rel~="sponsored"]')) return true;

      return keywords.test(getControlLabel(el));
    });

    if (!controls.length) {
      controls = candidates.filter(el =>
        el.matches('button, [role="button"], input[type="submit"]') &&
        !el.closest("nav, footer") &&
        getControlLabel(el)
      ).slice(0, 20);
    }

    return Array.from(new Set([
      ...controls,
      ...getCartEvidenceElements()
    ]));
  }

  function getShoppingControls() {
    const relevant = /checkout|payment|pay now|buy now|add to cart|add to bag|insurance|protection plan|warranty|gift wrap|paid add.on|subscription|exchange|\bemi\b|\bupi\b|credit card|debit card|cash on delivery|shipping fee|delivery charge|handling fee|service fee|convenience fee|place order|subtotal/i;

    const ignored = [
      '.product-recommendations',
      '.related-products',
      '.customer-reviews',
      '.review-list',
      '[class*="recommendation" i]',
      '[data-testid*="recommendation" i]',
      '#reviewsMedley',
      '#customerReviews',
      'footer'
    ].join(",");

    return getPurchaseControls().filter(el => {
      if (cartEvidence.has(el)) return false;
      if (el.closest(ignored)) return false;

      let text = getControlLabel(el);

      if (isDecisionChoice(el)) {
        text += " " +
          (el.parentElement?.innerText || "").slice(0, 350);
      }

      return relevant.test(text);
    });
  }

  function getTargetPlan(purchaseOnly = false) {
    const controls = purchaseOnly ? getShoppingControls() : getPurchaseControls();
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

  function collectElements(viewportOnly = false, targetedOnly = false, purchaseOnly = false) {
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
      ? (purchaseOnly ? getShoppingControls() : getPurchaseControls())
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
        : getControlLabel(el);
      if (!text && !isDecisionChoice(el)) continue;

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

  const savedScrolls = new Map();

  let cartScanState = null;
  const cartSignatures = new WeakMap();

  function findCartScroller() {
    const evidence = getCartEvidenceElements();
    const candidates = new Set();

    for (const el of evidence) {
      let parent = el;

      while (parent && parent !== document.body) {
        const style = getComputedStyle(parent);

        if (
          /auto|scroll|overlay/.test(style.overflowY) &&
          parent.clientHeight > 100 &&
          parent.scrollHeight > parent.clientHeight + 50
        ) {
          candidates.add(parent);
        }

        parent = parent.parentElement;
      }
    }

    return Array.from(candidates).sort((a, b) =>
      evidence.filter(el => b.contains(el)).length -
      evidence.filter(el => a.contains(el)).length
    )[0] || null;
  }

  function getCartBounds() {
    const elements = getCartEvidenceElements().filter(el => {
      const style = getComputedStyle(el);

      return !el.closest(
        '.related-products, .product-recommendations, [class*="recommendation" i]'
      ) && !["fixed", "sticky"].includes(style.position);
    });

    const rows = elements.filter(el =>
      el.matches('[data-itemid], [data-asin], [data-product-id], .cart-item, .sc-list-item, .basket-item, [class*="line-item" i]')
    );

    const relevant = rows.length ? rows : elements;

    if (!relevant.length) {
      return {
        start: 0,
        end: window.innerHeight
      };
    }

    const rects = relevant.map(el => el.getBoundingClientRect());

    return {
      start: Math.max(
        0,
        Math.min(...rects.map(r => r.top + window.scrollY)) - 100
      ),
      end: Math.min(
        getPageInfo().height,
        Math.max(...rects.map(r => r.bottom + window.scrollY)) + 50
      )
    };
  }

  function cartMetrics() {
    const box = cartScanState?.scroller;

    const position = box ? box.scrollTop : window.scrollY;
    const height = box ? box.scrollHeight : Math.max(window.innerHeight, getCartBounds().end);
    const viewport = box ? box.clientHeight : window.innerHeight;

    return {
      position,
      height,
      viewport,
      atEnd: position + viewport >= height - 3
    };
  }

  function collectCartViewport() {
    const evidence = getCartEvidenceElements();

    const controls = getPurchaseControls().filter(el =>
      evidence.some(root => root.contains(el)) ||
      /subtotal|extra charge|insurance|protection|paid add.on|delivery fee|service fee/i
        .test(getControlLabel(el))
    );

    const elements = [];
    const box = cartScanState?.scroller;
    const clip = box ? box.getBoundingClientRect() : null;

    for (const el of new Set([...evidence, ...controls])) {
      if (!isVisible(el)) continue;

      const rect = el.getBoundingClientRect();

      if (
        rect.bottom <= Math.max(0, clip ? clip.top : 0) ||
        rect.top >= Math.min(window.innerHeight, clip ? clip.bottom : window.innerHeight) ||
        rect.right <= 0 ||
        rect.left >= window.innerWidth
      ) continue;

      const text = cartEvidence.has(el)
        ? getCartEvidenceText(el)
        : getControlLabel(el);

      if (!text && !isDecisionChoice(el)) continue;

      if (
        !elementIds.has(el) ||
        (cartEvidence.has(el) && cartSignatures.get(el) !== text)
      ) {
        elementIds.set(el, `nb_${nextId++}`);
      }

      cartSignatures.set(el, text);

      const id = elementIds.get(el);
      el.setAttribute("data-nobait-id", id);

      elements.push({
        id,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type") || null,
        checked: ["checkbox", "radio"].includes(el.type)
          ? Boolean(el.checked) : undefined,
        text
      });
    }

    return { elements };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "NB_PURCHASE_PLAN") {
      sendResponse(getTargetPlan(true));
      return true;
    }

    if (message.type === "NB_PURCHASE_COLLECT") {
      sendResponse(collectElements(true, true, true));
      return true;
    }

    if (message.type === "NB_TARGET_PLAN") {
      sendResponse(getTargetPlan());
      return true;
    }

    if (message.type === "NB_CART_DESTINATION") {
      sendResponse(findCartDestination());
      return true;
    }

    if (message.type === "NB_CART_START") {
      clearOldOverlays();

      const scroller = findCartScroller();

      cartScanState = {
        scroller,
        originalX: window.scrollX,
        originalY: window.scrollY,
        originalTop: scroller ? scroller.scrollTop : 0
      };

      if (scroller) {
        scroller.scrollIntoView({
          block: "center",
          behavior: "instant"
        });

        scroller.scrollTop = 0;
      } else {
        window.scrollTo({ top: getCartBounds().start, behavior: "instant" });
      }

      setTimeout(() => sendResponse(cartMetrics()), 700);
      return true;
    }

    if (message.type === "NB_CART_COLLECT") {
      sendResponse(collectCartViewport());
      return true;
    }

    if (message.type === "NB_CART_NEXT") {
      const metrics = cartMetrics();
      const next = metrics.position +
        Math.max(1, Math.floor(metrics.viewport * 0.8));

      if (cartScanState?.scroller) {
        cartScanState.scroller.scrollTop = next;
      } else {
        window.scrollTo({ top: next, behavior: "instant" });
      }

      setTimeout(() => sendResponse(cartMetrics()), 700);
      return true;
    }

    if (message.type === "NB_CART_RESTORE") {
      if (cartScanState) {
        if (cartScanState.scroller) {
          cartScanState.scroller.scrollTop =
            cartScanState.originalTop;
        }

        window.scrollTo({
          top: cartScanState.originalY,
          left: cartScanState.originalX,
          behavior: "instant"
        });

        cartScanState = null;
      }

      sendResponse({ ok: true });
      return true;
    }

    if (message.type === "NB_TARGET_SCROLL") {
      const el = message.id
        ? document.querySelector(
            `[data-nobait-id="${CSS.escape(message.id)}"]`
          )
        : null;

      if (el) {
        let parent = el.parentElement;

        while (parent) {
          if (!savedScrolls.has(parent)) {
            savedScrolls.set(parent, {
              top: parent.scrollTop,
              left: parent.scrollLeft
            });
          }

          parent = parent.parentElement;
        }

        el.scrollIntoView({
          behavior: "instant",
          block: "center",
          inline: "nearest"
        });
      } else {
        window.scrollTo({
          top: message.y ?? window.scrollY,
          behavior: "instant"
        });
      }

      setTimeout(() => {
        sendResponse({
          ...getPageInfo(),
          fallback: !el
        });
      }, 700);

      return true;
    }

    if (message.type === "NB_RESTORE_SCROLL") {
      for (const [el, position] of savedScrolls) {
        el.scrollTop = position.top;
        el.scrollLeft = position.left;
      }

      savedScrolls.clear();

      window.scrollTo({
        top: message.y,
        left: message.x,
        behavior: "instant"
      });

      sendResponse({ ok: true });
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
      const focused = collectElements(true, true);

      if (!message.broad && focused.elements.length) {
        sendResponse({ ...focused, fallback: false });
      } else {
        sendResponse({
          ...collectElements(true, false),
          fallback: true
        });
      }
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