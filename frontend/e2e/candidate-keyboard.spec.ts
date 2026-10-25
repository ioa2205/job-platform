import { expect, test } from "@playwright/test";
import { createTranslator } from "../src/i18n/catalog";
import { candidateFixture } from "./helpers/candidate-fixture";

test("Jobs filters, comparison and saved searches work by keyboard", async ({ page }) => {
  test.setTimeout(60000);
  const t = createTranslator("en").t;
  const state = await candidateFixture(page, "en");
  await page.goto("/jobs?tab=explore");
  const search = page.getByLabel(t("candidate.search"), { exact: true });
  await search.fill("Frontend");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=Frontend/);
  const compare = page.getByRole("link", { name: `${t("candidate.compare")}: Frontend developer 1`, exact: true });
  await compare.focus();
  await compare.press("Enter");
  await expect(page).toHaveURL(/compare=/);
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: `Frontend developer 1 ${t("jobs.at", { company: "Company 1" })}`, exact: true }),
  ).toBeFocused();
  const name = page.getByLabel(t("candidate.searchName"), { exact: true });
  await name.fill("Keyboard search");
  await name.press("Enter");
  await expect(page.getByLabel(t("candidate.searchName"), { exact: true }).nth(1)).toHaveValue("Keyboard search");
  expect(state.requests.filter((r) => r.path === "/profile/preferences" && r.method !== "GET")).toEqual([]);
  expect(state.unexpected).toEqual([]);
});
