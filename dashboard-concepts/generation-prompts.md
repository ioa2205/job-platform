# Dashboard generation records

Engine: built-in `image_gen` tool (native mode).
Product scope: `PLAN.md` only.
Superdesign canvas: not used, as requested by the user on 2026-09-27.

Generation date: 2026-09-27. All three original PNG outputs were retained in `dashboard-concepts/` and visually inspected for layout, readable content, candidate controls, and honest application states. Saved copies were checked against their original SHA-256 hashes. None is user-approved yet.

All images are candidate dashboard visual concepts, not implemented screens. The provisional wordmark `ish.`, candidate identity, companies, vacancies, salaries, and outcomes are illustrative.

## D01-v1 — Editorial shortlist

Destination: `dashboard-concepts/D01-v1-editorial-shortlist.png`

```text
Use case: ui-mockup.
Asset type: a high-fidelity desktop candidate dashboard concept for a Uzbekistan job-search assistant; a crisp, flat screenshot of one complete web application screen.
Primary request: design an original, restrained editorial job-search dashboard that feels deliberately designed by a senior product designer. This is a real working application, not a landing page. Render a landscape 16:10 composition, around 1600 x 1000, perfectly front-facing, UI filling the frame, no device or browser mockup.

ART DIRECTION — EDITORIAL SHORTLIST:
Warm ivory #F5F2EA background, dark ink #20251F typography, one vermilion #D94B35 action color, pale sage accents used only for strong matches. Quiet ivory sidebar 205px wide divided from the content by a thin ink-tinted vertical rule. Main area has generous margins, an asymmetrical content grid, sharp ruled rows, square-edged sections and only subtly rounded buttons. Use a beautiful contemporary editorial serif like Instrument Serif for the single large page headline, with clean restrained grotesk like Neue Haas for all interface labels. Let typography and alignment establish personality. No hero illustration. No gradients. No large decorative background.

STRUCTURE AND COPY:
Sidebar starts with the tiny provisional wordmark "ish." and below it "YOUR WORKSPACE". Navigation, simple thin-line icons and exact labels: "Overview" selected with a short vermilion left rule; "Find jobs", "Applications", "Saved jobs", "My profile", "Assistant rules". At the bottom, quiet "Help & support" and candidate avatar initials AZ with "Aziza Karimova" / "Product designer".
Small top utility row in content: "SUNDAY, 27 SEPTEMBER" left, "EN" and a small notification icon right.
Large headline "6 roles worth a look." and understated description "Picked for your skills, salary and work preferences." Beside it, a compact outlined "Add a vacancy" button.
Beneath the headline a single thin ruled progress strip, not statistic cards: "THIS WEEK" followed by "8 submitted", "3 to review", "2 interviews". Prioritize interviews with a small vermilion underline.
Content below: approximately 65% width for the daily shortlist, 35% width for the right agenda column.
Left section title "Today's shortlist" with text-link "See all 6". Three generous horizontal job rows separated by hairlines, each using a small restrained company monogram tile, role, fictional company, practical salary, location and source. No percentages or star ratings.
Featured first row: "Product Designer" / "Meridian Labs" / "14–18M UZS / month · net" / "Tashkent · Hybrid" / "Telegram · 18 min ago". Sage label "Strong match". Plain match explanation "Figma, research, and your salary range." An honest muted line "Check: Russian proficiency". Visible compact actions "Review application" in vermilion, "Save", and a tiny skip icon.
Second row: "UX/UI Designer" / "Atlas Commerce" / "12–16M UZS / month · net" / "Tashkent · Remote" / "HH.uz · 42 min ago". Label "Strong match". Explanation "Your commerce portfolio fits this team." Actions "View job", bookmark.
Third row: "Product Designer" / "Forma Studio" / "Salary not listed" / "Tashkent · On-site" / "Telegram · 1 hour ago". Label "Worth a look". Explanation "Your design systems experience fits." Small muted uncertainty "Salary needs checking." Actions "View job", bookmark.
Right column starts with a carefully composed agenda section, not a stack of generic cards: small "UP NEXT", large "28" with "SEP" adjacent, "Tomorrow · 14:00", "Interview with Atlas Commerce", "Product Designer · Video call". Dark ink button "Prepare for interview".
Next section separated by a rule: "Needs your review" with "3 application drafts" and simple text link "Review drafts →". Include one example "Meridian Labs · CV + email".
At the lower right, a small lightly sage-tinted assistant-control panel: "Assistant is finding matches"; exact control mode "Send on approval"; explanation "You approve each application." Quiet but visible "Pause assistant" button and "Edit rules" text link.

CONSTRAINTS:
All companies and job details are illustrative; product wordmark is provisional. Candidate only; no employer tools. Telegram recruiter messages require candidate handover, never show automatic Telegram sending. Submitted counts are confirmed applications. Do not confuse a prepared CV with a submitted application. Visual hierarchy centers useful jobs, review tasks and interviews. Keep text crisp, legible, realistically sized, with ample whitespace and enough contrast. Render supplied important labels correctly. Tiny supporting text can be simplified if necessary. No random dashboard graphs, generic 4-KPI card grid, chatbot bubble, AI sparkle icons, giant greeting banner, stock portraits, glassmorphism, pill soup, purple/blue gradients, fake analytics, ornamental blobs, floating UI, mockup shadows or watermarks.
```

## D02-v1 — Search workspace

Destination: `dashboard-concepts/D02-v1-search-workspace.png`

```text
Use case: ui-mockup.
Asset type: a high-fidelity desktop candidate dashboard concept for a Uzbekistan job-search assistant; a crisp flat screenshot of one complete web application screen.
Primary request: create a distinctive functional job-search workspace with the precision of a well-crafted professional publishing tool. One complete dashboard, landscape 16:10 around 1600 x 1000, front-facing edge-to-edge interface, no browser or hardware frame. This is an alternative visual direction, not a marketing page.

ART DIRECTION — SEARCH WORKSPACE:
Charcoal #202322 navigation sidebar around 210px wide, clean chalk-white #FAFBF8 working surface, near-black text, true saturated cobalt #2758D8 for actions and active indicators, occasional muted mint for positive match states. A tightly controlled geometric neo-grotesk such as Satoshi for headers and labels, small monospaced numerals for dates and progress. A grid with precise vertical alignment, broad horizontal job rows, 1px borders and almost no shadows. Low corner radii 4–6px. Distinctive details come from index numbers, thin cobalt rules, typography scale, a professional light/dark balance, and structured data. Maintain generous breathing room. No gradient, glow, decorative illustration or giant colored banner.

SCREEN CONTENT:
Charcoal sidebar: modest provisional white wordmark "ish." at top with tiny "CANDIDATE WORKSPACE". Vertical navigation with small coherent line icons: "Overview" selected with a cobalt indicator; "Find jobs", "Applications", "Saved jobs", "My profile", "Assistant rules". Bottom area candidate "Aziza Karimova" / "Product designer", avatar AZ, "Help & support".
Top bar in white main surface: breadcrumb "Workspace / Overview"; right side compact outlined "Add vacancy", "EN", notification icon.
Header at content left: small "27 SEP 2026", large bold black "Your search today" and secondary "6 new matches. 3 drafts need your approval." To the right of the header a narrow cobalt-accented control status with a small dot: "Send on approval" and clear "Pause assistant" action. Never imply the assistant sends without approval.
Immediately below, one horizontal pipeline line with typographic figures and small connecting rules, no four-card grid: "6 NEW MATCHES", "3 TO REVIEW", "8 SUBMITTED THIS WEEK", "2 INTERVIEWS". Final interview count emphasized cobalt.
Main body split roughly 68% left / 32% right.
Left: tab labels "Recommended 6", "Saved", "Skipped"; selected tab has a cobalt underline. Compact filter controls "Tashkent", "Hybrid + Remote", "12M UZS+ / month" and understated "Edit preferences".
A clean job shortlist with column headings "ROLE / COMPANY", "SALARY", "FIT", "SOURCE". Display three spacious row entries with a subtle leading two-digit index, optional tiny company monogram:
01 "Product Designer" / "Meridian Labs"; "14–18M UZS" and "/ month · net"; "Strong match"; "Telegram" with "18 min ago". Under role: "Tashkent · Hybrid". Secondary line across row: "Figma + research experience fit. Check Russian proficiency." A compact cobalt "Review" action and outlined bookmark icon align right.
02 "UX/UI Designer" / "Atlas Commerce"; "12–16M UZS" and "/ month · net"; "Strong match"; "HH.uz" with "42 min ago"; "Tashkent · Remote". Small "View" action.
03 "Product Designer" / "Forma Studio"; "Not listed"; "Worth a look"; "Telegram" with "1 hour ago"; "Tashkent · On-site". Small "View" action.
Bottom of shortlist has unobtrusive "Show all 6 matches →".
Lower left section title "Recent activity" in a restrained small font, with two ruled entries: "09:42 · CV prepared for Meridian Labs · Awaiting your review" and "Yesterday · Application sent to Atlas Commerce · Email confirmed". Status meanings stay honest.
Right panel separated by a continuous vertical hairline. Header "Action queue" and compact outlined count 3.
First prioritized item with small amber dot "Needs approval"; "Meridian Labs"; "CV and email are ready."; cobalt "Review application" button.
Second section "Tomorrow, 14:00"; "Interview · Atlas Commerce"; tiny "Product Designer · Video call"; outlined "Open interview brief".
Third smaller section "Channel controls"; row "Email" / "Send on approval"; row "Telegram" / "You send the message"; row "HH.uz" / "Prepare only". Small link "Manage channels →".
Bottom sidebar panel or right footer small "Matches updated 2 min ago" with a calm status dot.

CONSTRAINTS:
Candidate-facing only. Provisional wordmark and fictional sample companies. Every salary has currency and period, with net salary basis for known amounts. Missing salary remains missing. No confidence percentages, fabricated job outcomes or automatic recruiter messages on Telegram. Show useful actual workflow; readable substantial UI, no excessive metrics or fake graphs. All relevant text sharp and deliberate. Avoid generic SaaS template, symmetric 4-card KPI dashboard, decorative chat widget, neon gradients, purple, oversized rounded cards, random charts, sparkle icon, AI hero, stock photo, device frames, perspective, wallpaper, glossy shadows, watermark.
```

## D03-v1 — Daily planner

Destination: `dashboard-concepts/D03-v1-daily-planner.png`

```text
Use case: ui-mockup.
Asset type: high-fidelity desktop user dashboard image for a personal Uzbekistan candidate job-search assistant.
Primary request: create one complete, original dashboard that treats a job search as a calm practical daily planner. It should look authored by a thoughtful product designer with a distinct visual identity. Flat front-facing 16:10 landscape interface around 1600 x 1000, edge-to-edge application screenshot, no device or browser frame.

ART DIRECTION — DAILY PLANNER:
Warm pale paper #F4F0E6, aubergine-brown #3F2937 text and actions, muted ochre #D6AC54 highlights, white #FFFEFA working panels. Use a warm humanist sans like Lato or a well-designed editorial grotesk for all UI; a moderately condensed elegant sans for large headings, no serif. Strong typographic rhythm and disciplined column alignment. Top navigation instead of a sidebar. Compact square-corner tabs and buttons with 6px rounding at most. Thin chocolate-tinted borders. A distinctive vertical date/agenda spine in the left third, a broad opportunity stream in the right two-thirds. Mostly flat, no heavy shadow. Tiny ochre square status marks are the only ornament. No literal paper texture, illustrations or colorful banners.

NAVIGATION AND HEADER:
Top horizontal navigation across entire screen: provisional wordmark "ish." on the far left; "Overview" selected with an aubergine underline; "Find jobs", "Applications", "Saved", "Profile". Far right "EN", bell icon, circular avatar AZ.
Under nav, content begins with small uppercase "SUNDAY / 27 SEPTEMBER 2026"; a large assertive heading "Make your next move count." Immediately below compact useful line "6 matches picked for you · 3 drafts to review". Right-aligned outlined "Add a vacancy" action. No marketing hero or decorative artwork.

LAYOUT — TASKS LEFT, JOBS RIGHT:
Left column about 340px and right column about 720px, with wide 48px gutter. Everything is evenly aligned and readable.
Left column begins "Your next steps", small numbered timeline with squared ochre number markers and thin vertical connector.
Step 01: "Review 3 applications"; subcopy "Your CV and messages are ready."; dark aubergine button "Review drafts".
Step 02: "Prepare for tomorrow"; "Interview · Atlas Commerce"; "28 Sep · 14:00 · Video call"; small outline action "Open interview brief".
Step 03: "Check one follow-up"; "Forma Studio · 7 days without a reply"; text action "Review follow-up".
Below timeline a compact weekly outcome section separated by a line, with "THIS WEEK" and large but balanced inline numbers "8 submitted" and "2 interviews"; labels are clear, no charts.
A small assistant control section at bottom left with subtle pale ochre surface: "You're in control"; exact mode "Send on approval"; "Each application waits for you."; two small visible actions "Pause assistant" and "Edit rules". Tiny line "Telegram messages are sent by you." No enabled Autopilot shown.

Right column title "A shortlist, not a scroll" with small text "6 matches" and link "See all".
A narrow practical filter line "Tashkent", "Hybrid + Remote", "From 12M UZS / month".
Featured job is a large flat white bordered editorial rectangle, not a generic card. Top row small muted company monogram and "Meridian Labs", far right quiet ochre tag "Strong match". Dominant title "Product Designer"; next line "14–18M UZS / month · net". Detail line "Tashkent · Hybrid · Telegram · 18 min ago". Dividing rule.
Two compact lower columns inside job: label "WHY IT FITS" / "Figma, research and your salary range." and label "CHECK FIRST" / "Russian proficiency". Primary aubergine button "Review application", text "Save", and small "Skip".
Below featured job two lean horizontal vacancy rows separated by hairlines:
"UX/UI Designer" / "Atlas Commerce"; "12–16M UZS / month · net"; "Tashkent · Remote"; "HH.uz · 42 min ago"; understated label "Strong match"; bookmark and "View".
"Product Designer" / "Forma Studio"; "Salary not listed"; "Tashkent · On-site"; "Telegram · 1 hour ago"; label "Worth a look"; bookmark and "View".
At lower right, a calm small activity note below a rule "Last action: CV prepared for Meridian Labs · Awaiting review". Do not mark this as sent.

CONSTRAINTS:
This is a candidate workspace, focused on decisions and interviews. Sample name Aziza Karimova, sample companies and jobs are fictional and provisional. No employer administration. Unknown salary and proficiency remain clearly unknown. Telegram message handover requires the candidate. Submitted applications use confirmed evidence. Practical salary currency and period always shown. Use readable copy and adequate contrast; ochre never used for low-contrast tiny text. Original task-led composition and thoughtful typography. No AI sparkle, robot, chatbot bubbles, stock imagery, generic SaaS KPI cards, fake analytics, huge welcome panel, cluttered pills, gradients, glassmorphism, purple glow, device frames, perspective, floating elements, watermarks.
```
