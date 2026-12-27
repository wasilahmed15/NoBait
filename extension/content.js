// extension/content.js — NoBait DOM Tagger & Live Action Script

(() => {
  if (globalThis.__noBaitPurchaseCartInstalled) return;
  globalThis.__noBaitPurchaseCartInstalled = true;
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

  // Navigation is limited to ordinary same-site GET links, never checkout forms or buy/pay buttons.
  const CART_PATH = /(?:^|\/)(?:cart|basket|bag|viewcart|shoppingcart|shopping-cart|shopping-bag|shopping-basket)(?:\/|\.|$)/i;
  const CHECKOUT_PATH = /(?:^|\/)(?:checkout|check-out|payment|payments|payment-options|payment-methods|payselect|billing|order-review|review-order)(?:\/|\.|$)/i;
  const ACTION_PATH = /(?:^|[\/_.-])(?:add|remove|delete|update|submit|place-order|placeorder|order-confirm|confirm-order|pay-now|buy-now|purchase|logout|sign-in|signin|login|auth)(?:[\/_.-]|$)/i;
  const TRACKING_PARAM = /^(?:ref_?|referrer|source|from|utm_[a-z_]+)$/i;
  const CART_LABEL = /^(?:(?:go to|view|open|show|my|your|shopping)\s+)?(?:cart|basket|bag)(?:\s*\(?\d+\)?)?$/i;
  const CHECKOUT_LABEL = /^(?:(?:proceed|continue|go) to\s+|view\s+|choose\s+|select\s+)?(?:checkout|check out|payment(?: options| methods| method)?|order review|review (?:your )?order|billing)(?:\s*\([^)]*\))?$/i;
  const CART_ROOT_SELECTOR = [
    "#sc-active-cart","#activeCartViewForm","#sc-buy-box","#ewc-content","#ewc-compact-body","#ewc-items-container",
    "#nav-flyout-cart","#cart-drawer",".cart-items",".cart-list",".cart-summary",".basket-items",
    '[id="cart"]','[id="basket"]','[class*="cart-drawer" i]','[class*="cart-items" i]',
    '[class*="mini-cart" i]','[data-testid*="cart-items" i]','[data-testid*="cart-summary" i]',
    '[data-testid="cart-drawer"]','[aria-label="Shopping cart" i]','[aria-label="Cart" i]','[role="dialog"][aria-label*="cart" i]','[class*="basket-drawer" i]'
  ].join(",");
  const CART_ROW_SELECTOR = [
    ".sc-list-item",".cart-item",".basket-item",".line-item","[data-itemid]","[data-cart-item-id]",
    '[data-testid*="cart-item" i]','[class*="cart-item" i]','[class*="basket-item" i]',
    '[class*="line-item" i]','[class*="cartitem" i]','[data-product-id]','[data-asin]',
    'li','article','tr','[role="listitem"]'
  ].join(",");
  const EXCLUDED = [
    "footer","[hidden]",'[aria-hidden="true"]',"#reviews","#reviewsMedley","#customerReviews","#s-refinements",
    "#similarities_feature_div","[data-hook=review]",".customer-reviews",".product-reviews",".review-list",
    ".related-products",".product-recommendations",'[class*="recommend" i]','[id*="recommend" i]',
    '[data-testid*="recommend" i]','[class*="related-product" i]','[class*="similar-product" i]',
    '[class*="recently-viewed" i]','[id*="savedforlater" i]','[class*="saved-for-later" i]',
    '[data-testid*="saved-for-later" i]'
  ].join(",");
  const SENSITIVE = /card.?number|cvv|cvc|security.?code|password|passcode|one.?time.?password|\botp\b|upi.?pin|account.?number|billing.?address|shipping.?address|delivery.?address|phone.?number|email.?address/i;
  const MONEY = /(?:₹|Rs\.?|INR|\$|€|£)\s*\d/i;
  const ROW_SIGNAL = /\b(?:qty|quantity|remove|delete|save for later)\b/i;
  const cleanText = (value, limit=600) => String(value || "").replace(/\s+/g, " ").trim()
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,"[email redacted]")
    .replace(/\b(?:\d[ -]?){12,19}\b/g,"[number redacted]")
    .replace(/\b(?:\+?91[ -]?)?[6-9]\d{9}\b/g,"[phone redacted]").slice(0,limit);
  const cartRows = new WeakSet();

  function pathOf(url) {
    return url.pathname + (/^#\//.test(url.hash) ? url.hash.slice(1).split("?")[0] : "");
  }
  function isCartRoute(value) {
    try {
      const u=new URL(value,location.href);
      return u.origin===location.origin && /^https?:$/.test(u.protocol) && CART_PATH.test(pathOf(u)) && !ACTION_PATH.test(pathOf(u));
    } catch (_) { return false; }
  }
  function isCheckoutRoute(value) {
    try {
      const u=new URL(value,location.href);
      return u.origin===location.origin && /^https?:$/.test(u.protocol) && CHECKOUT_PATH.test(pathOf(u)) && !ACTION_PATH.test(pathOf(u));
    } catch (_) { return false; }
  }
  function pageStage() {
    if (isCartRoute(location.href) || document.querySelector("#sc-active-cart,#activeCartViewForm")) return "Cart";
    if (isCheckoutRoute(location.href)) return "Checkout";
    const heading=cleanText(document.querySelector("main h1,h1")?.innerText,100);
    if (/^(?:your |shopping )?(?:cart|basket|bag)(?:\s*\(\d+\))?$/i.test(heading)) return "Cart";
    if (/^(?:checkout|payment methods?|payment options|select payment method|review your order|order review)$/i.test(heading)) return "Checkout";
    return "Page";
  }
  function safeDestination(el,kind) {
    if (!isVisible(el)) return "";
    const label=cleanText(el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "",140);
    const pattern=kind==="Cart"?CART_LABEL:CHECKOUT_LABEL;
    if (!pattern.test(label) && !(kind==="Cart" && /(?:^|[-_])cart(?:[-_]|$)/i.test(el.id))) return "";
    try {
      const u=new URL(el.href,location.href);
      if (u.origin!==location.origin || u.username || u.password || !/^https?:$/.test(u.protocol)) return "";
      if (!(kind==="Cart"?isCartRoute(u.href):isCheckoutRoute(u.href))) return "";
      if (Array.from(u.searchParams.keys()).some(k=>!TRACKING_PARAM.test(k))) return "";
      if (u.hash && (!/^#\//.test(u.hash) || u.hash.includes("?"))) return "";
      u.search="";
      return u.href;
    } catch (_) { return ""; }
  }
  function findCartDrawerButton() {
    return Array.from(document.querySelectorAll('button[type=button][aria-controls],button[type=button][aria-expanded=false],[role=button][aria-controls]')).find(el =>
      isVisible(el) && !el.closest("form") && !el.disabled && el.getAttribute("aria-expanded")!=="true" &&
      CART_LABEL.test(cleanText(el.getAttribute("aria-label") || el.innerText || el.getAttribute("title"),140))) || null;
  }
  function findCartDestination() {
    if(pageStage()==="Cart") return {available:true,alreadyCart:true,url:location.href};
    for(const el of document.querySelectorAll("a[href]")){
      const url=safeDestination(el,"Cart"); if(url)return {available:true,alreadyCart:false,url};
    }
    return {available:false};
  }
  function findFlow() {
    const stage=pageStage(), cart=findCartDestination(), checkoutLinks=[];
    for(const el of document.querySelectorAll("a[href]")){
      const url=safeDestination(el,"Checkout");
      if(url&&!checkoutLinks.includes(url)&&url!==location.href)checkoutLinks.push(url);
    }
    const payChoice=Array.from(document.querySelectorAll('input[type=radio],[role=radio],[role=option],select,label,button,[role=button],[data-testid*="payment-method" i]'))
      .some(el=>isVisible(el)&&!el.closest(EXCLUDED)&&/^(?:select |choose |add )?(?:a )?payment (?:method|option)s?$|\b(?:cash on delivery|net banking|credit card|debit card|UPI|PayPal|pay on delivery)\b/i.test(getControlLabel(el)));
    const paymentVisible=stage==="Checkout" && payChoice;
    return {stage,cart,checkoutLinks,paymentVisible,
      inlineCart:stage!=="Cart"&&getCartEvidenceElements().some(el=>cartRows.has(el)),
      cartDrawer:!!findCartDrawerButton()};
  }
  function getCartRoots() {
    return [...document.querySelectorAll(CART_ROOT_SELECTOR)].filter(el=>isVisible(el)&&!el.closest(EXCLUDED));
  }
  function getCartEvidenceElements() {
    const roots=getCartRoots(), rowCandidates=new Set(), summaries=new Set();
    for(const root of roots) {
      const text=cleanText(root.innerText,600);
      if(text && /subtotal|order total|delivery (?:fee|charge)|shipping (?:fee|charge)|tax|checkout/i.test(text)
        && !root.querySelector(".sc-list-item,.cart-item,.basket-item,.line-item,[data-itemid]"))summaries.add(root);
      root.querySelectorAll(CART_ROW_SELECTOR).forEach(el=>rowCandidates.add(el));
    }
    if(pageStage()==="Cart"){
      const main=document.querySelector("main,[role=main]")||document.body;
      main.querySelectorAll(CART_ROW_SELECTOR).forEach(el=>rowCandidates.add(el));
      for(const el of main.querySelectorAll('p,span,div,[class*="summary" i]')){
        const raw=(el.textContent||"").trim();
        if(raw.length>0&&raw.length<=250&&/subtotal|order total|delivery (?:fee|charge)|shipping (?:fee|charge)|convenience fee|service fee|tax/i.test(raw)&&MONEY.test(raw)&&!el.querySelector("button,input,select")&&isVisible(el)&&!el.closest(EXCLUDED))summaries.add(el);
      }
    }
    // Infer line-item containers on storefronts whose rows have no cart-specific class.
    if(pageStage()==="Cart"){
      const base=document.querySelector("#sc-active-cart,#activeCartViewForm,main,[role=main]")||document.body;
      for(const control of base.querySelectorAll('button,select,input,[role=button],a[href]')){
        if(control.closest(EXCLUDED)||!ROW_SIGNAL.test([control.name,control.title,control.getAttribute("aria-label"),control.innerText].join(" ")))continue;
        let box=control.parentElement;
        for(let i=0;box&&box!==base&&i<8;i++,box=box.parentElement){
          if(box.closest(EXCLUDED)||box.matches("body,main,form,section"))break;
          const t=box.innerText||"";
          if(t.length>2200)break;
          if(MONEY.test(t)&&box.querySelector('img,a[href],h2,h3,[data-asin]')&&box.querySelectorAll('.sc-list-item,.cart-item,[data-itemid]').length<2){
            rowCandidates.add(box);break;
          }
        }
      }
    }
    const rows=[];
    for(const el of rowCandidates){
      if(!isVisible(el)||el.closest(EXCLUDED)||el.matches("main,section,aside,ul,ol,table,[role=list]"))continue;
      const raw=(el.innerText||"").trim();
      if(raw.length<3||raw.length>2500||SENSITIVE.test(raw.slice(0,80)))continue;
      const attrs=[el.id,typeof el.className==="string"?el.className:"",el.getAttribute("data-testid")].join(" ");
      if(/(?:cart|basket|line)[-_ ]?items\b|item[-_ ]?list|cart[-_ ]?summary/i.test(attrs))continue;
      const explicit=el.matches(".sc-list-item,.cart-item,.basket-item,.line-item,[data-itemid],[data-cart-item-id]")||
        /(?:cart|basket|line)[-_ ]?item(?:\b|[-_])/i.test(attrs);
      const controls=Array.from(el.querySelectorAll("button,input,select,[role=button]")).slice(0,15).map(x=>getControlLabel(x)).join(" ");
      if((el.matches(".sc-list-item[data-asin],.sc-list-item[data-itemid]")&&el.closest("#sc-active-cart,#activeCartViewForm")) || (explicit && (MONEY.test(raw)||ROW_SIGNAL.test(raw+" "+controls))) || (MONEY.test(raw)&&ROW_SIGNAL.test(raw+" "+controls)))rows.push(el);
    }
    // Prefer distinct line items over wrappers that contain several rows.
    const direct=rows.filter(el=>el.matches(".sc-list-item[data-asin],.sc-list-item[data-itemid]")&&el.closest("#sc-active-cart,#activeCartViewForm"));
    const filtered=rows.filter(el=>!direct.some(d=>d!==el&&(d.contains(el)||el.contains(d))));
    const ordered=filtered.filter(el=>!filtered.some(other=>other!==el&&el.contains(other)&&
      filtered.some(third=>third!==el&&third!==other&&el.contains(third)&&!other.contains(third)&&!third.contains(other))));
    const distinct=[];
    for(const el of ordered){
      if(distinct.some(x=>x.contains(el)||el.contains(x)))continue;
      distinct.push(el);cartRows.add(el);cartEvidence.add(el);
    }
    for(const el of summaries)cartEvidence.add(el);
    return [...new Set([...distinct,...summaries])];
  }

  function getCartEvidenceText(el) {
    const images = Array.from(el.querySelectorAll("img[alt]"))
      .slice(0, 8)
      .map(img => img.alt)
      .join(" ");

    return cleanText((cartRows.has(el) ? "Cart item (prior authorization unknown; review only): " : "Cart summary (review only): ") + (el.innerText || "") + " " + images, 600);
  }

  function isDecisionChoice(el) {
    return el.matches(
      'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"], [role="switch"]'
    );
  }

  function choiceContext(el) {
    const label=el.closest("label")||el.labels?.[0];
    if(label&&!label.closest(EXCLUDED))return cleanText(label.innerText,250);
    const parent=el.parentElement;
    if(!parent||parent.matches("main,body,html,section,article,nav,footer,[role=main]")||
      parent.querySelector(EXCLUDED)||parent.querySelectorAll('input,select,button,[role=checkbox],[role=radio]').length>3)return "";
    const raw=String(parent.innerText||"").trim();
    return raw.length<=350&&!SENSITIVE.test(raw)?cleanText(raw,250):"";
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
      ? choiceContext(el).slice(0, 160)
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
    const selector=[
      'input[type=checkbox]','input[type=radio]','[role=checkbox]','[role=radio]','[role=switch]',
      '[role=option]','[aria-checked]','label','button','a[href]','[role=button]','select','input[type=submit]',
      '[class*="payment" i]','[id*="payment" i]','[class*="price" i]','[data-testid*="price" i]',
      '[class*="fee" i]','[class*="surcharge" i]','[class*="urgency" i]','[class*="countdown" i]',
      '[role=timer]','[class*="stock" i]','p','span','h2','h3','[class*="delivery" i]','[class*="shipping" i]'
    ].join(",");
    const buying=/donation|priority boarding|premium support|net banking|paypal|pay on delivery|check\s*out|payment|pay now|buy now|add to (?:cart|bag|basket)|insurance|applecare|protection|warranty|gift wrap|paid add.on|subscription|membership|exchange|\bemi\b|\bupi\b|credit card|debit card|cash on delivery|shipping (?:charge|fee)|delivery (?:charge|fee)|handling fee|service fee|convenience fee|processing fee|place order|order total|subtotal|installment|pay in|extra charge|auto.renew|free trial|no thanks|continue without|opt out|cancel subscription|sponsored/i;
    const urgency=/only\s+\d+\s+left|limited time|offer expires|deal ends|countdown|hurry/i;
    const checkout=pageStage()==="Checkout";
    const cart=getCartRoots();
    const candidates=[];
    for(const el of document.querySelectorAll(selector)){
      if(el.closest(EXCLUDED)||el.closest("nav")||cart.some(root=>root===el||root.contains(el)))continue;
      if(el.matches("label")&&el.control&&isVisible(el.control))continue;
      if(!el.matches('input,button,a,select,label,[role=button],[role=checkbox],[role=radio],[role=option]') &&
        ((el.textContent||"").length>350 || el.querySelector("button,input,select")))continue;
      if(!isVisible(el))continue;
      const text=cleanText(getControlLabel(el),350);
      if(SENSITIVE.test(text.slice(0,70))||SENSITIVE.test([el.id,el.getAttribute("name"),el.getAttribute("aria-label")].join(" ")))continue;
      const context=isDecisionChoice(el)||el.matches("label,[role=option],[aria-checked]")?
        choiceContext(el):"";
      const label=text+" "+context;
      if(!text&&!context)continue;
      const rect=el.getBoundingClientRect();
      if(rect.height>Math.max(window.innerHeight*1.2,900))continue;
      candidates.push({el,text,label,y:rect.top+window.scrollY+rect.height/2});
    }
    const anchors=candidates.filter(x=>buying.test(x.label)||(isDecisionChoice(x.el)&&(checkout||MONEY.test(x.label))));
    const centers=anchors.map(x=>x.y);
    const context=candidates.filter(x=>
      (MONEY.test(x.text)||urgency.test(x.text)||isDecisionChoice(x.el))&&
      (checkout||centers.some(y=>Math.abs(y-x.y)<=window.innerHeight*0.9)));
    return [...new Set([...anchors,...context].map(x=>x.el))];
  }

  function purchaseText(el) {
    let text=cleanText(getControlLabel(el),350);
    if(isDecisionChoice(el)){
      const context=choiceContext(el);
      if(context&&!text.includes(context)&&!SENSITIVE.test(context))text=cleanText(text+" | "+context,500);
    }
    return text;
  }
  function nearbyCharge(el){
    const label=el.labels?.[0]||el.closest("label");
    const box=label?.parentElement||el.parentElement;
    if(!box||box.matches("main,body,html,section,article,nav,footer,form")||box.querySelector(EXCLUDED))return "";
    const raw=String(box.innerText||"").trim();
    if(raw.length>180||SENSITIVE.test(raw)||box.querySelectorAll("input,select,[role=checkbox],[role=switch]").length>1)return "";
    return cleanText(raw,180);
  }
  function elementRecord(el,text,scope) {
    if(!elementIds.has(el))elementIds.set(el,"nb_"+(nextId++));
    const id=elementIds.get(el);
    el.setAttribute("data-nobait-id",id);
    const rect=el.getBoundingClientRect();
    const inViewport=rect.bottom>0&&rect.top<window.innerHeight&&rect.right>0&&rect.left<window.innerWidth;
    return {id,tag:el.tagName.toLowerCase(),type:el.getAttribute("type")||el.getAttribute("role")||null,
      checked:isDecisionChoice(el)?(el.checked===true||el.getAttribute("aria-checked")==="true"):undefined,
      required:el.required===true||el.getAttribute("aria-required")==="true",
      disabled:el.disabled===true||el.getAttribute("aria-disabled")==="true",
      scope,kind:scope==="Cart"&&cartRows.has(el)?"cart_item":isDecisionChoice(el)?"choice":"control",
      quantity:cartRows.has(el)?el.querySelector('select[name*="quantity" i],input[name*="quantity" i]')?.value:undefined,
      priceContext:isDecisionChoice(el)?nearbyCharge(el):"",
      chargeLabel:cartRows.has(el)?cleanText(el.innerText,600):isDecisionChoice(el)?
        cleanText(el.labels?.[0]?.innerText || el.getAttribute("aria-label") || choiceContext(el) || text,350):"",
      in_viewport:inViewport,text};
  }
  function collectPurchaseAll() {
    const priority=e=>e.kind==="choice"?100:/payment|checkout|insurance|protection|warranty|subscription|renew|extra charge|delivery fee|shipping fee|service fee|handling fee|no thanks/i.test(e.text)?80:e.tag==="button"?60:20;
    const all=getShoppingControls().map(el=>elementRecord(el,purchaseText(el),pageStage())).filter(e=>e.text).sort((a,b)=>priority(b)-priority(a));
    const frames=Array.from(document.querySelectorAll("iframe")).filter(el=>isVisible(el)&&/checkout|payment|billing|card|stripe|razorpay|paypal/i.test([el.title,el.id,el.getAttribute("src")].join(" "))).length;
    return {elements:all.slice(0,600),limited:all.length>600,frames};
  }
  function evidenceSafe() {
    if(pageStage()==="Checkout" || /account|login|signin|address/i.test(location.pathname))return false;
    if(Array.from(document.querySelectorAll("input,textarea,[contenteditable=true]")).some(el=>isVisible(el)&&
      ((!["checkbox","radio","button","submit","search","hidden"].includes(el.type)&&el.getAttribute("role")!=="searchbox"&&!/search/i.test([el.id,el.name,el.getAttribute("aria-label")].join(" ")))||SENSITIVE.test([el.id,el.name,el.getAttribute("aria-label")].join(" ")))))return false;
    return !/\b(?:shipping address|delivery address|billing address|card number|CVV|OTP|password)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test((document.body.innerText||"").slice(0,100000));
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
    const heading = document.createElement("strong"); heading.textContent = title;
    const description = document.createElement("span"); description.textContent = message;
    tooltip.append(heading, description);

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
    let applied=0;
    injectStyles();
    document.querySelectorAll(".nobait-tooltip").forEach((el) => el.remove());

    findings.forEach((f) => {
      const el = document.querySelector(`[data-nobait-id="${CSS.escape(f.element_id)}"]`);
      if (!el || (f.evidence && purchaseText(el)!==f.evidence)) return;

      const target = el.type === "checkbox" ? el.closest("label") || el.parentElement || el : el;

      if (f.action === "uncheck_checkbox" && el.type === "checkbox" && el.checked && !el.required && !el.disabled && /insurance|protection plan|extended warranty|applecare|paid add.on|gift wrap|donation|optional/i.test(purchaseText(el)) && MONEY.test(purchaseText(el)) && pageStage()==="Page") {
        if (el.checked) {
          el.click(); // triggers site JS listeners so cart totals update
          if (el.checked) return;
        }
        target.classList.remove("nobait-highlight");
        target.classList.add("nobait-fixed");
        createTooltip(target, "Auto-Fixed", "Pre-selected add-on unchecked.", true);
        applied++;
      } else if (f.action === "neutralize_text" && pageStage()==="Page" && el.matches("button,a,[role=button]") && !el.childElementCount && /^no thanks\b/i.test(getControlLabel(el))) {
        el.textContent = "No thanks";
        target.classList.remove("nobait-highlight");
        target.classList.add("nobait-fixed");
        createTooltip(target, "Neutralized", "Manipulative text rewritten.", true);
        applied++;
      } else {
        target.classList.add("nobait-highlight");
        createTooltip(
          target,
          `Flagged: ${f.pattern}`,
          f.explanation || "Review this element carefully."
        );
      }
    });
    return applied;
  }

  const savedScrolls = new Map();

  let cartScanState = null;
  const cartSignatures = new WeakMap();

  function findCartScrollers(inline) {
    const evidence=getCartEvidenceElements();
    const candidates=new Set();
    for(const el of [...getCartRoots(),...evidence]){
      for(let parent=el;parent&&parent!==document.body&&parent!==document.documentElement;parent=parent.parentElement){
        if(!isVisible(parent)||parent.closest(EXCLUDED))continue;
        if(/auto|scroll|overlay/.test(getComputedStyle(parent).overflowY)&&parent.clientHeight>80&&parent.scrollHeight>parent.clientHeight+20)candidates.add(parent);
      }
    }
    const ordered=[...candidates].sort((a,b)=>evidence.filter(e=>b.contains(e)).length-evidence.filter(e=>a.contains(e)).length);
    return inline?ordered:[null,...ordered];
  }
  function getCartBounds() {
    const els=[...getCartRoots(),...getCartEvidenceElements()].filter(el=>isVisible(el)&&!el.closest(EXCLUDED)&&!["fixed","sticky"].includes(getComputedStyle(el).position));
    if(!els.length)return {start:0,end:window.innerHeight};
    const rects=els.map(el=>el.getBoundingClientRect());
    return {start:Math.max(0,Math.min(...rects.map(r=>r.top+window.scrollY))-80),
      end:Math.min(getPageInfo().height,Math.max(...rects.map(r=>r.bottom+window.scrollY))+80)};
  }
  function currentScroller(){return cartScanState?.roots[cartScanState.index]||null}
  function startRoot(){
    const box=currentScroller();
    if(box){box.scrollIntoView({block:"center",behavior:"instant"});box.scrollTop=0;}
    else if(cartScanState&&!cartScanState.inline)window.scrollTo({top:getCartBounds().start,behavior:"instant"});
  }
  function cartMetrics(){
    const box=currentScroller(), state=cartScanState;
    const position=box?box.scrollTop:window.scrollY;
    const viewport=box?box.clientHeight:window.innerHeight;
    // An inline non-scrollable cart is fully represented by its loaded DOM.
    const height=box?box.scrollHeight:state?.inline?position+viewport:Math.max(viewport,getCartBounds().end);
    return {position,height,viewport,atEnd:position+viewport>=height-5,index:state?.index||0,rootCount:state?.roots.length||1,
      moreRoots:!!state&&state.index+1<state.roots.length,limited:!!state?.limited,
      virtualized:!!state?.virtualized};
  }
  function collectCartViewport() {
    const evidence=getCartEvidenceElements();
    const roots=getCartRoots();
    const controls=Array.from(document.querySelectorAll('button,input[type=checkbox],input[type=radio],select,a[href],[role=button],[role=checkbox],[role=radio],[class*="fee" i],[class*="summary" i]')).filter(el=>
      isVisible(el)&&!el.closest(EXCLUDED)&&!el.closest("nav")&&(
      evidence.some(root=>root===el||root.contains(el))||roots.some(root=>root.contains(el))||
      (pageStage()==="Cart"&&/subtotal|order total|extra charge|insurance|protection|paid add.on|delivery fee|shipping fee|service fee|tax/i.test(getControlLabel(el)))));
    const elements=[];
    // All rendered rows are useful even if they're currently below the viewport.
    // Scroll traversal separately discovers lazy-mounted / virtualized rows.
    for(const el of new Set([...evidence,...controls])){
      if(!isVisible(el)||el.closest(EXCLUDED))continue;
      const text=cartEvidence.has(el)?getCartEvidenceText(el):purchaseText(el);
      if(!text||SENSITIVE.test(text.slice(0,80)))continue;
      if(cartRows.has(el)&&cartSignatures.has(el)&&cartSignatures.get(el)!==text){
        el.removeAttribute("data-nobait-id");
        elementIds.delete(el);
        if(cartScanState)cartScanState.virtualized=true;
      }
      cartSignatures.set(el,text);
      elements.push(elementRecord(el,text,"Cart"));
    }
    return {elements:elements.slice(0,1000),limited:elements.length>1000,virtualized:!!cartScanState?.virtualized};
  }

  let reviewHost;
  function showCartReview(m){
    reviewHost?.remove();
    if(!m.items?.length)return;
    const host=document.createElement("div");
    reviewHost=host;
    document.documentElement.append(host);
    const shadow=host.attachShadow({mode:"closed"});
    function make(tag,parent,text){
      const node=document.createElement(tag);
      if(text!==undefined)node.textContent=text;
      parent.append(node);return node;
    }
    make("style",shadow,`
      dialog{font:15px/1.45 system-ui;color:#f8fafc;background:#11151d;border:1px solid #384252;border-radius:18px;padding:22px;width:min(440px,84vw);max-height:85vh;overflow:auto;box-shadow:0 12px 48px #0007}
      dialog::backdrop{background:#0008} h2{font-size:21px;line-height:1.2;margin:6px 0 10px}
      small,p{color:#cbd5e1;margin:8px 0}strong{color:#5ee7ba}section{max-height:33vh;overflow:auto}
      label{display:flex;align-items:flex-start;gap:9px;padding:10px 0;border-top:1px solid #384252;cursor:pointer}
      span{flex:1;overflow-wrap:anywhere}input{accent-color:#ef4444;margin-top:4px}b{white-space:nowrap}
      footer{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}button{flex:1;cursor:pointer;background:#222b38;border:1px solid #526174;border-radius:8px;color:white;padding:11px;font:600 14px system-ui}
      button:last-child{background:#087957}button:focus-visible,input:focus-visible{outline:3px solid #fff}
    `);
    const d=make("dialog",shadow);
    d.setAttribute("aria-label","NoBait cart review");
    make("small",d,"NoBait • Cart review");
    make("h2",d,"Continue with this cart?");
    make("p",d,m.items.length+" item rows detected."+(m.partial?" Cart coverage is incomplete.":"")+" Tick anything you don’t want to estimate what you could save.");
    const fmt=n=>"₹"+(n/100).toLocaleString("en-IN",{maximumFractionDigits:2});
    make("strong",d,m.total?"Optional extras found: "+fmt(m.total):"No optional extra with a clear price found.");
    const list=make("section",d), chosen=new Set();
    const total=make("p",d);
    total.setAttribute("aria-live","polite");
    function update(){
      const rows=m.items.filter(x=>chosen.has(x.id));
      const missing=rows.filter(x=>!x.paise).length;
      total.textContent="Selected items: "+fmt(rows.reduce((a,x)=>a+x.paise,0))+(missing?" + "+missing+" unpriced":"")+". Calculated separately to avoid double counting.";
      keep.disabled=chosen.size>0;keep.style.opacity=keep.disabled?".5":"1";
    }
    for(const x of m.items){
      const line=make("label",list),box=make("input",line);
      box.type="checkbox";
      make("span",line,x.name);make("b",line,x.paise?fmt(x.paise):"Verify price");
      box.onchange=()=>{if(box.checked)chosen.add(x.id);else chosen.delete(x.id);update()};
    }
    make("small",d,"Both choices leave the cart unchanged. No order or payment will be submitted.");
    const buttons=make("footer",d),review=make("button",buttons,"Review cart"),keep=make("button",buttons,"Keep this cart");
    function finish(choice){
      d.close();host.remove();
      const ids=[...chosen];
      if(choice==="review"){
        const target=document.querySelector('[data-nobait-id="'+CSS.escape(ids[0]||m.items[0].id)+'"]');
        target?.scrollIntoView({block:"center",behavior:"smooth"});
      }
      chrome.runtime.sendMessage({type:"NB_CART_DECISION",token:m.token,choice,ids}).catch(()=>{});
    }
    review.onclick=()=>finish("review");keep.onclick=()=>finish("keep");
    d.oncancel=()=>host.remove();update();d.showModal();
  }

  let progressHost,progressTimer;
  function cartProgress(message,final){
    if(!progressHost?.isConnected){
      progressHost=document.createElement("aside");
      progressHost.style.cssText="position:fixed!important;bottom:20px!important;right:18px!important;z-index:2147483647!important;pointer-events:none!important";
      const root=progressHost.attachShadow({mode:"open"});
      const text=document.createElement("div");
      text.setAttribute("role","status");
      text.style.cssText="background:#10141c;color:#fff;border:1px solid #37ca9c;border-radius:12px;box-shadow:0 4px 24px #0004;padding:14px 18px;max-width:310px;font:14px/1.45 system-ui";
      root.append(text);document.documentElement.append(progressHost);
    }
    progressHost.shadowRoot.firstChild.textContent="NoBait · "+message;
    clearTimeout(progressTimer);
    progressTimer=setTimeout(()=>progressHost?.remove(),final?12000:40000);
  }
  // Page-only result panel. It has no cart controls or access to payment fields.
  let pagePanelCleanup;
  function showPageSummary(m,reply){
    pagePanelCleanup?.();
    const host=document.createElement("div");
    document.documentElement.append(host);
    const root=host.attachShadow({mode:"closed"});
    function add(tag,parent,text,cls){
      const el=document.createElement(tag);
      if(text!==undefined)el.textContent=text;
      if(cls)el.className=cls;
      parent.append(el);
      return el;
    }
    add("style",root,`
      :host{all:initial!important}
      dialog,button{font:14px/1.45 system-ui,sans-serif}
      dialog{color-scheme:dark;color:#f4f6fa;background:#101217;border:1px solid #353b47;border-radius:18px;padding:20px;width:min(425px,85vw);max-height:82vh;box-shadow:0 22px 85px #0009;overflow:auto}
      dialog::backdrop{background:#06091488}
      header,.stats,footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
      h2{margin:0;font-size:19px}h3{margin:16px 0 7px;font-size:14px}
      small,p{color:#bbc4d2;font-size:13px;margin:5px 0;overflow-wrap:anywhere}
      .stats{margin:15px 0 9px;align-items:stretch}
      article{background:#191e27;padding:12px;border-radius:10px;min-width:0;flex:1}
      strong{font-size:24px;display:block;overflow-wrap:anywhere}
      .green{color:#5ae0af}
      section{max-height:35vh;overflow:auto}
      .issue{border-left:3px solid #f65d60;padding:5px 10px;margin:10px 0;background:#191e27;overflow-wrap:anywhere}
      .medium{border-left-color:#ffbd58}.low{border-left-color:#99b4d9}
      button{background:#df363b;color:white;border:none;border-radius:9px;padding:10px 15px;cursor:pointer;font-weight:650}
      button:focus-visible{outline:3px solid #7bcfff}
      .close{background:transparent;padding:3px 8px;font-size:20px}
      .reopen{position:fixed;bottom:18px;left:18px;z-index:2147483647;color:white;background:#171b23;border:1px solid #64748b;box-shadow:0 4px 20px #0004}
      footer{border-top:1px solid #353b47;margin-top:14px;padding-top:12px}
      [hidden]{display:none!important}
    `);
    const money=p=>"₹"+(p/100).toLocaleString("en-IN",{maximumFractionDigits:2});
    const d=add("dialog",root);
    d.setAttribute("aria-label","NoBait main page results");
    const header=add("header",d);
    add("h2",header,"NoBait · This page");
    const close=add("button",header,"×","close");
    close.setAttribute("aria-label","Close page results");
    const stats=add("div",d,undefined,"stats");
    function stat(label,value,cls){
      const tile=add("article",stats);
      add("small",tile,label);add("strong",tile,value,cls);
    }
    stat("Suspected patterns",m.analyzed?String(m.findings.length):"—");
    stat("Potential savings",m.total?money(m.total):"—","green");
    add("p",d,m.complete?m.analyzed+" purchase controls analyzed.":("Partial scan · "+m.reason));
    const body=add("section",d);
    if(m.charges.length){
      add("h3",body,"Optional charges to review");
      for(const c of m.charges){
        add("b",body,c.label+" · "+(c.conflict?"Check price":money(c.paise)),"green");
        add("p",body,c.conflict?"Different prices found. Excluded from the total.":c.example);
      }
      add("p",body,"Each category counts once. Savings depend on whether you can remove the extra.");
    }else add("p",body,"No clearly priced optional charge identified.");
    if(m.findings.length)add("h3",body,"What to check");
    for(const f of m.findings){
      const box=add("div",body,undefined,"issue "+f.severity);
      add("b",box,f.pattern+" · "+f.severity);
      add("p",box,f.explanation);
    }
    if(!m.findings.length&&m.analyzed)add("p",body,"No suspected patterns found in the controls checked.");
    const footer=add("footer",d),hint=add("small",footer);
    const go=add("button",footer,"Continue scan");
    const again=add("button",root,"NoBait · Page results","reopen");
    again.hidden=true;
    let done=false,seconds=10,timer;
    const finish=()=>{
      clearInterval(timer);
      if(d.open)d.close();
      again.hidden=false;
      if(!done){done=true;reply({ok:true});}
    };
    pagePanelCleanup=()=>{finish();host.remove();};
    close.onclick=go.onclick=finish;
    d.oncancel=e=>{e.preventDefault();finish();};
    again.onclick=()=>{
      again.hidden=true;go.textContent="Close";
      hint.textContent="Results from this page only.";d.showModal();
    };
    hint.textContent="Scan continues in 10s";
    try{d.showModal();}catch{pagePanelCleanup();return;}
    timer=setInterval(()=>{
      seconds--;
      if(seconds<=0)finish();
      else hint.textContent="Scan continues in "+seconds+"s";
    },1000);
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if(message.type==="NB_PAGE_SUMMARY"){
      try{showPageSummary(message,sendResponse);}catch{sendResponse({ok:false});}
      return true;
    }
    if(message.type==="NB_CART_PROGRESS"){cartProgress(message.text,message.final);sendResponse({ok:true});return false;}
    if(message.type==="NB_CART_READY"){
      try{
        const count=getCartEvidenceElements().filter(e=>cartRows.has(e)).length;
        const empty=!!document.querySelector("#sc-empty-cart,[data-testid=empty-cart],.cart-empty")||
          /your (?:amazon )?(?:shopping )?(?:cart|basket|bag) is empty/i.test(document.querySelector("h1,h2")?.innerText||"");
        sendResponse({count,empty,stage:pageStage()});
      }catch(err){sendResponse({error:err.message});}
      return false;
    }
    if(message.type==="NB_CART_REVIEW"){showCartReview(message);sendResponse({ok:true});return true;}
    if (message.type === "NB_FLOW_INFO") { sendResponse(findFlow()); return true; }
    if (message.type === "NB_EVIDENCE_SAFE") { sendResponse({safe:evidenceSafe()}); return true; }
    if (message.type === "NB_PURCHASE_COLLECT_ALL") { sendResponse(collectPurchaseAll()); return true; }
    if (message.type === "NB_OPEN_DRAWER") {
      const button=findCartDrawerButton();
      if(!button){sendResponse({ok:false});return true;}
      button.click();
      setTimeout(()=>sendResponse({ok:true,...findFlow()}),500);
      return true;
    }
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
      reviewHost?.remove();
      clearOldOverlays();
      const inline=!!message.inline;
      const found=findCartScrollers(inline);
      const roots=found.slice(0,6);
      if(!roots.length)roots.push(null);
      cartScanState={roots,inline,index:0,originalX:window.scrollX,originalY:window.scrollY,
        originalTops:roots.map(el=>el?el.scrollTop:0),limited:found.length>6,virtualized:false};
      startRoot();
      setTimeout(()=>sendResponse(cartMetrics()),300);return true;
    }
    if (message.type === "NB_CART_COLLECT") { sendResponse(collectCartViewport()); return true; }
    if (message.type === "NB_CART_METRICS") { sendResponse(cartMetrics()); return true; }
    if (message.type === "NB_CART_NEXT") {
      const m=cartMetrics(),box=currentScroller();
      if(m.atEnd&&m.moreRoots){cartScanState.index++;startRoot();}
      else {
        const next=Math.min(Math.max(0,m.height-m.viewport),m.position+Math.max(1,Math.floor(m.viewport*.85)));
        if(box)box.scrollTop=next;else window.scrollTo({top:next,behavior:"instant"});
      }
      setTimeout(()=>sendResponse(cartMetrics()),250);return true;
    }
    if (message.type === "NB_CART_RESTORE") {
      if(cartScanState){
        cartScanState.roots.forEach((el,i)=>{if(el)el.scrollTop=cartScanState.originalTops[i]});
        window.scrollTo({top:cartScanState.originalY,left:cartScanState.originalX,behavior:"instant"});
        cartScanState=null;
      }
      sendResponse({ok:true});return true;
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
      }, 250);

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
      pagePanelCleanup?.();pagePanelCleanup=undefined;
      reviewHost?.remove();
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
      const applied=applyFixes(message.findings || []);
      sendResponse({ ok: true, applied });
      return true;
    }
    return false;
  });
})();