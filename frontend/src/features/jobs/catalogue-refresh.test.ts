import { describe, expect, it } from "vitest";
import { cataloguePollInterval } from "./catalogue-refresh";

describe("bounded catalogue status polling", () => {
  it("waits for initial feed metadata and polls queued/running work promptly", () => {
    expect(cataloguePollInterval(undefined, null, 0)).toBe(false);
    expect(cataloguePollInterval("queued", null, 0)).toBe(3000);
    expect(cataloguePollInterval("running", 1000, 180999)).toBe(3000);
  });
  it("backs off after three minutes, including persistently pending or failed work", () => {
    expect(cataloguePollInterval("running", 1000, 181000)).toBe(30000);
    expect(cataloguePollInterval("queued", 1000, 999999)).toBe(30000);
    expect(cataloguePollInterval("failed", null, 0)).toBe(30000);
    expect(cataloguePollInterval("ready", null, 0)).toBe(30000);
  });
});
