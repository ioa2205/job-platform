import { describe, expect, it } from "vitest";
import type { AssistantChannel, AssistantView } from "@/api/types";
import { levelOptions } from "./levels";

const channel: AssistantChannel = { channel: "email", chosen: 2, max: 1, effective: 1, lock: "connect_mailbox" };
const view = {
  autopilot: { unlocked: false, reviewed: 0, required: 5, rules: { minScore: 70, salaryMin: null, allowUnknownSalary: false } },
} as AssistantView;
describe("levelOptions", () => {
  it("keeps a now locked saved level chosen", () => {
    expect(levelOptions(channel, view)[2]).toEqual({ level: 2, state: "chosen", reason: "connect_mailbox" });
  });
  it("locks channel and autopilot independently", () => {
    expect(levelOptions({ ...channel, max: 3, chosen: 1 }, view)[3]!.state).toBe("locked-autopilot");
    expect(levelOptions(channel, view)[3]!.state).toBe("locked-by-channel");
    expect(levelOptions({ ...channel, max: 3, chosen: 1 }, { ...view, autopilot: { ...view.autopilot, unlocked: true } })[3]!.state).toBe(
      "allowed",
    );
  });
});
