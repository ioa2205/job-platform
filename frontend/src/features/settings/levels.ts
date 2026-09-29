import type { AssistantChannel, AssistantLevel, AssistantView } from "@/api/types";

export type LevelOption = {
  level: AssistantLevel;
  state: "chosen" | "allowed" | "locked-by-channel" | "locked-autopilot";
  reason: string | null;
};

/** A saved choice remains checked even if a connection or channel health later lowers its maximum. */
export function levelOptions(channel: AssistantChannel, view: AssistantView): LevelOption[] {
  return ([0, 1, 2, 3] as const).map((level) => {
    const lockedByChannel = level > channel.max;
    const lockedAutopilot = level === 3 && !view.autopilot.unlocked;
    return {
      level,
      state: level === channel.chosen ? "chosen" : lockedByChannel ? "locked-by-channel" : lockedAutopilot ? "locked-autopilot" : "allowed",
      reason: lockedByChannel ? channel.lock : lockedAutopilot ? "autopilot" : null,
    };
  });
}
