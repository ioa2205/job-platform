/** Admin second step endpoints (LAUNCH_PLAN.md L3); see second-step.ts. */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError, forbidden } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { beginSecondStepSetup, enableSecondStep, SecondStepError, secondStepStatus, verifySecondStep } from "./second-step.js";

function failure(err: unknown): never {
  if (err instanceof SecondStepError) {
    const status = { already_enabled: 409, not_started: 409, invalid_code: 400, too_many_attempts: 429, sign_in_again: 403 }[err.code];
    throw new ApiError(status, err.code, err.message);
  }
  throw err;
}

const Code = z.string().min(6).max(20);
const strict = { rateLimit: { max: 10, timeWindow: "1 minute" } };

export const secondStepRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get(
    "/second-step",
    {
      preHandler: requireUser,
      schema: {
        tags: ["auth"],
        description:
          "Whether this account needs the admin second step, has the authenticator app set up, whether this session passed it, " +
          "and whether it signed in recently enough (15 minutes) to set the app up.",
        response: {
          200: z.object({ required: z.boolean(), enabled: z.boolean(), verified: z.boolean(), recentSignIn: z.boolean() }),
        },
      },
    },
    async (request) => secondStepStatus(request.auth!),
  );

  app.post(
    "/second-step/setup",
    {
      preHandler: requireUser,
      config: strict,
      schema: {
        tags: ["auth"],
        description:
          "Admins only, signed in within 15 minutes (403 `sign_in_again` otherwise): a new authenticator secret and its " +
          "otpauth:// link (for the QR code). Shown once; 409 when already set up.",
        response: { 200: z.object({ secret: z.string(), uri: z.string() }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      if (user.role !== "admin") throw forbidden();
      return beginSecondStepSetup(request.auth!).catch(failure);
    },
  );

  app.post(
    "/second-step/enable",
    {
      preHandler: requireUser,
      config: strict,
      schema: {
        tags: ["auth"],
        description:
          "Admins only, from the session that started the setup: confirms it with a code from the app; returns 10 " +
          "single-use backup codes, shown once.",
        body: z.object({ code: Code }),
        response: { 200: z.object({ backupCodes: z.array(z.string()) }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      if (user.role !== "admin") throw forbidden();
      return enableSecondStep(request.auth!, request.body.code).catch(failure);
    },
  );

  app.post(
    "/second-step/verify",
    {
      preHandler: requireUser,
      config: strict,
      schema: {
        tags: ["auth"],
        description:
          "Admins only: passes the second step for this session with a code from the app or a backup code " +
          "(`backupCodesLeft` is set when a backup code was used). Five wrong codes lock it for 15 minutes.",
        body: z.object({ code: Code }),
        response: { 200: z.object({ backupCodesLeft: z.number().nullable() }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      if (user.role !== "admin") throw forbidden();
      return verifySecondStep(request.auth!, request.body.code).catch(failure);
    },
  );
};
