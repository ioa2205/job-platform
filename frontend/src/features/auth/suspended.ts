import { isApiError } from "@/api/errors";

/** An admin suspended the account (EMPLOYER_ADMIN_PLAN.md M4): no sign-in method works until support restores it. */
export const isSuspended = (error: unknown) => isApiError(error) && error.code === "account_suspended";
