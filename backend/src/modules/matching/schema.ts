import { z } from "zod";

export const AssessmentNote = z.object({ code: z.string(), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() });
export const AssessmentOut = z.object({
  policyVersion: z.string(),
  dictionaryVersion: z.string(),
  candidateVersion: z.string(),
  vacancyVersion: z.string(),
  eligibility: z.enum(["eligible", "excluded"]),
  fit: z.enum(["strong", "good", "possible", "insufficient"]),
  confidence: z.enum(["limited", "moderate", "supported"]),
  readiness: z.enum(["ready", "clarify", "handoff", "unavailable"]),
  rank: z.number(),
  alignment: z.number().nullable(),
  reasons: z.array(AssessmentNote),
  uncertainties: z.array(AssessmentNote),
  conflicts: z.array(AssessmentNote),
  evidence: z.array(
    z.object({ factId: z.string(), candidateText: z.string(), vacancyText: z.string(), kind: z.enum(["skill", "activity"]) }),
  ),
  nextAction: z.enum(["review", "add_facts", "check_conditions", "open_source"]),
});
