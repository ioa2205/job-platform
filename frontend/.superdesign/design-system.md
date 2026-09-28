# Design system: D09 "Morning stack"

## Product

A job-search assistant for candidates in Uzbekistan (name is a placeholder: "ish"). Overnight it reads new vacancies from Telegram channels and HH.uz, picks the few that fit the candidate's rules, and prepares the applications (tailored CV, message, answers). The candidate approves one decision at a time. Nothing is sent without approval unless the candidate's chosen assistant level allows it. Web app and Telegram Mini App; phones first.

Languages: Uzbek Latin (default), Uzbek Cyrillic, Russian, English. Labels must survive the longest language (Russian and Uzbek words are often 30–50% longer than English).

Key places: Today (the assistant's note, a card stack of prepared applications, a dark "horizon" band with the next interview and the last 7 days), Jobs (matches with reasons and gaps), Job detail, Review and send, Applications (tracker), Interviews (schedule, prep, practice), Profile (facts, CVs, saved answers), Assistant settings, Account settings.

## Principles

- Less is more. Calm, human, never an "AI dashboard". Short first-person notes from the assistant.
- Colour carries meaning: **lime = the assistant**, **apricot = time and things that need the candidate**, **forest (ink) = the candidate's actions** and the assistant's summaries on dark surfaces.
- **No border lines or dividers.** Group with space, white surfaces on the canvas, and radius.
- Card stacks for one-at-a-time tasks.
- Every control is a pill. Touch targets at least 44 px. Visible focus rings (2 px ink, lime on dark).
- Text contrast at least 4.5:1; never rely on colour alone.

## Colour

| Token        | Value                   | Use                                                 |
| ------------ | ----------------------- | --------------------------------------------------- |
| canvas       | #F1F3EE                 | page background                                     |
| surface      | #FFFFFF                 | cards, menus, tab bar                               |
| ink          | #0F2519                 | text, primary buttons, dark "night" surfaces        |
| ink-hover    | #1D3B2B                 | primary button hover                                |
| ink-2        | #43534A                 | secondary text                                      |
| ink-3        | #637168                 | muted text, inactive navigation                     |
| ink-4        | #A3AEA6                 | decorative separators (dots) only                   |
| lime         | #C5F16C                 | the assistant: checks, dots, arrows on dark buttons |
| lime-soft    | #E3F2C8                 | assistant status pill (working)                     |
| lime-deep    | #5FA11E                 | status dot (breathing)                              |
| lime-ink     | #4B6A3A                 | text on lime-soft                                   |
| apricot      | #FFB86B                 | time (interview hour, deadlines)                    |
| apricot-soft | #FFEBD4                 | needs you; paused state; avatar background          |
| apricot-ink  | #7A3E00                 | text on apricot-soft; avatar letter                 |
| on-night     | #FFFFFF, 72%, 64% white | text on ink surfaces                                |

## Type

- **Unbounded** (display): headings, big numbers, the wordmark, avatar letter. Weights 400–600, letter-spacing −0.03 to −0.04 em. Desktop sizes 54 / 40 / 32 / 26 px; phone headings about 32 px.
- **Onest** (body): everything else, 400–700. Body 15–19 px; navigation 16 px medium; labels 13–14 px; tab labels 11–12 px.
- Both fonts cover Latin and Cyrillic (including ў қ ғ ҳ).

## Shape, depth, spacing

- Radius: cards 28 px, panels 24 px, tiles 14 px, horizon band 40 px (top corners), controls full pill.
- Shadows: card `0 1px 2px rgba(15,37,25,.05), 0 28px 60px -24px rgba(15,37,25,.34)`; menu/tab bar `0 1px 2px rgba(15,37,25,.06), 0 18px 40px -12px rgba(15,37,25,.28)`.
- Page gutter: 16 px phone, 24 px small tablet, 40 px laptop, 72 px desktop. Top bar 64 px on phones, 88 px on desktop.

## Components

- **Wordmark**: the product name in lower-case Unbounded 600, tracking −0.04 em, with the dot of the first "i" drawn as a lime circle. Text only; no image logo.
- **Top bar (desktop)**: wordmark; nav links (16 px medium, ink-3; active = ink with a 5 px ink dot below); right side: assistant pill, language code button ("UZ"), avatar (44 px apricot-soft circle, apricot-ink Unbounded letter).
- **Assistant pill**: 44 px tall, lime-soft background, breathing lime-deep dot, "Assistant is working · sends only after you approve", white 30 px "Pause" pill button inside. Paused: apricot-soft background, apricot-ink static dot, "Resume".
- **Buttons**: primary ink pill with white text and a lime arrow (54 / 44 px); secondary white pill; quiet text-only; lime pill on dark surfaces.
- **Menus**: white surface, 24 px radius, menu shadow, 44 px items, groups separated by space; selected item shows a lime check circle.
- **States**: loading = soft skeleton blocks; error/offline = apricot-soft panel with a Try again button; empty = white panel.

## Motion

One calm moment per screen at most. Status dot breathes (2.6 s). Menus fade and settle in 160 ms with `cubic-bezier(.2,.8,.2,1)`. Card stack fans out on hover. Everything respects reduced motion.

## Platform requirements

- Mobile-first, responsive; also runs inside Telegram as a Mini App (respect safe areas; Telegram shows its own header above the page).
- Screens must have loading, empty, error and offline states.
- Accessible: keyboard, screen readers, scaled text up to 200%.
