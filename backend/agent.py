import base64
import json
import os
import re
from typing import Any, Dict, List

import httpx
from dotenv import load_dotenv

from rules import RULES_PROMPT_BLOCK

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()

SYSTEM_PROMPT = f"""You are NoBait, an autonomous browser defense agent auditing a live webpage for India's 13 CCPA dark patterns.

Evaluate both the DOM element list and the viewport screenshot (if provided) against these 13 patterns:
{RULES_PROMPT_BLOCK}

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{{
  "findings": [
    {{
      "element_id": "nb_1",
      "pattern": "Basket Sneaking",
      "severity": "high",
      "explanation": "Short, concrete reason why this element violates the rule.",
      "action": "uncheck_checkbox",
      "replacement_text": null,
      "estimated_savings": 299
    }}
  ]
}}

Rules:
- Only use element_id values that actually appear in the provided elements list.
- Allowed values for "severity": "high", "medium", "low".
- Allowed values for "action":
  - "uncheck_checkbox" (for pre-checked paid add-ons/insurance/opt-ins; set replacement_text to null)
  - "neutralize_text" (for confirm-shaming or trick wording; provide clean neutral replacement_text)
  - "highlight" (for drip pricing, false urgency, interface interference, etc.; set replacement_text to null)
- "estimated_savings" must be a number in INR (0 if no direct monetary add-on is visible).
- If no dark patterns are present, return {{"findings": []}}.
"""


def _extract_json(raw_text: str) -> Dict[str, Any]:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        data = json.loads(cleaned)
        if isinstance(data, dict) and "findings" in data:
            return data
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            try:
                data = json.loads(match.group(0))
                if isinstance(data, dict) and "findings" in data:
                    return data
            except json.JSONDecodeError:
                pass
    return {"findings": []}


def _parse_data_url(data_url: str):
    if not data_url:
        return None, None
    match = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", data_url, re.DOTALL)
    if match:
        return match.group(1), match.group(2)
    return "image/png", data_url


async def _call_gemini(url: str, screenshot_base64: str, elements: List[Dict[str, Any]]) -> Dict[str, Any]:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=GEMINI_API_KEY)
    user_text = (
        f"Page URL: {url}\n\n"
        f"Interactive DOM Elements:\n{json.dumps(elements, ensure_ascii=False, indent=2)}"
    )

    contents: List[Any] = [user_text]
    mime_type, b64_data = _parse_data_url(screenshot_base64)
    if b64_data:
        contents.append(
            types.Part.from_bytes(
                data=base64.b64decode(b64_data),
                mime_type=mime_type or "image/png",
            )
        )

    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            response_mime_type="application/json",
            temperature=0.1,
        ),
    )
    return _extract_json(response.text or "")


async def _call_groq(url: str, elements: List[Dict[str, Any]]) -> Dict[str, Any]:
    prompt = (
        f"Page URL: {url}\n\n"
        f"Interactive DOM Elements:\n{json.dumps(elements, ensure_ascii=False)}"
    )
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {GROQ_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": "llama-3.3-70b-versatile",
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                "temperature": 0.1,
            },
        )
        res.raise_for_status()
        text = res.json()["choices"][0]["message"]["content"]
        return _extract_json(text)


async def _call_openrouter(url: str, elements: List[Dict[str, Any]]) -> Dict[str, Any]:
    prompt = (
        f"Page URL: {url}\n\n"
        f"Interactive DOM Elements:\n{json.dumps(elements, ensure_ascii=False)}"
    )
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {OPENROUTER_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": "meta-llama/llama-3.3-70b-instruct:free",
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                "temperature": 0.1,
            },
        )
        res.raise_for_status()
        text = res.json()["choices"][0]["message"]["content"]
        return _extract_json(text)


async def analyze_page(url: str, screenshot_base64: str, elements: List[Dict[str, Any]]) -> Dict[str, Any]:
    errors = []

    if GEMINI_API_KEY:
        try:
            return await _call_gemini(url, screenshot_base64, elements)
        except Exception as e:
            errors.append(f"Gemini error: {e}")

    if GROQ_API_KEY:
        try:
            return await _call_groq(url, elements)
        except Exception as e:
            errors.append(f"Groq error: {e}")

    if OPENROUTER_API_KEY:
        try:
            return await _call_openrouter(url, elements)
        except Exception as e:
            errors.append(f"OpenRouter error: {e}")

    raise RuntimeError(
        "No LLM API key succeeded. Set GEMINI_API_KEY (or GROQ_API_KEY / OPENROUTER_API_KEY). "
        + " | ".join(errors)
    )