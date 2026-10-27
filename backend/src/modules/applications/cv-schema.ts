import { z } from "zod";

export const CvTemplate = z.enum(["ats", "modern", "classic"]);

const Sourced = z.object({ text: z.string().max(2000), factIds: z.array(z.string()).max(20) });
const CvEntry = z.object({
  factId: z.string(),
  title: z.string().max(4000),
  company: z.string().max(300).nullable(),
  period: z.string().max(100).nullable(),
  location: z.string().max(300).nullable().optional(),
  url: z.string().max(300).nullable().optional(),
  bullets: z.array(Sourced).max(30),
});
export const Cv = z.object({
  fullName: z.string().max(200).nullable(),
  headline: z.string().max(300).nullable(),
  contacts: z.array(z.object({ type: z.string().max(30), value: z.string().max(300), label: z.string().max(60).optional() })).max(20),
  location: z.string().max(300).nullable().optional(),
  summary: Sourced.nullable(),
  experience: z.array(CvEntry).max(50),
  education: z
    .array(
      Sourced.extend({
        title: z.string().optional(),
        institution: z.string().nullable().optional(),
        period: z.string().nullable().optional(),
        details: z.array(z.string()).optional(),
      }),
    )
    .max(30),
  projects: z.array(CvEntry).max(50).optional(),
  volunteering: z.array(CvEntry).max(50).optional(),
  achievements: z.array(Sourced).max(50).optional(),
  skills: z.array(Sourced.extend({ category: z.string().optional() })).max(80),
  languages: z.array(Sourced).max(10),
  certificates: z.array(Sourced).max(20),
});
