# Product: Speed-to-lead for HVAC

**Who:** owners and office managers of small HVAC companies, 3-15 trucks, who get leads from a website form, Google and ad forms.

**Problem:** a lead that waits hours goes to the next company. Owners rarely see how long their own replies take, and after-hours or busy-season leads sit unanswered.

**What it does:** a web-form lead is qualified by AI (job type, urgency, tier with reasons), logged to a Google Sheet, answered with an instant honest email, and put on a response-time clock. If nobody replies inside the target time, the owner is alerted.

**Safeguards:** replies promise no arrival time, price or guarantee. A gas-smell lead gets a safety line first and a flag for the owner. Quiet hours hold non-emergency sends. Duplicate leads are caught. Out-of-area leads get a polite decline.

**Honest scope:** the browser demo runs `rules.js` on fictional leads and a simulated clock. The n8n workflow (form, Gemini with Groq fallback, Sheets, Gmail, hot-lead alert) is the real automation. The SLA clock, escalation and duplicate guard are in the rules engine and the demo. They are not yet wired into the n8n JSON.

**Not built:** SMS (needs 10DLC and written consent), CRM connectors, a live phone line.

**Why it can sell:** a generic "reply in 60 seconds" demo is a commodity. The angle here is one trade plus a response-time board the owner can read, with escalation when it slips.
