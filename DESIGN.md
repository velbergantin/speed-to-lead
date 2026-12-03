# Design: Dispatch Board

The page is the board in an HVAC dispatch office. Time is the product, so the clock is the hero.

- **Ground:** asphalt charcoal `#15171a`, panels `#1d2024`, hairlines `#2c3137`. Dark by choice: a dispatch room runs on screens.
- **Type:** Barlow Condensed (600-700, uppercase, tight) for headings and clock digits; IBM Plex Mono for lead IDs, ZIPs and timers; Inter for body copy. Fallbacks: Arial Narrow, Consolas, system sans. Fonts load from Google Fonts; the page stays readable if they fail.
- **Chalk text:** `#ece9e1` primary, `#a7a49b` muted.
- **One signal colour:** safety orange `#ff6a13`, used only for urgency: emergency rows, breached timers, the escalation alert. Steel blue `#5aa9e6` marks "replied" and calm states. Amber `#f2b441` marks the warning band. Green is not used, so orange keeps its meaning.
- **Signature element:** split-flap digit tiles for the "time to first reply" clock. Digits flip when they change.
- **Rows:** each lead is a board row: ID, name, job, urgency tag, tier, clock. Emergency rows carry a 4px orange left bar.
- **Motion:** only the flap digits and the new-row slide-in move. Both stop under `prefers-reduced-motion`. The clock still updates, without the flip.
- **Layout:** asymmetric hero (copy left, live board right). The demo is a command-centre split: form left, board and detail right. On 390px the board becomes stacked cards and the detail opens beneath the chosen row.
- **Honesty strip:** three columns near the end, "Runs in this page", "Built in the n8n workflow", "Needed for production", in the same board style.
