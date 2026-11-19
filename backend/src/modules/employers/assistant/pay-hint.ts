/**
 * What similar vacancies pay (HIRING_PLAN.md H2 step 5). Numbers about vacancies, not about candidates, from the
 * collected and posted vacancies of the last 90 days. No AI.
 *
 * - The company's own vacancies are left out, so a company is never compared with itself.
 * - Broken ranges (a maximum above 1,000 times the minimum) are left out.
 * - At least 8 salaries in the city; otherwise the whole country (still at least 8); otherwise no hint.
 * - Figures are monthly so'm, as `marketFor` returns them; the editor converts them to the posting's currency and period.
 */
import { canonicalCity } from "../../../lib/geo.js";
import { marketFor, type MarketRange } from "../../insights/service.js";

export const PAY_HINT_MIN_SAMPLE = 8;

export type PayHint = MarketRange & { scope: "city" | "country" };

export async function payHint(
  input: { title: string; city?: string | null; companyId: string },
  now = new Date(),
): Promise<PayHint | null> {
  const title = input.title.trim();
  if (title.length < 3) return null;
  const base = { excludeCompanyId: input.companyId, minSample: PAY_HINT_MIN_SAMPLE, dropBrokenRanges: true };
  const city = input.city?.trim() ? canonicalCity(input.city) : null;
  if (city) {
    const local = await marketFor(title, now, { ...base, city });
    if (local) return { scope: "city", ...local };
  }
  const country = await marketFor(title, now, base);
  return country ? { scope: "country", ...country } : null;
}
