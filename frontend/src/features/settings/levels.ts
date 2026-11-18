import type { AssistantChannel, AssistantLevel, AssistantView } from "@/api/types";

export type LevelOption = {
  level: AssistantLevel;
  state: "chosen" | "allowed" | "locked-by-channel" | "locked-autopilot";
  reason: string | null;
};

/** A saved choice remains checked even if a connection or channel health later lowers its maximum. */
export function levelOptions(channel: AssistantChannel, view: AssistantView): LevelOption[] {
  return ([0, 1, 2, 3] as const).map((level) => {
    // The platform channel starts at Send on approval: there is nothing for the candidate to send by hand.
    const belowMinimum = channel.channel === "platform" && level < 2;
    const lockedByChannel = level > channel.max || belowMinimum;
    const lockedAutopilot = level === 3 && !view.autopilot.unlocked;
    return {
      level,
      state: level === channel.chosen ? "chosen" : lockedByChannel ? "locked-by-channel" : lockedAutopilot ? "locked-autopilot" : "allowed",
      reason: belowMinimum ? "direct" : lockedByChannel ? channel.lock : lockedAutopilot ? "autopilot" : null,
    };
  });
}
