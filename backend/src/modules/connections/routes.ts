import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { googleConfigured } from "./google.js";
import { ConnectionError, disconnect, finishGoogleConnect, listConnections, startGoogleConnect } from "./service.js";

const ConnectionOut = z.object({
  provider: z.enum(["google", "microsoft"]),
  email: z.string(),
  status: z.enum(["active", "needs_reconnect"]),
  scopes: z.array(z.string()),
  connectedAt: z.string(),
  lastUsedAt: z.string().nullable(),
});

/** Where the browser returns after the provider's consent screen. */
const settingsUrl = (params: Record<string, string>) => `${config.WEB_APP_URL}/settings/connections?${new URLSearchParams(params)}`;

export const connectionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/connections",
    {
      preHandler: requireUser,
      schema: {
        tags: ["connections"],
        description: "Accounts the assistant may act through (Gmail for sending applications), and which providers are available.",
        response: {
          200: z.object({ items: z.array(ConnectionOut), available: z.object({ google: z.boolean(), microsoft: z.boolean() }) }),
        },
      },
    },
    async (request) => {
      const rows = await listConnections(currentUser(request).id);
      return {
        items: rows.map((r) => ({
          provider: r.provider,
          email: r.accountEmail,
          status: r.status,
          scopes: r.scopes,
          connectedAt: r.connectedAt.toISOString(),
          lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
        })),
        available: { google: googleConfigured(), microsoft: false },
      };
    },
  );

  app.post(
    "/connections/google/start",
    {
      preHandler: requireUser,
      config: { rateLimit: { max: 10, timeWindow: "10 minutes" } },
      schema: {
        tags: ["connections"],
        description: "Returns Google's consent URL (send permission only). Open it in the same browser; it returns to /callback.",
        response: { 200: z.object({ url: z.string() }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      try {
        return { url: await startGoogleConnect(user.id, user.email ?? undefined) };
      } catch (err) {
        if (err instanceof ConnectionError) throw new ApiError(503, err.code, err.message);
        throw err;
      }
    },
  );

  app.get(
    "/connections/google/callback",
    {
      schema: {
        tags: ["connections"],
        description: "OAuth redirect target. Redirects to the web app's connection settings with ?connected=google or ?error=<code>.",
        querystring: z.object({
          code: z.string().max(2048).optional(),
          state: z.string().max(200).optional(),
          error: z.string().max(200).optional(),
        }),
      },
    },
    async (request, reply) => {
      const { code, state, error } = request.query;
      if (!request.auth) return reply.redirect(settingsUrl({ error: "signed_out" }));
      if (error || !code || !state)
        return reply.redirect(settingsUrl({ error: error === "access_denied" ? "access_denied" : "invalid_request" }));
      try {
        await finishGoogleConnect(request.auth.user.id, code, state);
        return reply.redirect(settingsUrl({ connected: "google" }));
      } catch (err) {
        if (err instanceof ConnectionError) return reply.redirect(settingsUrl({ error: err.code }));
        throw err;
      }
    },
  );

  app.delete(
    "/connections/:provider",
    {
      preHandler: requireUser,
      schema: {
        tags: ["connections"],
        description: "Disconnects the account and revokes our access at the provider.",
        params: z.object({ provider: z.enum(["google", "microsoft"]) }),
      },
    },
    async (request, reply) => {
      if (!(await disconnect(currentUser(request).id, request.params.provider))) throw notFound("Connection");
      return reply.status(204).send();
    },
  );
};
