let API = "http://127.0.0.1:8000";
const KEY = "nobaitCombinedAudit";
const MAX_PAGE_AREAS = 6;
const MAX_CART_AREAS = 40;
const MAX_REQUESTS = 40;
const MAX_PAGE_ELEMENTS = 240;
const MAX_CART_ELEMENTS = 1000;
const MAX_CHECKOUT_STAGES = 3;
let busy = false;
async function connectBackend(job) {
  for (const base of ["http://127.0.0.1:8000", "http://localhost:8000"]) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(base + "/openapi.json", {signal: controller.signal});
      if (response.ok) {
        API = base;
        job.apiBase = base;
        return;
      }
    } catch (_) {
    } finally { clearTimeout(timeout); }
  }
  throw new Error("Backend unavailable at port 8000. Start Uvicorn in NoBait-git/backend and retry.");
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function save(job, message) {
  if (message !== undefined) job.message = message;
  job.updatedAt = Date.now();
  await chrome.storage.session.set({ [KEY]: job });
}

async function activeTab(job, expectedUrl) {
  const [tab] = await chrome.tabs.query({ active: true, windowId: job.windowId });
  if(tab&&tab.id===job.tabId&&expectedUrl&&tab.url!==expectedUrl&&job.pages.at(-1)?.scope==="Cart"){
    const before=new URL(expectedUrl),after=new URL(tab.url);
    if(before.origin===after.origin&&before.pathname===after.pathname&&before.hash===after.hash){
      const flow=await send(job,{type:"NB_FLOW_INFO"});
      if(flow?.stage==="Cart")return tab;
    }
  }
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
    scope, url, findings: [], sections: [], visited: 0, cartItems: 0, collectedElements: 0,
    analyzedSections: 0, uniqueElements: 0, complete: false,
    reason: "", evidenceSize: 0, omittedEvidence: 0
  };
}

// Keep screenshot evidence optional: DOM analysis must continue if capture fails.
async function screenshot(job, url) {
  await activeTab(job, url);
  const safety=await send(job,{type:"NB_EVIDENCE_SAFE"});
  if(!safety?.safe)return "";
  try {
    const data=await chrome.tabs.captureVisibleTab(job.windowId,{format:"jpeg",quality:45});
    await activeTab(job,url);
    return typeof data==="string"&&data.length<=900000?data:"";
  } catch (_) {
    await activeTab(job,url);
    return "";
  }
}

function addEvidence(page, data, y) {
  const max = 900000;
  const section = { y, screenshot: "", analyzed: false };
  if (data && page.evidenceSize + data.length <= max) {
    page.evidenceSize += data.length;
    section.screenshot = data;
  } else if (data) {
    page.omittedEvidence++;
  }
  page.sections.push(section);
  return section;
}

// Monetary review is independent of whether a control may be changed.
const chargeTypes = [
  ["Insurance", /\binsurance\b/i],
  ["Warranty", /\b(?:extended warranty|warranty)\b/i],
  ["Protection plan", /\b(?:applecare|protection plan|device protection)\b/i],
  ["Gift wrapping", /gift[ -]?wrap/i],
  ["Donation", /\bdonation\b/i],
  ["Priority boarding", /priority boarding/i],
  ["Premium support", /premium support/i],
  ["Packaging", /optional packaging|packaging fee/i],
  ["Cancellation protection", /cancellation protection|cancellation cover/i],
  ["Optional add-on", /\b(?:optional|paid) add[ -]?on\b/i]
];
function onePrice(text){
  const values=[...String(text).matchAll(/(?:₹|\bINR\b|\bRs\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)(?![\d.])/gi)];
  if(!values.length||/\b(?:EMI|monthly|per month|per year|yearly|recurring|annual|per day|starting at|up to|cashback)\b|\/\s*(?:mo|month|yr|year|day)\b/i.test(text))return 0;
  const numbers=values.map(m=>m[1]);
  if(numbers.some(x=>! /^(?:\d+|\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(x)))return 0;
  const prices=new Set(numbers.map(x=>Math.round(Number(x.replaceAll(",",""))*100)));
  const [n]=prices;
  return prices.size===1&&Number.isSafeInteger(n)&&n>0?n:0;
}
function cartEntry(e){
  const name=String(e.chargeLabel||e.text||"").replace(/^Cart item \(.*?\):\s*/i,"").trim();
  const multiple=/\b(?:qty|quantity)\s*:?\s*(?:[2-9]|\d{2,})\b/i.test(name)||Number(e.quantity)>1;
  return {id:e.id,name:name.slice(0,180),paise:multiple?0:onePrice(name)};
}
function chargeFor(e){
  const row=e.scope==="Cart"&&e.kind==="cart_item";
  if(e.required||e.disabled||(!row&&!(e.checked===true&&["checkbox","switch","radio"].includes(e.type))))return null;
  const label=String(e.chargeLabel||e.text||"").split(" | ")[0].trim();
  const raw=onePrice(label)||row?label:String(e.priceContext||e.text||label);
  const kind=chargeTypes.find(([,re])=>re.test(label+" "+raw));
  if(!kind||/\b(?:mandatory|required|included|free|discount|refund|trial|subtotal|tax|card number|account number|ending in)\b/i.test(raw))return null;
  const paise=row?cartEntry(e).paise:onePrice(raw);
  if(!paise)return null;
  const name=label.replace(/^Cart item \(.*?\):\s*/i,"");
  if(row&&(!/^(?:(?:optional|add.on|paid|travel|flight|mobile|device|product|extended|screen|accidental|purchase|phone|trip|shipping|order|extra|additional|one.year|\d+[- ](?:years?|months?))\s+){0,4}(?:insurance|warranty|applecare|protection plan|gift[ -]?wrap|donation|priority boarding|premium support|add[ -]?on|packaging|cancellation protection)\b/i.test(name)))return null;
  return {label:kind[0],paise,example:name.slice(0,135),id:e.id};
}
function summarize(job){
  const entries=new Map();
  for(const page of job.pages){
    for(const c of page.charges||[]){
      const key=c.label.toLowerCase();
      let item=entries.get(key);
      if(!item){item={label:c.label,paise:c.paise,example:c.example,stages:[],conflict:false};entries.set(key,item);}
      if(item.paise!==c.paise)item.conflict=true;
      if(!item.stages.includes(page.scope))item.stages.push(page.scope);
    }
  }
  job.savings=[...entries.values()];
  job.totalPaise=job.savings.reduce((sum,item)=>sum+(item.conflict?0:item.paise),0);
}
async function recheckPayment(job,url){
  await save(job,"Rechecking payment options for selected extras and newly displayed fees…");
  await delay(900);
  await activeTab(job,url);
  const flow=await send(job,{type:"NB_FLOW_INFO"});
  if(!flow?.paymentVisible)return false;
  const page=await scanPurchase(job,url,"Payment recheck");
  if(page.failed)throw Error(page.reason);
  if(!page.uniqueElements){page.complete=false;return false;}
  const finalFlow=await send(job,{type:"NB_FLOW_INFO"});
  if(!finalFlow?.paymentVisible){page.complete=false;page.reason+=" Payment controls disappeared before verification.";return false;}
  const previous=job.pages.slice(0,-1).reverse().find(p=>p.scope==="Checkout"&&p.url===url);
  if(previous){
    // The most recent selection supersedes the first pass for this document.
    const old=new Set((previous.charges||[]).map(x=>x.label+"|"+x.paise));
    if(page.complete)previous.charges=[];
    for(const c of page.charges||[]){
      if(!old.has(c.label+"|"+c.paise))page.reason+=" Newly observed optional charge: "+c.label+".";
    }
    const same=(a,b)=>a.pattern.toLowerCase()===b.pattern.toLowerCase()&&a.evidence===b.evidence;
    previous.findings=previous.findings.filter(f=>!page.findings.some(g=>same(f,g)));
  }
  summarize(job);
  return true;
}

async function analyze(job,page,elements,data,y,seen) {
  const fresh=elements.filter(e=>typeof e.id==="string"&&!seen.has(e.id));
  // Send one viewport image, at most, for this stage; all loaded DOM rows are still analyzed.
  fresh.sort((a,b)=>Number(!!b.in_viewport)-Number(!!a.in_viewport));
  for(let i=0;i<fresh.length;i+=80){
    const batch=fresh.slice(i,i+80);
    if(job.requests>=MAX_REQUESTS)throw Error("AI request limit reached; remaining evidence not analyzed.");
    await activeTab(job,page.url);
    const section=addEvidence(page,i===0?data:"",y);
    section.elements=batch.length;
    job.requests++;
    if(page.scope==="Cart")await progress(job,"Analyzing cart evidence "+(i+batch.length)+"/"+fresh.length+"…");
    await save(job,`Analyzing ${page.scope.toLowerCase()} evidence ${i+batch.length}/${fresh.length}...`);
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),28000);
    try {
      const url=new URL(page.url);
      // Do not send URL query parameters or fragments that may contain session details.
      const response=await fetch(API+"/scan",{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
        body:JSON.stringify({url:url.origin+url.pathname,screenshot_base64:i===0?data:"",elements:batch})});
      if(!response.ok)throw Error("Backend returned "+response.status+". See Uvicorn terminal.");
      const result=await response.json();
      if(!Array.isArray(result.findings))throw Error("Invalid backend response.");
      const lookup=new Map(batch.map(e=>[e.id,e]));
      for(const f of result.findings){
        const el=lookup.get(f?.element_id);
        if(!el||typeof f.pattern!=="string"||page.findings.some(x=>x.element_id===f.element_id&&x.pattern===f.pattern))continue;
        let explanation=String(f.explanation||"").slice(0,1000);
        const addon=/insurance|protection plan|extended warranty|applecare|paid add.on|gift wrap|donation|optional|priority boarding|premium support/i;
        const paid=/(?:₹|Rs\.?|INR)\s*\d/i;
        // Existing cart contents alone cannot prove absence of consent.
        if(page.scope==="Cart"&&/basket sneaking/i.test(f.pattern)){
          if(!addon.test(el.text)&&!/automatically added|pre.selected|pre.checked/i.test(el.text))continue;
          explanation="Possible add-on or preselection in the cart. Review whether you deliberately chose it; existing cart contents do not establish lack of consent.";
        }
        const canUncheck=page.scope==="Page"&&f.action==="uncheck_checkbox"&&el.tag==="input"&&el.type==="checkbox"&&el.checked&&!el.required&&!el.disabled&&addon.test(el.text)&&paid.test(el.text);
        const canNeutralize=page.scope==="Page"&&f.action==="neutralize_text"&&/^no thanks\b/i.test(el.text)&&["button","a"].includes(el.tag);
        const action=canUncheck?"uncheck_checkbox":canNeutralize?"neutralize_text":"highlight";
        page.findings.push({element_id:f.element_id,pattern:f.pattern.slice(0,120),
          severity:["low","medium","high"].includes(f.severity)?f.severity:"low",
          explanation,action,replacement_text:canNeutralize?"No thanks":null,
          estimated_savings:(chargeFor(el)?.paise||0)/100,
          evidence:String(el.text||"").slice(0,600)});
      }
      page.charges ||= [];
      for(const e of batch){
        const c=chargeFor(e);
        if(!c)continue;
        page.charges.push(c);
        if(!page.findings.some(f=>f.element_id===e.id)){
          page.findings.push({element_id:e.id,pattern:"Optional charge to review",severity:"low",action:"highlight",
            explanation:"Check whether you intended to include "+c.label.toLowerCase()+". Prior consent is unknown.",
            evidence:c.example,estimated_savings:c.paise/100,replacement_text:null});
        }
      }
      summarize(job);
      batch.forEach(e=>seen.add(e.id));
      page.uniqueElements=seen.size;
      section.analyzed=true;page.analyzedSections++;
      await save(job);
    } catch(e) {
      if(e.name==="AbortError")throw Error("Backend analysis timed out. Check the API provider and Uvicorn log.");
      if(e.name==="TypeError")throw Error("Failed to fetch analysis from backend. Keep Uvicorn running and retry.");
      throw e;
    } finally {clearTimeout(timeout);}
  }
  return fresh.length>0;
}
function merge(target,items,limit,initialViewport=false) {
  let limited=false;
  for(const e of items||[]){
    if(typeof e.id!=="string")continue;
    if(target.has(e.id)||target.size<limit)target.set(e.id,{...e,in_viewport:target.has(e.id)?target.get(e.id).in_viewport:initialViewport&&e.in_viewport});
    else limited=true;
  }
  return limited;
}
function uniqueTargets(plan){
  const sorted=(plan?.targets||[]).filter(t=>Number.isFinite(t.y)).sort((a,b)=>a.y-b.y);
  if(sorted.length<=MAX_PAGE_AREAS)return sorted;
  // Sample only recognized purchase anchors, not every viewport or review section.
  return Array.from({length:MAX_PAGE_AREAS},(_,i)=>sorted[Math.round(i*(sorted.length-1)/(MAX_PAGE_AREAS-1))]);
}
async function scanPurchase(job,url,scope="Page"){
  const page=newPage(scope,url);job.pages.push(page);
  const seen=new Set(),collected=new Map();
  let original=null,firstImage="",limited=false,frames=0,touchedAll=true;
  try {
    original=await send(job,{type:"NB_PAGE_INFO"});
    if(!original)throw Error("Refresh the webpage so NoBait can inspect it.");
    const plan=await send(job,{type:"NB_PURCHASE_PLAN"});
    if(!plan||!Array.isArray(plan.targets))throw Error("Focused purchase detection is not responding.");
    const collect=async()=>{
      const dom=await send(job,{type:"NB_PURCHASE_COLLECT_ALL"});
      if(!dom||!Array.isArray(dom.elements))throw Error("Could not collect purchase/payment controls.");
      limited=merge(collected,dom.elements,MAX_PAGE_ELEMENTS,page.visited===0)||limited||!!dom.limited;
      frames=Math.max(frames,dom.frames||0);page.collectedElements=collected.size;
    };
    await save(job,"Collecting all loaded "+scope.toLowerCase()+" purchase controls...");
    await collect();page.visited=1;
    firstImage=scope==="Page"?await screenshot(job,url):"";
    const targets=uniqueTargets(plan);
    touchedAll=targets.length===plan.targets.length;
    for(const target of targets){
      if(limited)break;
      if(Math.abs(target.y-original.scrollY)<80)continue;
      await activeTab(job,url);
      await save(job,`Checking ${scope.toLowerCase()} purchase anchor ${page.visited}/${targets.length+1}...`);
      const view=await send(job,{type:"NB_TARGET_SCROLL",id:target.id,y:target.y});
      if(!view)continue;
      page.visited++;
      await collect();
    }
    // Send the whole focused DOM collection in batches, instead of one expensive AI call per scroll.
    if(collected.size)await analyze(job,page,[...collected.values()],firstImage,original.scrollY,seen);
    page.complete=collected.size>0&&seen.size===collected.size&&!limited&&!frames&&touchedAll;
    page.reason=collected.size?(`${seen.size}/${collected.size} loaded purchase controls analyzed.`):"No relevant purchase/payment controls identified.";
    if(limited)page.reason+=" Element safety limit reached.";
    if(!touchedAll)page.reason+=" Some purchase anchors were sampled rather than individually scrolled.";
    if(frames)page.reason+=" Embedded frames are not inspected.";
    if(!firstImage)page.reason+=" Screenshot skipped or unavailable; DOM evidence retained.";
    if(!page.complete&&collected.size===0)page.reason+=" Refresh or open the relevant purchase page.";
  }catch(e){page.failed=true;page.complete=false;page.reason=e.message||"Purchase scan interrupted";}
  finally{
    try{
      await activeTab(job,url);
      if(original)await send(job,{type:"NB_RESTORE_SCROLL",y:original.scrollY,x:original.scrollX});
      if(page.findings.length)await send(job,{type:"HIGHLIGHT_FINDINGS",findings:page.findings});
    }catch(_){}
    await save(job);
  }
  return page;
}
async function progress(job,text,final=false){
  await send(job,{type:"NB_CART_PROGRESS",text,final});
}
async function waitCart(job,inline){
  let previous=0,answered=false,empty=false;
  for(let i=0;i<30;i++){
    await activeTab(job);
    const state=await send(job,{type:"NB_CART_READY"});
    if(state?.error)throw Error("Cart reader: "+state.error);
    if(state){
      answered=true;
      if(!inline&&state.stage!=="Cart")throw Error("Cart redirected to a different page. Check login or site verification.");
      if(state.count>0&&state.count===previous)return state;
      if(state.empty&&!state.count&&empty)return state;
      previous=state.count;empty=state.empty;
    }
    if(i===0||i===10||i===20){
      await save(job,"Waiting for cart items to load…");
      await progress(job,"Waiting for cart items to load…");
    }
    await delay(350);
  }
  if(!answered)throw Error("Cart reader did not respond. Reload NoBait and refresh the cart.");
  return {count:previous,empty:false};
}
async function scanCart(job,url,inline=false){
  const page=newPage("Cart",url);job.pages.push(page);
  const seen=new Set(),collected=new Map();let started=false,finished=false,limited=false,virtualized=false,firstImage="",startY=0;
  try{
    const ready=await waitCart(job,inline);
    const current=await activeTab(job);
    if(new URL(current.url).origin!==new URL(url).origin)throw Error("Cart changed sites.");
    page.url=url=current.url;
    if(ready.empty&&!ready.count){page.complete=true;page.reason="The storefront reports an empty cart.";return page;}
    await progress(job,"Found "+ready.count+" cart rows. Checking the full list…");
    let view=await send(job,{type:"NB_CART_START",inline});
    if(!view)throw Error("Cart content script did not respond.");
    started=true;startY=view.position;firstImage=inline?"":await screenshot(job,url);
    async function collect(){
      const dom=await send(job,{type:"NB_CART_COLLECT"});
      if(!dom||!Array.isArray(dom.elements))throw Error("Could not collect cart evidence.");
      limited=merge(collected,dom.elements,MAX_CART_ELEMENTS,page.visited===1)||limited||!!dom.limited;
      virtualized=virtualized||!!dom.virtualized;
      page.collectedElements=collected.size;
      page.items=[...collected.values()].filter(e=>e.kind==="cart_item").map(cartEntry);
      page.cartItems=page.items.length;
    }
    for(let i=0;i<MAX_CART_AREAS;i++){
      await activeTab(job,url);
      await save(job,`Checking cart area ${i+1}; ${page.cartItems} item rows found...`);
      page.visited++;
      await collect();
      await progress(job,"Reading cart · "+page.cartItems+" item rows found · area "+page.visited);
      limited=limited||!!view.limited;virtualized=virtualized||!!view.virtualized;
      if(limited)break;
      if(view.atEnd){
        // Lazy rows may mount after the bottom is reached. Always collect again,
        // even if the scroll height did not change.
        await delay(450);
        const updated=await send(job,{type:"NB_CART_METRICS"});
        if(!updated)throw Error("Could not determine cart scroll position.");
        view=updated;await collect();
        if(view.atEnd&&!view.moreRoots){finished=true;break;}
      }
      const prev=view;
      view=await send(job,{type:"NB_CART_NEXT"});
      if(!view)throw Error("Could not continue cart scrolling.");
      if(view.index===prev.index && view.position<=prev.position && !view.atEnd){page.reason="Cart stopped scrolling before reaching the end.";break;}
    }
    if(collected.size){
      await progress(job,"Analyzing "+page.cartItems+" cart rows and related controls…");
      await analyze(job,page,[...collected.values()],firstImage,startY,seen);
    }
    page.complete=finished&&!limited&&!virtualized&&page.cartItems>0&&seen.size===collected.size;
    page.reason+=(page.reason?" ":"")+`${page.cartItems} distinct observed cart item rows; ${seen.size}/${collected.size} cart evidence elements analyzed.`;
    if(!finished)page.reason+=" Scroll safety limit or unrecognized scroll area.";
    if(limited)page.reason+=" Cart evidence/container limit reached.";
    if(virtualized)page.reason+=" Virtualized rows changed; complete unique-cart coverage cannot be guaranteed.";
    if(!page.cartItems)page.reason+=" No distinct cart rows recognized (empty or unsupported layout).";
    if(!firstImage)page.reason+=" Screenshot skipped or unavailable; DOM evidence retained.";
  }catch(e){page.failed=true;page.complete=false;page.reason=e.message||"Cart scan interrupted."}
  finally{
    try{
      await activeTab(job,url);
      if(started)await send(job,{type:"NB_CART_RESTORE"});
      if(page.findings.length)await send(job,{type:"HIGHLIGHT_FINDINGS",findings:page.findings});
      await progress(job,page.failed?page.reason:page.cartItems?
        page.cartItems+" cart rows found · "+page.uniqueElements+" evidence elements analyzed.":page.reason,true);
    }catch(_){}
    await save(job);
  }
  return page;
}

// Open scan tabs separately, preserving the user's original product/payment page.
async function openStage(job,target,scope){
  const original=await activeTab(job);
  const u=new URL(target),origin=new URL(job.originalUrl).origin;
  if(!/^https?:$/.test(u.protocol)||u.origin!==origin||u.username||u.password||u.search||
    (u.hash&&(!/^#\//.test(u.hash)||u.hash.includes("?"))))throw Error("No safe same-site link found.");
  const path=u.pathname+(u.hash?u.hash.slice(1):"");
  const cart=/(?:^|\/)(?:cart|basket|bag|viewcart|shoppingcart|shopping-cart|shopping-bag|shopping-basket)(?:\/|\.|$)/i;
  const checkout=/(?:^|\/)(?:checkout|check-out|payment|payments|payment-options|payment-methods|payselect|billing|order-review|review-order)(?:\/|\.|$)/i;
  if(!(scope==="Cart"?cart:checkout).test(path)||/(?:^|[\/_.-])(?:add|remove|delete|update|submit|place-order|placeorder|order-confirm|confirm-order|pay-now|buy-now|purchase|logout|signin|login|auth)(?:[\/_.-]|$)/i.test(path))throw Error("Unsafe navigation blocked.");
  await save(job,"Opening "+scope.toLowerCase()+" automatically...");
  let tab;
  try{
    tab=await chrome.tabs.create({url:u.href,active:true,windowId:job.windowId,openerTabId:original.id});
    job.tabId=tab.id;job.openedTabs.push(tab.id);
    for(let i=0;i<60;i++){
      await delay(300);
      const t=await activeTab(job);
      if(!/^https?:\/\//i.test(t.url||""))continue;
      if(new URL(t.url).origin!==origin||/\/(?:signin|sign-in|login|auth|challenge|captcha)(?:\/|$)/i.test(new URL(t.url).pathname))throw Error(scope+" needs login/verification or redirected to a different origin.");
      if(i===10||i===30){
        try{await chrome.scripting.executeScript({target:{tabId:t.id},files:["content.js"]});}catch(_){}
      }
      const flow=await send(job,{type:"NB_FLOW_INFO"});
      if(flow?.stage===scope){
        if(scope==="Cart")await progress(job,"Cart opened. Checking for items…");
        return {id:t.id,url:t.url,flow};
      }
      // Rendering may not yet have finished, so allow a short retry window.
    }
    throw Error(scope+" did not open as a recognizable "+scope.toLowerCase()+" page.");
  }catch(e){
    // Return focus to the previous scan tab without modifying the destination page.
    if(tab){try{await activeTab(job);await chrome.tabs.update(original.id,{active:true});job.tabId=original.id;}catch(_){}}
    throw e;
  }
}
async function activate(job,tab){
  await activeTab(job);
  if(job.tabId!==tab.id){await chrome.tabs.update(tab.id,{active:true});job.tabId=tab.id;}
  const current=await activeTab(job);
  if(current.url!==tab.url){
    const flow=await send(job,{type:"NB_FLOW_INFO"});
    if(new URL(current.url).origin!==new URL(tab.url).origin||flow?.stage!=="Cart")throw Error("Cart changed to another page.");
    tab.url=current.url;
  }
  return current;
}
async function presentPageSummary(job,page){
  const local={pages:[page]};
  summarize(local);
  const findings=page.findings.filter(f=>f.pattern!=="Optional charge to review")
    .map(({pattern,explanation,severity})=>({pattern,explanation,severity}));
  await activeTab(job,page.url);
  await save(job,"Page results ready. The scan continues automatically in 10 seconds.");
  let timeout;
  try{
    await Promise.race([
      send(job,{type:"NB_PAGE_SUMMARY",findings,charges:local.savings,total:local.totalPaise,
        analyzed:page.uniqueElements,complete:page.complete,reason:page.reason}),
      new Promise(resolve=>{timeout=setTimeout(resolve,12000);})
    ]);
  }finally{clearTimeout(timeout);}
  await activeTab(job,page.url);
}

async function audit(tabId,windowId){
  const job={tabId,windowId,originTabId:tabId,openedTabs:[],status:"running",pages:[],requests:0,
    originalUrl:"",cartStatus:"Pending",checkoutStatus:"Pending",message:"Preparing focused scan..."};
  let cart=null,paymentReached=false,checkoutScanned=false,checkoutLinks=[],inlineSource=null;
  const checkedRoutes=new Set();
  const notes=[];
  try{
    await save(job);
    await connectBackend(job);
    const initial=await activeTab(job);
    if(!/^https?:\/\//i.test(initial.url||""))throw Error("Open a regular HTTP or HTTPS webpage.");
    job.originalUrl=initial.url;
    const flow=await send(job,{type:"NB_FLOW_INFO"});
    if(!flow)throw Error("Refresh the webpage and reload the original NoBait extension if needed.");
    const source={id:initial.id,url:initial.url,flow};
    if(flow.stage==="Cart")cart=source;
    else{
      const page=await scanPurchase(job,initial.url,flow.stage==="Checkout"?"Checkout":"Page");
      if(page.failed)throw Error("Purchase analysis failed: "+page.reason);
      if(flow.stage==="Page")await presentPageSummary(job,page);
      if(flow.stage==="Checkout"){
        checkoutScanned=true;
        const current=await send(job,{type:"NB_FLOW_INFO"});
        paymentReached=await recheckPayment(job,initial.url);
        checkedRoutes.add(initial.url);
      }
    }
    if(flow.inlineCart||flow.cartDrawer)inlineSource=source;
    const refreshed=await send(job,{type:"NB_FLOW_INFO"})||flow;
    const cartLink=refreshed.cart?.available&&!refreshed.cart?.alreadyCart?refreshed.cart.url:"";
    const queueLinks=f=>{for(const u of f?.checkoutLinks||[])if(!checkoutLinks.includes(u)&&!checkedRoutes.has(u))checkoutLinks.push(u)};
    queueLinks(flow);queueLinks(refreshed);
    // Visit only explicit, non-submitting checkout/payment hyperlinks, in sequence.
    const followCheckout=async()=>{
      while(!paymentReached&&checkoutLinks.length&&checkedRoutes.size<MAX_CHECKOUT_STAGES){
        const url=checkoutLinks.shift();
        if(checkedRoutes.has(url))continue;
        checkedRoutes.add(url);
        try{
          const next=await openStage(job,url,"Checkout");
          const page=await scanPurchase(job,next.url,"Checkout");
          if(page.failed)throw Error(page.reason);
          checkoutScanned=true;
          const latest=await send(job,{type:"NB_FLOW_INFO"});
          paymentReached=await recheckPayment(job,next.url);
          queueLinks(latest||next.flow);
          // A checkout route may also expose a link to the cart.
          if(!cart&&latest?.cart?.available&&!latest.cart.alreadyCart&&!cartLink) {
            try{cart=await openStage(job,latest.cart.url,"Cart");queueLinks(cart.flow);}
            catch(e){notes.push("Cart: "+e.message);}
          }
        }catch(e){notes.push("Checkout: "+e.message);if(/backend|api provider|invalid backend/i.test(e.message))throw e;}
      }
    };
    await followCheckout();
    // Some websites expose checkout only from the cart. Open it to discover the
    // checkout link, but postpone analysis of cart rows until checkout has been checked.
    if(!cart&&cartLink){
      try{cart=await openStage(job,cartLink,"Cart");queueLinks(cart.flow);}
      catch(e){notes.push("Cart: "+e.message);}
    }
    if(cart&&!paymentReached){queueLinks(cart.flow);await followCheckout();}
    job.checkoutStatus=paymentReached?"Payment options checked twice.":checkoutScanned?
      "Checkout checked, but a payment step requiring manual action was not reached.":
      "No safe checkout/payment link reached. Open checkout manually and scan there if required.";
    await save(job,job.checkoutStatus);
    if(cart){
      await activate(job,cart);
      const result=await scanCart(job,cart.url);
      job.cartStatus=result.complete?(result.cartItems?"Full recognized cart checked.":"Cart is empty."):"Cart incomplete: "+result.reason;
    }else if(inlineSource){
      await activate(job,inlineSource);
      let inline=inlineSource.flow.inlineCart;
      if(!inline&&inlineSource.flow.cartDrawer){
        const opened=await send(job,{type:"NB_OPEN_DRAWER"});inline=!!opened?.inlineCart;
      }
      if(inline){
        const result=await scanCart(job,inlineSource.url,true);
        job.cartStatus=result.complete?"Loaded inline cart checked.":"Inline cart incomplete: "+result.reason;
      }else job.cartStatus="Cart drawer could not be safely opened or identified.";
    }else job.cartStatus="No safe same-site cart link or recognized drawer found.";
    summarize(job);
    const analyzed=job.pages.reduce((n,p)=>n+p.analyzedSections,0);
    const cartOK=job.pages.some(p=>p.scope==="Cart"&&p.complete);
    job.status=analyzed&&paymentReached&&cartOK&&job.pages.every(p=>p.complete)?"scanned":analyzed?"partial":"error";
    const count=job.pages.reduce((n,p)=>n+p.findings.filter(f=>f.pattern!=="Optional charge to review").length,0),rows=job.pages.reduce((n,p)=>n+p.cartItems,0),elements=job.pages.reduce((n,p)=>n+p.uniqueElements,0);
    const cartPage=job.pages.find(p=>p.scope==="Cart"&&p.items?.length);
    if(cartPage)job.reviewToken=crypto.randomUUID();
    const detail=job.pages.filter(p=>!p.complete).map(p=>p.scope+": "+p.reason).join(" | ");
    await save(job,`${count} suspected patterns · ${elements} elements analyzed · ${rows} cart rows. ${job.checkoutStatus} ${job.cartStatus}${notes.length?" "+notes.join(" | "):""}${detail?" "+detail:""}`);
    if(cartPage){
      await activeTab(job,cartPage.url);
      const shown=await send(job,{type:"NB_CART_REVIEW",token:job.reviewToken,items:cartPage.items,total:job.totalPaise,partial:!cartPage.complete});
      if(!shown?.ok)await save(job,job.message+" Review your cart manually before proceeding.");
    }
  }catch(e){
    job.status=job.pages.some(p=>p.uniqueElements>0)?"partial":"error";
    await save(job,e.message||"Scan failed.");
  }finally{busy=false;}
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if(message.type==="NB_CART_DECISION"){
    chrome.storage.session.get(KEY).then(async data=>{
      const job=data[KEY];
      if(!job?.reviewToken||job.reviewToken!==message.token||sender.tab?.id!==job.tabId||busy)return respond({ok:false});
      const items=job.pages.find(p=>p.scope==="Cart")?.items||[];
      const selected=items.filter(x=>message.ids?.includes(x.id));
      job.review={choice:message.choice==="keep"?"keep":"review",selected,paise:selected.reduce((a,x)=>a+x.paise,0)};
      delete job.reviewToken;
      await save(job);respond({ok:true});
    }).catch(()=>respond({ok:false}));
    return true;
  }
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
