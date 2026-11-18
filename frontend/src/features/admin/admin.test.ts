import { describe, expect, it } from "vitest";
import { buildCsv, escapeCsvCell } from "./export";
import { computeDelta, formatBytes, formatDuration, formatMs, formatPercent, formatUsd } from "./format";
import { ADMIN_NAV_GROUPS, ADMIN_TABS, parseAdminSearch } from "./search";
import { staleDays } from "./sources";

describe("admin formatting helpers", () => {
  it("formats USD with small precision below $1 and fixed decimals above", () => {
    expect(formatUsd("en", null, "Unknown")).toBe("Unknown");
    expect(formatUsd("en", 0)).toBe("$0.00");
    expect(formatUsd("en", 0.0042)).toBe("$0.0042");
    expect(formatUsd("en", 12.5)).toBe("$12.50");
  });

  it("formats byte sizes, seconds, milliseconds and percentages cleanly", () => {
    expect(formatBytes("en", null, "—")).toBe("—");
    expect(formatBytes("en", 512)).toBe("512 B");
    expect(formatBytes("en", 2048)).toBe("2 KB");
    expect(formatBytes("en", 5 * 1024 * 1024)).toBe("5 MB");

    expect(formatDuration(null, "—")).toBe("—");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatDuration(7320)).toBe("2h 2m");
    expect(formatDuration(90000)).toBe("1d 1h");

    expect(formatMs(null, "—")).toBe("—");
    expect(formatMs(240)).toBe("240 ms");
    expect(formatMs(2450)).toBe("2.45 s");

    expect(formatPercent("en", null, true, "—")).toBe("—");
    expect(formatPercent("en", 0.254, true)).toBe("25.4%");
    expect(formatPercent("en", 42, false)).toBe("42%");

    expect(formatBytes("ru", 2048, "—", { b: "Б", kb: "КБ", mb: "МБ", gb: "ГБ", tb: "ТБ" })).toBe("2 КБ");
    expect(formatDuration(125, "—", { d: "kun", h: "soat", m: "daq", s: "son" }, true)).toBe("2 daq 5 son");
    expect(formatMs(2450, "—", { ms: "мс", s: "с" })).toBe("2.45 с");
  });

  it("computes signed period deltas safely", () => {
    expect(computeDelta(10, null)).toBeNull();
    expect(computeDelta(10, 0)).toEqual({ diff: 10, pct: null, direction: "up" });
    expect(computeDelta(120, 100)).toEqual({ diff: 20, pct: 20, direction: "up" });
    expect(computeDelta(80, 100)).toEqual({ diff: -20, pct: -20, direction: "down" });
    expect(computeDelta(100, 100)).toEqual({ diff: 0, pct: 0, direction: "flat" });
  });
});

describe("admin CSV export escaping", () => {
  it("guards against formula injection and quotes commas/newlines/quotes", () => {
    expect(escapeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(escapeCsvCell("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(escapeCsvCell("-1+2")).toBe("'-1+2");
    expect(escapeCsvCell("@HYPERLINK")).toBe("'@HYPERLINK");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell(null)).toBe("");
  });

  it("serializes multi-column rows cleanly", () => {
    const csv = buildCsv(
      [
        { name: "=bad", value: 12 },
        { name: "ok, fine", value: 3 },
      ],
      [
        { key: "name", label: "Name" },
        { key: "value", label: "Count" },
      ],
    );
    expect(csv).toBe('Name,Count\r\n\'=bad,12\r\n"ok, fine",3');
  });
});

describe("admin URL search parser", () => {
  it("defaults invalid tabs/days and preserves valid selections", () => {
    expect(parseAdminSearch({})).toEqual({ tab: "overview", days: 30 });
    expect(parseAdminSearch({ tab: "employers" })).toEqual({ tab: "employers", days: 30 });
    expect(parseAdminSearch({ tab: "unknown", days: "999" })).toEqual({ tab: "overview", days: 30 });
    expect(parseAdminSearch({ tab: "costs", days: "7" })).toEqual({ tab: "costs", days: 7 });
    expect(parseAdminSearch({ tab: "system", days: 1 })).toEqual({ tab: "system", days: 1 });
  });
});

describe("admin navigation", () => {
  it("lists every tab exactly once across its groups", () => {
    const listed = ADMIN_NAV_GROUPS.flatMap((group) => [...group.tabs]);
    expect([...listed].sort()).toEqual([...ADMIN_TABS].sort());
  });
});

describe("stale job sources", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const source = (patch: Partial<Parameters<typeof staleDays>[0]>) =>
    ({
      id: "s",
      kind: "telegram_channel",
      handle: "ishbor",
      enabled: true,
      consecutiveFailures: 0,
      lastSuccessAt: "2026-11-18T06:00:00Z",
      ...patch,
    }) as Parameters<typeof staleDays>[0];

  it("is quiet for a recent collection and stale after two days", () => {
    expect(staleDays(source({}), now)).toBeNull();
    expect(staleDays(source({ lastSuccessAt: "2026-11-16T13:00:00Z" }), now)).toBeNull();
    expect(staleDays(source({ lastSuccessAt: "2026-11-15T11:00:00Z" }), now)).toBe(3);
    expect(staleDays(source({ lastSuccessAt: null }), now)).toBe(Number.POSITIVE_INFINITY);
  });

  it("leaves out disabled, failing and manual sources", () => {
    const old = { lastSuccessAt: "2026-09-30T00:00:00Z" };
    expect(staleDays(source({ ...old, enabled: false }), now)).toBeNull();
    expect(staleDays(source({ ...old, consecutiveFailures: 2 }), now)).toBeNull();
    expect(staleDays(source({ ...old, kind: "manual" }), now)).toBeNull();
  });
});
