import { z } from "zod";

export const FeedFilters = z.object({
  tab: z.enum(["new", "explore", "saved", "applied", "skipped"]).default("new"),
  q: z
    .string()
    .trim()
    .max(150)
    .refine((v) => !v.includes("\0"), "Invalid search text")
    .default(""),
  location: z
    .string()
    .trim()
    .max(100)
    .refine((v) => !v.includes("\0"), "Invalid location")
    .default(""),
  workFormat: z.enum(["any", "office", "remote", "hybrid"]).default("any"),
  salaryMin: z.coerce.number().int().min(0).max(10000000000).default(0),
  salaryCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).default("UZS"),
  salaryPeriod: z.enum(["month", "hour", "day", "week", "year", "project"]).default("month"),
  statedSalary: z.enum(["true", "false"]).default("false"),
  days: z.coerce.number().int().min(0).max(365).default(0),
  confidence: z.enum(["any", "limited", "moderate", "supported"]).default("any"),
  sort: z.enum(["fit", "newest", "salary"]).default("fit"),
});
export const FeedQuery = FeedFilters.extend({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(2000000000).default(0),
});
