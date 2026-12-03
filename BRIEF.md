# Speed-to-lead: Codex brief (rules engine)

Goal: write `rules.js` and `rules.test.js` in `C:\speed-to-lead`. Pure JS, no dependencies, no network, no file reads. Do NOT read `.env` or any credential file. Works in Node 18+ (`node --test`) and in the browser (UMD: `module.exports` plus `window.SpeedRules`).

Product: a demo for HVAC companies. A web-form lead arrives. The system qualifies it, sends an instant reply, and starts a response-time clock. If nobody from the company replies in time, the owner is alerted. All data is fictional.

## Config (exported as `DEFAULT_CONFIG`)
```
{ company: 'Ridgeline Heating & Air', utcOffsetHours: -5 (fixed UTC offset in hours for Columbus, Ohio, no Intl; key name must be exactly utcOffsetHours),
  serviceZips: ['43004','43017','43026','43054','43081','43085','43201','43202','43212','43215'],
  openHour: 7, closeHour: 19,        // local time, office hours
  quietStart: 21, quietEnd: 7,       // no auto SMS/email send in quiet hours except emergency
  slaMinutes: { emergency: 5, soon: 15, planned: 60 },
  escalateAfterMinutes: { emergency: 5, soon: 20, planned: 90 },
  duplicateWindowHours: 72 }
```

## Functions (all exported)
1. `normalizeEmail(s)`, `normalizePhone(s)`: lower-case and trim; digits only, strip leading country code 1 when 11 digits. Return '' for invalid.
2. `classifyLead(lead)`: input `{name,email,phone,zip,message,budget,timeline}`. Output `{tier:'hot'|'warm'|'cold', score:0-100, jobType, urgency:'emergency'|'soon'|'planned', reasons:[string]}`.
   - jobType: 'repair' | 'replacement' | 'install' | 'maintenance' | 'unknown', from keywords.
   - urgency emergency: no heat, no cooling/AC not working in a heat wave, gas smell, water leak, burning smell, "emergency", "today", "asap". soon: this week, 2-3 days. planned: quote, estimate, next month, remodel.
   - Gas smell must also set a `safety` flag: output `safety:true` and a reason telling the owner to tell the customer to leave the home and call the gas utility. Never promise a technician arrival time.
   - tier: hot = emergency or (replacement/install with budget >= 4000 and timeline <= 14 days); cold = maintenance only, no budget, or planned > 60 days; else warm.
   - Every point added to score has a matching string in `reasons`. Missing or garbage input must not throw: return tier 'cold', score 0, reasons ['Not enough information'].
3. `inServiceArea(zip, config)`: boolean, 5-digit match.
4. `localHour(date, config)`: hour 0-23 using the fixed offset.
5. `isOfficeOpen(date, config)` and `isQuietHours(date, config)`.
6. `slaStatus(lead, now, config)`: lead has `receivedAt` (ISO), optional `firstHumanReplyAt` (ISO), `urgency`. Returns `{state:'replied'|'ok'|'warn'|'breach', elapsedSec, targetSec, escalate:boolean}`. The clock starts at `receivedAt` for emergency leads. For non-emergency leads that arrive outside office hours the clock starts at the next office opening. warn = 80% of target. breach = over target. escalate = true once elapsed passes `escalateAfterMinutes` and no human reply. state 'replied' once `firstHumanReplyAt` exists (elapsed measured to it).
7. `isDuplicate(lead, existingLeads, now, config)`: same normalized email OR phone inside the window. Returns `{duplicate:boolean, matchId}`. Different people sharing nothing must not match. Empty email/phone must never match each other.
8. `autoReply(lead, cls, now, config)`: returns `{channel:'email', subject, body, sendNow:boolean, holdReason}`. Plain, honest text: thanks, what we understood, what happens next, the company name. NO invented technician arrival times, prices or guarantees. During quiet hours only emergency leads send now; the rest get `sendNow:false, holdReason:'quiet hours'` and a scheduled note. Safety flag: body must start with the gas safety line.
9. `processInbound(lead, existing, now, config)`: returns `{action:'duplicate'|'out_of_area'|'process', classification, reply, sla, notes:[string]}`. Out-of-area leads get a polite decline reply and are never marked hot. Duplicates return no new reply and point to the original.
10. `summarize(leads, now, config)`: `{total, byTier:{hot,warm,cold}, replied, breaches, escalations, medianFirstReplySec}`. Median over leads with a reply; null if none.

## Tests (`rules.test.js`, node:test, aim for 20+ cases)
Cover: each urgency; gas smell safety flag and reply order; out-of-area; duplicate by email, by phone with different formats, not-duplicate for different people, empty-field non-match; SLA ok/warn/breach/replied; non-emergency lead received at 22:00 starts the clock at 07:00 next day; quiet-hours hold vs emergency send; garbage input does not throw; median reply time; reasons match score; autoReply never contains the words "guarantee" or a clock time promise like "within 30 minutes".

## How to verify
`node --test` in `C:\speed-to-lead` passes. Report the test count and any rule you were unsure about. Do not edit any other file.

---
# Round 2: retool the n8n workflow for HVAC (from Codex review findings)

Edit ONLY `n8n/speed-to-lead-workflow.json` and the matching `n8n/src/*.js`. Keep both in sync (the JSON embeds the code). Never import into live n8n. Do not read `.env`. JSON must stay valid.

1. **Form and config for HVAC.** `Lead form`: title "Request HVAC service". Fields: Name (req), Email (req, email), Phone, ZIP (req), What is going on? (textarea, req), Budget dropdown (Not sure / Under $1,000 / $1,000-4,000 / $4,000-8,000 / $8,000+), When do you need it? dropdown (Emergency, today / This week / Within 2 weeks / Next month / Just planning). `Demo config`: business_name "Ridgeline Heating & Air", offer = HVAC repair, replacement, installation and maintenance in Columbus, Ohio; service ZIPs from `rules.js` DEFAULT_CONFIG.serviceZips; notify_email `owner@ridgeline.example`; remove ads-audit text and booking_link. Update the sticky note.
2. **Prompt** in `lead_build_request.js`: HVAC tiers the same as `rules.js` (hot = emergency, or replacement/install with budget >= 4000 and timeline <= 14 days; cold = maintenance only, no budget, or planned > 60 days; else warm). Reply rules in the system prompt: 60-110 words, no arrival time, no price, no guarantee; out-of-ZIP leads get a polite decline.
3. **Hot-lead email subject**: the `.split('\n')` inside a JSON string breaks the expression. Build the subject as a plain single-line string with no newline handling; keep the multi-line body.
4. **Safe reply step**: add a Code node "Reply safety check" after "Parse qualification". If the draft contains guarantee, a price/dollar promise or a clock-time promise ("within 30 minutes", "arrive by"), replace the body with a fixed template (thanks, we received your request, a person will follow up, company name). If the lead message mentions gas smell, prepend: "If you smell gas, leave the home immediately and call your gas utility from a safe location." If there is no usable body, set `replied: 'no'` and route around the Gmail reply (IF node) while still logging the lead.
5. **Gemini OK?**: treat Gemini as OK only if the text parses as JSON and has all required fields; otherwise use the Groq fallback.
6. **Resilience**: Google Sheets append uses RAW value input (`valueInputOption: RAW`) and `onError: continueRegularOutput` so a Sheets outage does not block the reply or alert; set `onError: continueRegularOutput` on both Gmail nodes too.
7. **Reply status**: `replied` becomes `'drafted'` when a draft exists (not `'auto'`), since Gmail may still fail. Note this in the sticky note.
8. Keep the `Leads.csv` header file in `n8n/sheets/` if you add one, with columns matching the log node (add `phone`, `zip`).

Verify: `node -e "JSON.parse(require('fs').readFileSync('n8n/speed-to-lead-workflow.json','utf8'))"`, run each edited `src/*.js` Code-node body through a quick `node --check` after wrapping if needed, and `node --test` still passes. Report what you changed, per numbered item.
