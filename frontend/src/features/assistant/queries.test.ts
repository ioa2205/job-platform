import { describe, expect, it } from "vitest";
import { assistantMode } from "./queries";

const channel = (effective: 0 | 1 | 2 | 3) => ({ channel: "email" as const, chosen: effective, max: 3 as const, effective, lock: null });

describe("assistantMode", () => {
  it("puts pause first, then test mode, then the highest level any channel runs at", () => {
    expect(assistantMode({ paused: true, testMode: true, channels: [channel(3)] })).toBe("paused");
    expect(assistantMode({ paused: false, testMode: true, channels: [channel(3)] })).toBe("test");
    expect(assistantMode({ paused: false, testMode: false, channels: [channel(1), channel(2)] })).toBe("approve");
    expect(assistantMode({ paused: false, testMode: false, channels: [channel(3)] })).toBe("autopilot");
    expect(assistantMode({ paused: false, testMode: false, channels: [] })).toBe("suggest");
  });
});
