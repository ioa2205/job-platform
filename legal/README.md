# Legal texts — drafts

**Status: DRAFT, written 19 November 2026. Everything here may change before launch.** These texts were written by the team as a starting point, not by a lawyer. They are not legal advice. A lawyer who knows Uzbekistan's personal-data law must review them before they are published or before real companies use the hiring side (PROGRESS.md → Needs the owner, items 4 and 13).

| File | What it is | Where it will appear |
| --- | --- | --- |
| [privacy-policy.md](privacy-policy.md) | How we collect, use, share, store and delete personal data, for candidates, employers and visitors | `/privacy` (today a "being prepared" page) |
| [terms-of-use.md](terms-of-use.md) | Rules for everyone who uses the service, mainly candidates | `/terms` |
| [employer-terms.md](employer-terms.md) | Extra terms for companies that hire through the service, including CVs they add and the AI assistant | Accepted when a company is created; linked from `/employers` |
| [in-product-notices.md](in-product-notices.md) | The short sentences shown inside the product (consent at sign-up, Review and send, adding a CV), in English, Uzbek and Russian | The screens named in each entry |

## Still to fill in

Placeholders are written as `[[…]]`. They are:

- **The operator.** Legal name, STIR, address, and contact email or Telegram. This is the company or individual entrepreneur that runs the service.
- **The service name.** "ish" is a placeholder (PROGRESS.md → Needs the owner, item 5).
- **Where data is stored.** PLAN.md decision 6 chose a data centre in Uzbekistan, but production currently runs on Railway. The privacy policy must state where data really is on the day it is published.
- **Registration.** The number from the State Register of personal data databases, if the review says registration is needed.
- **Dates.** The effective date of each document.

## Questions for the lawyer

1. Do we need to register the database, and do cross-border transfers to AI providers (Google Gemini today) need separate consent or a notice?
2. Is a click-through consent at sign-up enough, or must consent be separate for AI processing and for sending applications on the candidate's behalf?
3. CVs that employers add: the employer collects them and we process them for the employer. Is the employer's confirmation in our terms enough, or does the employer need a written processing agreement with us?
4. Is 180 days after a vacancy closes a good retention period for applications?
5. Which court and which law: does the dispute clause fit Uzbek consumer law?

## Keeping texts and product in step

When a feature changes what we do with data, update the matching text here in the same pull request, and note it under "Changes" at the end of the document. The rules in `HIRING_PLAN.md` section 8 and `SECURITY.md` describe what the code does; these texts must never promise more than that.
