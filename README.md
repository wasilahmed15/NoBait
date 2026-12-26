# NoBait

> **Autonomous Browser Agent for Real-Time Dark Pattern Neutralization & CCPA Compliance Auditing**

Built for **AI Agent Hackathon 2026** by Cosmicraft Labs.

---

## Why NoBait? (The Hook)

With India's **Consumer Protection (E-Commerce) (Amendment) Rules, 2026** mandating an annual self-audit against the **13 CCPA-specified dark patterns** and compliance certificate display starting **January 1, 2027**, both consumers and platforms urgently need an automated way to catch manipulative UI.

Existing tools are mostly passive keyword filters or server-side scrapers that immediately get blocked by Cloudflare, CAPTCHAs, and login walls. **NoBait** runs directly inside your real Chrome browser as an autonomous agent—requiring zero mock websites and zero bot workarounds.

---

## What It Does (Dual-Mode AI Agent)

1. **Consumer Shield Mode (Real-Time Defense)**
   - Inspects the live visible DOM and viewport screenshot as you browse any e-commerce, airline, or SaaS pricing page[cite: 1].
   - Highlights manipulative UI elements directly on the page with glowing red boxes[cite: 1].
   - Takes autonomous action inside the DOM:
     - **Unchecks / neutralizes** pre-selected add-ons and "basket sneaking" checkboxes[cite: 1].
     - **Translates confirm-shaming** copy (e.g., *"No thanks, I prefer to stay unsecured"*) into neutral plain English[cite: 1].
2. **Compliance Auditor Mode (Evidence & Dispute Generation)**
   - Maps every detected pattern to the exact **CCPA Dark Pattern clause**[cite: 1].
   - Generates a ready-to-send **Consumer Complaint PDF / email draft** with screenshot evidence[cite: 1].
   - Produces a structured **Self-Audit Compliance Report** for platform teams[cite: 1].

---

## How It Works (Architecture)

```text
[ Real Chrome Browser ]
        │
        ▼
[ NoBait Extension (Manifest V3) ]  ── captures visible DOM + viewport screenshot
        │
        ▼
[ FastAPI / Node.js Agent Backend ] ── runs reasoning & tool-calling loop
        │
        ▼
[ Gemini API (Free Tier) + Groq/OpenRouter Fallback ]
        │
        ▼
[ Structured JSON Response ]
  • Flagged element selectors
  • Dark pattern category & CCPA rule violated
  • Recommended autonomous DOM action (highlight / uncheck / rewrite)
        │
        ▼
[ Content Script (content.js) ] ── executes DOM fixes live on the page
