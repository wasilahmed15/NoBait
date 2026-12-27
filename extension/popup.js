const API = "http://127.0.0.1:8000";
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
function rupees(paise){return "₹"+(paise/100).toLocaleString("en-IN",{maximumFractionDigits:2});}
function savingLine(c){
  return c.label+" · "+(c.conflict?"Different prices — verify manually":rupees(c.paise))+" · "+c.stages.join(", ");
}
function selectionText(job){
  const review=job.review;
  if(!review)return "";
  if(review.choice==="keep")return "You chose to keep the cart unchanged.";
  const missing=review.selected.filter(x=>!x.paise).length;
  return review.selected.length?"Items you marked: "+rupees(review.paise)+(missing?" + "+missing+" unpriced":"")+". Review and remove unwanted items yourself.":"Review your items before checkout.";
}
function render(job) {
  if (!job) return;
  currentJob = job;
  const isRunning = running(job);
  const rows = job.pages.flatMap((p,i) => p.findings.map(f => ({ f, scope: p.scope, pageIndex:i })));
  const analyzed=job.pages.some(p=>p.uniqueElements>0);
  patternCount.textContent = analyzed?rows.filter(x=>x.f.pattern!=="Optional charge to review").length:"—";
  const marked=job.review?.selected?.length>0;
  const showAmount=marked?job.review.paise:job.totalPaise;
  savingsCount.textContent = !isRunning&&showAmount?rupees(showAmount):"—";
  savingsCount.parentElement.querySelector(".stat-label").textContent=marked?"Marked items":"Potential savings";
  list.replaceChildren();
  if(!isRunning&&job.review){
    const item=document.createElement("li");item.className="finding-item low";
    item.textContent=selectionText(job)+(marked?" Optional extras are shown separately below.":"");list.append(item);
  }
  if(!isRunning)for(const c of job.savings||[]){
    const item=document.createElement("li");item.className="finding-item low";
    const title=document.createElement("strong");title.className="finding-top";title.textContent=savingLine(c);
    const desc=document.createElement("div");desc.className="finding-desc";
    desc.textContent=c.conflict?"Excluded from total. Compare the amounts in the report.":"Potential savings if unwanted and removable. "+c.example;
    item.append(title,desc);list.append(item);
  }
  for (const {f, scope} of rows) {
    if(f.pattern==="Optional charge to review")continue;
    const li = document.createElement("li");
    li.className = "finding-item " + f.severity;
    const top = document.createElement("div");
    top.className = "finding-top";
    const title = document.createElement("span");
    title.textContent = scope + " · " + f.pattern;
    top.append(title);
    if(f.estimated_savings>0){
      const value=document.createElement("span");value.className="finding-savings";
      value.textContent=rupees(Math.round(f.estimated_savings*100))+" to review";top.append(value);
    }
    const desc = document.createElement("div");
    desc.className = "finding-desc";
    desc.textContent = f.explanation+(f.estimated_savings>0?"":" No verified removable amount.");
    li.append(top, desc);
    list.append(li);
  }
  section.classList.toggle("hidden", !list.childElementCount);
  scanBtn.disabled = isRunning;
  exportBtn.disabled = isRunning || !job.pages.length;
  fixBtn.disabled = isRunning || job.pages.length !== 1 || job.pages[0].scope !== "Page" ||
    !job.pages[0].findings.some(f => f.action === "uncheck_checkbox" || f.action === "neutralize_text");
  const state = isRunning ? "Scanning" :
    job.status === "scanned" ? "Scanned" : job.status === "error" ? "Error" : "Partial";
  let message = job.status === "running" && !isRunning
    ? "Scan interrupted. Start a new scan; captured evidence remains available."
    : job.message;
  if(!isRunning&&analyzed&&!showAmount)message+=" No clearly priced removable charge verified.";
  if(!isRunning&&job.savings?.length)message+=" Estimate counts each category once. Review before removing extras.";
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
  status("Scanning", "scanning", "Starting purchase, checkout and cart scan...");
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
    if(!confirm("Apply "+findings.length+" eligible changes? Review the listed findings and potential charges first. No orders or cart removals will be performed."))return;
    const result = await chrome.tabs.sendMessage(tab.id, { type: "APPLY_FIXES", findings });
    if (!result?.ok) throw new Error("Could not apply fixes to the scanned document.");
    status("Fixed", "done", (result.applied||0)+" confirmed controls changed. Review the website totals.");
  } catch (err) {
    status("Error", "error", err.message);
  }
});

const categories=["False Urgency","Basket Sneaking","Confirm Shaming","Forced Action","Subscription Trap","Interface Interference","Bait and Switch","Drip Pricing","Disguised Advertisement","Nagging","Trick Question","SaaS Billing","Rogue Malwares"];
function addText(doc, parent, tag, value) {
  const el = doc.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
async function report(job) {
  const doc = document.implementation.createHTMLDocument("NoBait Combined Audit Report");
  const meta = doc.createElement("meta");
  meta.setAttribute("charset", "UTF-8");
  doc.head.prepend(meta);
  const style = doc.createElement("style");
  style.textContent = "body{font:16px Arial,sans-serif;color:#142637;background:#fff;max-width:1080px;padding:24px;margin:auto} h1,h2,h3{color:#142637} section{border-top:2px solid #14a689;padding:18px 0;margin:20px 0} figure{margin:16px 0;break-inside:avoid} img{max-width:100%;height:auto;border:1px solid #ccd6d6} p{overflow-wrap:anywhere;line-height:1.5} small{color:#475569} @media print{body{padding:0}section{break-before:page}}";
  doc.head.append(style);
  addText(doc, doc.body, "h1", "NoBait Combined Audit Report");
  addText(doc, doc.body, "p", job.message);
  addText(doc, doc.body, "p", "Scope: focused purchase controls, accessible checkout/payment pages and recognized loaded cart items. No order or payment submission was performed. Findings are suspected patterns, not proof of unlawful behavior. Estimated amounts are not confirmed savings.");
  if(job.review){
    addText(doc,doc.body,"h2","Your cart review");
    addText(doc,doc.body,"p",selectionText(job));
    for(const x of job.review.selected)addText(doc,doc.body,"p",x.name+" · "+(x.paise?rupees(x.paise):"Verify price"));
    addText(doc,doc.body,"small","Marked items and optional charges may overlap. Their estimates are separate.");
  }
  addText(doc,doc.body,"h2",job.totalPaise?"Potential savings on extras: "+rupees(job.totalPaise):"Optional extras: no clear estimate");
  addText(doc,doc.body,"p","Only clearly priced, recognized optional INR charges are counted. Each category is counted once across stages. Conflicting amounts, unclear quantities and recurring prices are excluded. Verify you do not want the extra and can remove it before relying on the estimate.");
  for(const c of job.savings||[])addText(doc,doc.body,"p",savingLine(c));
  for(const page of job.pages){
    const sec = doc.createElement("section");
    doc.body.append(sec);
    addText(doc, sec, "h2", page.scope + " audit");
    const locationURL=new URL(page.url);
    const safeURL=locationURL.origin+locationURL.pathname;
    addText(doc, sec, "p", safeURL);
    addText(doc, sec, "p", `${page.visited} areas visited; ${page.analyzedSections} batches analyzed; ${page.uniqueElements}/${page.collectedElements??page.uniqueElements} unique evidence elements.${page.scope==="Cart"?" "+(page.cartItems||0)+" cart item rows recognized.":""} ${page.reason}`);
    for(const c of page.charges||[])addText(doc,sec,"p",c.label+" · "+rupees(c.paise)+" · "+c.example);
    for(const f of page.findings){
      if(f.pattern==="Optional charge to review")continue;
      addText(doc,sec,"h3",f.pattern+" ("+f.severity+")");
      const clause=categories.findIndex(x=>x.toLowerCase()===f.pattern.trim().toLowerCase())+1;
      if(clause)addText(doc,sec,"small","CCPA 2023 · Annexure 1("+clause+")");
      addText(doc,sec,"p",f.explanation);
    }
    if (!page.findings.length) addText(doc, sec, "p", "No findings recorded in the analyzed evidence; this does not establish a clean page.");
    if(page.findings.some(f=>f.evidence)){
      addText(doc,sec,"h3","DOM evidence");
      for(const f of page.findings)if(f.evidence)addText(doc,sec,"p",f.pattern+": "+f.evidence);
    }
    addText(doc, sec, "h3", "Viewport screenshot evidence (if available)");
    page.sections.forEach((s,i) => {
      if (!s.screenshot) return;
      const fig = doc.createElement("figure");
      const caption = doc.createElement("figcaption");
      caption.textContent = `Captured viewport · scroll position ${s.y}px${s.analyzed ? "" : " · analysis incomplete"}; off-screen items are documented in DOM evidence.`;
      const img = doc.createElement("img");
      img.src = s.screenshot;
      fig.append(caption, img);
      sec.append(fig);
    });
    if (page.omittedEvidence) addText(doc, sec, "small", `${page.omittedEvidence} screenshots not retained due to the local report size limit.`);
  }
  const blob = new Blob(["<!DOCTYPE html>" + doc.documentElement.outerHTML], { type: "text/html;charset=UTF-8" });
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
