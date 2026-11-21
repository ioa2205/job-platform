import { z } from "zod";
import { COMPANY_ROLES } from "../../db/schema.js";

export const Locale = z.enum(["uz", "ru", "en"]);

export const UserOut = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  locale: Locale,
  role: z.enum(["candidate", "admin"]),
  paused: z.boolean(),
  onboardingStep: z.enum(["cv", "facts", "preferences", "done"]),
  discoveryReady: z.boolean(),
  telegram: z.object({ linked: z.boolean(), username: z.string().nullable() }),
  google: z.object({ linked: z.boolean() }),
  hasPassword: z.boolean(),
  // Hiring workspace (EMPLOYER_ADMIN_PLAN.md 4.1). "candidate" and no companies while EMPLOYER_SIDE is off.
  homeWorkspace: z.enum(["candidate", "employer"]),
  companies: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      role: z.enum(COMPANY_ROLES),
      verification: z.enum(["unverified", "pending", "verified", "rejected"]),
      suspended: z.boolean(),
    }),
  ),
  createdAt: z.string(),
});

/** Returned only to native apps that asked for a token (X-Client: native, no Origin). Browsers get a cookie. */
export const SessionOut = z.object({ token: z.string(), expiresAt: z.string() }).optional();

export const SignInMethod = z.enum([
  "password",
  "registration",
  "telegram_mini_app",
  "telegram_widget",
  "telegram_link",
  "telegram_confirm",
  "phone",
  "google",
  "email_code",
]);
