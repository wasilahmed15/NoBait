import html
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from agent import analyze_page
from rules import CCPA_DARK_PATTERNS

app = FastAPI(title="NoBait AI Agent Backend", version="1.0.0")

# Allow requests from the Chrome Extension
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

RULE_MAP = {r["name"].lower(): r["clause"] for r in CCPA_DARK_PATTERNS}


class ScanRequest(BaseModel):
    url: str = ""
    screenshot_base64: Optional[str] = ""
    elements: List[Dict[str, Any]] = Field(default_factory=list)


class Finding(BaseModel):
    element_id: str
    pattern: str
    severity: str = "medium"
    explanation: str = ""
    action: str = "highlight"
    replacement_text: Optional[str] = None
    estimated_savings: float = 0


class ReportRequest(BaseModel):
    url: str = ""
    screenshot_base64: Optional[str] = ""
    findings: List[Finding] = Field(default_factory=list)


@app.get("/")
async def health_check():
    return {
        "status": "ok",
        "service": "NoBait AI Agent Backend",
        "rules_loaded": len(CCPA_DARK_PATTERNS),
    }


@app.post("/scan")
async def scan_page(req: ScanRequest):
    try:
        result = await analyze_page(
            url=req.url,
            screenshot_base64=req.screenshot_base64 or "",
            elements=req.elements,
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/report", response_class=HTMLResponse)
async def generate_report(req: ReportRequest):
    timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    total_savings = sum(float(f.estimated_savings or 0) for f in req.findings)
    safe_url = html.escape(req.url or "Unknown URL")

    rows_html = ""
    for i, f in enumerate(req.findings, start=1):
        clause = RULE_MAP.get(f.pattern.lower(), "CCPA Dark Pattern Guidelines 2023")
        sev_color = "#dc2626" if f.severity == "high" else "#d97706" if f.severity == "medium" else "#2563eb"
        savings_str = f"₹{int(f.estimated_savings)}" if f.estimated_savings > 0 else "—"
        rows_html += f"""
        <div class="finding">
          <div class="finding-header">
            <h3>{i}. {html.escape(f.pattern)}</h3>
            <span class="badge" style="background:{sev_color}22;color:{sev_color};border:1px solid {sev_color}55;">
              {html.escape(f.severity.upper())}
            </span>
          </div>
          <p class="clause"><strong>Clause:</strong> {html.escape(clause)}</p>
          <p>{html.escape(f.explanation)}</p>
          <p class="meta">
            <strong>Element ID:</strong> <code>{html.escape(f.element_id)}</code> &nbsp;|&nbsp;
            <strong>Autonomous Action:</strong> <code>{html.escape(f.action)}</code> &nbsp;|&nbsp;
            <strong>Estimated Savings:</strong> {savings_str}
          </p>
        </div>
        """

    screenshot_block = ""
    if req.screenshot_base64:
        safe_img = html.escape(req.screenshot_base64)
        screenshot_block = f"""
        <section class="section">
          <h2>Captured Evidence Screenshot</h2>
          <img src="{safe_img}" alt="Captured page screenshot" class="evidence-img" />
        </section>
        """

    report_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>NoBait — CCPA Compliance Audit Report</title>
  <style>
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 820px;
      margin: 0 auto;
      padding: 32px;
      color: #111827;
      background: #ffffff;
    }}
    header {{
      border-bottom: 2px solid #111827;
      padding-bottom: 16px;
      margin-bottom: 24px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }}
    h1 {{ margin: 0 0 6px 0; font-size: 24px; }}
    .subtitle {{ color: #4b5563; font-size: 13px; margin: 0; }}
    .print-btn {{
      background: #111827;
      color: #fff;
      border: none;
      padding: 8px 14px;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 600;
    }}
    .summary {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      margin-bottom: 24px;
    }}
    .card {{
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 12px;
    }}
    .card .label {{ font-size: 11px; color: #6b7280; text-transform: uppercase; }}
    .card .value {{ font-size: 22px; font-weight: 700; margin-top: 4px; }}
    .section {{ margin-top: 24px; }}
    .finding {{
      border: 1px solid #e5e7eb;
      border-left: 4px solid #ef4444;
      border-radius: 6px;
      padding: 12px 14px;
      margin-bottom: 12px;
      background: #fafafa;
    }}
    .finding-header {{ display: flex; justify-content: space-between; align-items: center; }}
    .finding-header h3 {{ margin: 0; font-size: 15px; }}
    .badge {{ font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }}
    .clause {{ font-size: 12px; color: #374151; margin: 6px 0; }}
    .meta {{ font-size: 12px; color: #4b5563; margin-bottom: 0; }}
    .evidence-img {{ max-width: 100%; border: 1px solid #d1d5db; border-radius: 6px; margin-top: 8px; }}
    footer {{
      margin-top: 32px;
      padding-top: 12px;
      border-top: 1px solid #e5e7eb;
      font-size: 12px;
      color: #6b7280;
    }}
    @media print {{
      .print-btn {{ display: none; }}
    }}
  </style>
</head>
<body>
  <header>
    <div>
      <h1>NoBait — CCPA Dark Pattern Audit Report</h1>
      <p class="subtitle">Generated: {timestamp} &nbsp;|&nbsp; Audited URL: {safe_url}</p>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
  </header>

  <section class="summary">
    <div class="card">
      <div class="label">Patterns Detected</div>
      <div class="value">{len(req.findings)}</div>
    </div>
    <div class="card">
      <div class="label">Potential ₹ Saved</div>
      <div class="value">₹{int(total_savings)}</div>
    </div>
    <div class="card">
      <div class="label">Compliance Status</div>
      <div class="value" style="color:{'#dc2626' if req.findings else '#059669'};">
        {'Action Required' if req.findings else 'Pass'}
      </div>
    </div>
  </section>

  <section class="section">
    <h2>Detected Violations</h2>
    {rows_html if rows_html else '<p>No dark patterns were flagged on this viewport.</p>'}
  </section>

  {screenshot_block}

  <footer>
    Prepared automatically by NoBait AI Agent against India's 13 CCPA-specified Dark Patterns
    (Consumer Protection (E-Commerce) (Amendment) Rules, 2026).
  </footer>
</body>
</html>"""
    return HTMLResponse(content=report_html)