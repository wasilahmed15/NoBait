CCPA_DARK_PATTERNS = [
    {"name": "False Urgency", "clause": "Annexure 1(1)"},
    {"name": "Basket Sneaking", "clause": "Annexure 1(2)"},
    {"name": "Confirm Shaming", "clause": "Annexure 1(3)"},
    {"name": "Forced Action", "clause": "Annexure 1(4)"},
    {"name": "Subscription Trap", "clause": "Annexure 1(5)"},
    {"name": "Interface Interference", "clause": "Annexure 1(6)"},
    {"name": "Bait and Switch", "clause": "Annexure 1(7)"},
    {"name": "Drip Pricing", "clause": "Annexure 1(8)"},
    {"name": "Disguised Advertisement", "clause": "Annexure 1(9)"},
    {"name": "Nagging", "clause": "Annexure 1(10)"},
    {"name": "Trick Question", "clause": "Annexure 1(11)"},
    {"name": "SaaS Billing", "clause": "Annexure 1(12)"},
    {"name": "Rogue Malwares", "clause": "Annexure 1(13)"}
]

RULES_PROMPT_BLOCK = """
Analyze webpage content for the following dark patterns:

""" + "\n".join(
    f"{r['name']} - {r['clause']}"
    for r in CCPA_DARK_PATTERNS
) + """

Identify dark patterns using actual webpage evidence.
Do not invent findings or monetary savings.
Recommend safe corrective actions.
"""