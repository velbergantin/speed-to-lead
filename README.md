# Speed-to-lead for HVAC (Dispatch Board)

**Live demo:** https://velbergantin.github.io/speed-to-lead/ (fictional data, runs in your browser)

A web-form lead arrives at an HVAC company. It is qualified with reasons, answered with an honest first email, and put on a response-time clock. If nobody replies in time, the owner is alerted.

All names, phone numbers, emails and the company ("Ridgeline Heating & Air") are made up.

## What is real and what is not

| Part | Status |
|---|---|
| `rules.js`: qualification, service-area check, duplicate guard, reply draft, response clock, escalation | Real, runs in the demo, covered by `rules.test.js` |
| Browser demo (`index.html`) | Runs `rules.js` on fictional leads with a simulated clock. No network calls |
| `n8n/speed-to-lead-workflow.json`: HVAC form, Gemini with Groq fallback, parse, reply safety check, Google Sheets log, Gmail reply, hot-lead alert | Converted for HVAC and checked offline (valid JSON, connections, Code-node syntax). **Not imported or run in a live n8n yet.** Not connected to the browser demo |
| Clock, escalation, duplicate guard inside n8n | **Not in the JSON yet.** They exist only in `rules.js` |
| SMS | Not built. Needs carrier registration and written consent |
| Production use | Needs the client's Google, Gmail and Gemini credentials, a real service-area list, office hours and an owner contact |

## Safeguards

- Replies never promise an arrival time, a price or a guarantee.
- A gas-smell lead gets a safety line first and a flag for the owner.
- Quiet hours hold non-emergency sends.
- Duplicate leads (same email or phone within 72 hours) are caught.
- Out-of-area leads get a polite decline and are never marked hot.
- Every score point has a matching reason on screen.

## Run it

```
node --test            # rules tests
python -m http.server  # then open http://localhost:8000
```

No build step and no dependencies.

## Files

`index.html` demo page · `rules.js` rules engine · `rules.test.js` tests · `n8n/` workflow and Code-node sources · `DESIGN.md` design notes · `PRODUCT.md` product notes · `BRIEF.md` build brief

## Stack

n8n, Gemini (Groq fallback), Google Sheets, Gmail, plain JavaScript.
