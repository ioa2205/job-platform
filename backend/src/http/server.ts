/**
 * HTTP API. Builds the Fastify app without listening, so tests can use `app.inject`.
 * Every route declares Zod schemas; they validate input, shape output, and generate the OpenAPI spec at /docs.
 */
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyError } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { randomUUID } from "node:crypto";
import { config, corsOrigins } from "../config.js";
import { sqlClient, ensureDatabaseReady } from "../db/client.js";
import { DatabaseWakingError } from "../db/readiness.js";
import { logger } from "../logger.js";
import { adminRoutes } from "../modules/admin/routes.js";
import { trafficRoutes } from "../modules/admin/traffic.js";
import { candidateInviteRoutes } from "../modules/applications/invite-routes.js";
import { applicationRoutes } from "../modules/applications/routes.js";
import { assistantRoutes } from "../modules/assistant/routes.js";
import { signInMethodRoutes } from "../modules/auth/methods.js";
import { secondStepRoutes } from "../modules/auth/second-step-routes.js";
import { authRoutes } from "../modules/auth/routes.js";
import { AuthError } from "../modules/auth/service.js";
import { connectionRoutes } from "../modules/connections/routes.js";
import { employerRoutes } from "../modules/employers/routes.js";
import { feedRoutes } from "../modules/feed/routes.js";
import { publicJobRoutes, publicVacancyRoutes } from "../modules/vacancies/public.js";
import { publicCompanyRoutes } from "../modules/employers/public-company.js";
import { shareRoutes } from "../modules/employers/share.js";
import { publicReachRoutes } from "../modules/employers/reach.js";
import { reportRoutes } from "../modules/vacancies/reports.js";
import { discoveryRoutes, capabilityRoutes } from "../modules/discovery/routes.js";
import { planningRoutes } from "../modules/planning/routes.js";
import { insightRoutes } from "../modules/insights/routes.js";
import { interviewRoutes } from "../modules/interviews/routes.js";
import { notificationRoutes } from "../modules/notifications/routes.js";
import { answersRoutes } from "../modules/profile/answers.js";
import { profileRoutes } from "../modules/profile/routes.js";
import { invitationRoutes } from "../modules/profile/invitations.js";
import { trackingRoutes } from "../modules/tracking/routes.js";
import { ApiError } from "./errors.js";
import { metricsPlugin } from "./metrics.js";
import { SESSION_COOKIE, securityPlugin, TELEGRAM_WEBHOOK_PATH } from "./security.js";
import { flushCatalogueDispatches } from "../modules/matching/catalogue.js";

export async function buildServer(
  options: { onActivity?: () => void; onRequestComplete?: () => void; databaseReady?: () => Promise<void> } = {},
) {
  const app = Fastify({
    loggerInstance: logger,
    trustProxy: config.TRUST_PROXY_HOPS > 0 ? (_addr: string, hop: number) => hop < config.TRUST_PROXY_HOPS : false,
    bodyLimit: 1024 * 1024,
    genReqId: () => randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();
  app.addHook("onClose", flushCatalogueDispatches);

  // No query or external telemetry: separate time inside the API from browser/proxy transport.
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("Server-Timing", `app;dur=${reply.elapsedTime.toFixed(1)}`);
    return payload;
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    // The API returns JSON only; the docs page needs its own inline assets.
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "same-site" },
    hsts: config.COOKIE_SECURE ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
  await app.register(cors, {
    origin: corsOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["content-type", "x-requested-with"],
    maxAge: 600,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_PER_MINUTE,
    timeWindow: "1 minute",
    // Runs after the session is resolved, so signed-in users are limited per account (many Uzbek mobile
    // users share one IP behind carrier NAT) and anonymous requests per IP. Fake cookies do not help an attacker.
    hook: "preHandler",
    keyGenerator: (req) => (req.auth ? `user:${req.auth.user.id}` : `ip:${req.ip}`),
  });
  await app.register(multipart, { limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 } });

  await app.register(swagger, {
    openapi: {
      info: { title: `${config.APP_NAME} API`, version: "0.1.0", description: "API used by the web app and Telegram Mini App." },
      components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: SESSION_COOKIE } } },
    },
    transform: jsonSchemaTransform,
  });
  if (config.NODE_ENV !== "production") {
    await app.register(async (docs) => {
      // The docs UI needs scripts and styles, so it gets a looser policy than the JSON API.
      docs.addHook("onSend", async (_req, reply) => {
        reply.header(
          "content-security-policy",
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'",
        );
      });
      await docs.register(swaggerUi, { routePrefix: "/docs" });
    });
  }

  const databaseReady = options.databaseReady ?? (config.WORKER_IDLE_MINUTES > 0 ? ensureDatabaseReady : undefined);
  if (databaseReady) {
    app.addHook("onRequest", async (request) => {
      if (request.method === "OPTIONS") return;
      const route = request.routeOptions.url ?? "";
      const telegram =
        route === TELEGRAM_WEBHOOK_PATH &&
        config.TELEGRAM_WEBHOOK_SECRET &&
        request.headers["x-telegram-bot-api-secret-token"] === config.TELEGRAM_WEBHOOK_SECRET;
      if (route.startsWith("/api/v1/") || route === "/health/ready" || telegram) await databaseReady();
    });
  }
  await app.register(securityPlugin);

  if (options.onActivity || options.onRequestComplete) {
    app.addHook("onResponse", async (request, reply) => {
      const route = request.routeOptions.url ?? "";
      if (request.method === "OPTIONS" || request.method === "HEAD") return;
      if (route.startsWith("/api/v1/") || route === TELEGRAM_WEBHOOK_PATH) options.onRequestComplete?.();
      if (reply.statusCode >= 400) return;
      // Health probes, metrics, unknown routes and anonymous landing reads never start paid work.
      const signedIn = request.auth && route.startsWith("/api/v1/") && !PUBLIC_READS.has(route);
      const telegram = route === TELEGRAM_WEBHOOK_PATH && config.TELEGRAM_WEBHOOK_URL && config.TELEGRAM_BOT_TOKEN;
      if (signedIn || telegram) options.onActivity?.();
    });
  }

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const requestId = request.id;
    if (error instanceof DatabaseWakingError) {
      request.log.warn({ code: "database_waking" }, "Database is not ready after bounded connection probes");
      return reply
        .header("Retry-After", "1")
        .status(503)
        .send({
          error: { code: "database_waking", message: error.message },
          requestId,
        });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.status(400).send({
        error: {
          code: "invalid_request",
          message: "Some fields are missing or invalid",
          details: error.validation.map((v) => ({ path: v.instancePath.replace(/^\//, "").replace(/\//g, "."), message: v.message })),
        },
        requestId,
      });
    }
    if (error.name === "AiError" && "kind" in error && error.kind === "budget_exceeded") {
      return reply.status(429).send({ error: { code: "ai_allowance_reached", message: error.message }, requestId });
    }
    // Sign-in routes that do not map AuthError themselves (phone, Telegram confirm, sign-in links) still answer 403.
    if (error instanceof AuthError && error.code === "account_suspended") {
      return reply.status(403).send({ error: { code: error.code, message: error.message }, requestId });
    }
    if (error instanceof ApiError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message, details: error.details }, requestId });
    }
    if (error.statusCode === 429) {
      return reply.status(429).send({ error: { code: "rate_limited", message: "Too many requests. Please wait a moment." }, requestId });
    }
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500 && !isResponseSerializationError(error)) {
      return reply.status(error.statusCode).send({ error: { code: error.code ?? "bad_request", message: error.message }, requestId });
    }
    request.log.error({ err: error }, "Unhandled error");
    return reply.status(500).send({ error: { code: "internal", message: "Something went wrong. Please try again." }, requestId });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({ error: { code: "not_found", message: "Route not found" }, requestId: request.id });
  });

  await app.register(metricsPlugin);

  if (config.TELEGRAM_WEBHOOK_URL && config.TELEGRAM_BOT_TOKEN) {
    // Production: Telegram pushes bot updates here; the secret header authenticates them (see bot.ts → startBot).
    const [{ createBot }, { webhookCallback }] = await Promise.all([import("../bot/bot.js"), import("grammy")]);
    const handleUpdate = webhookCallback(createBot(), "fastify", {
      secretToken: config.TELEGRAM_WEBHOOK_SECRET,
      // Answer after 10 seconds and finish in the background; an error would make Telegram send the same update again.
      onTimeout: "return",
    });
    app.post(TELEGRAM_WEBHOOK_PATH, { schema: { hide: true }, config: { rateLimit: false } }, handleUpdate);
  }

  app.get("/health/live", { schema: { hide: true } }, async () => ({ status: "ok" }));
  app.get("/health/ready", { schema: { hide: true } }, async (_req, reply) => {
    try {
      await sqlClient`select 1`;
      return { status: "ok" };
    } catch {
      return reply.status(503).send({ status: "unavailable" });
    }
  });

  // Versioned from the start: installed mobile apps cannot be updated all at once, so a breaking change ships as
  // /api/v2 next to v1 (see backend/README.md → Extending the platform).
  await app.register(authRoutes, { prefix: `${API_V1}/auth` });
  await app.register(signInMethodRoutes, { prefix: `${API_V1}/auth` });
  await app.register(secondStepRoutes, { prefix: `${API_V1}/auth` });
  await app.register(profileRoutes, { prefix: API_V1 });
  await app.register(answersRoutes, { prefix: API_V1 });
  await app.register(invitationRoutes, { prefix: API_V1 });
  await app.register(feedRoutes, { prefix: API_V1 });
  await app.register(reportRoutes, { prefix: API_V1 });
  await app.register(publicJobRoutes, { prefix: API_V1 });
  await app.register(publicVacancyRoutes, { prefix: API_V1 });
  await app.register(publicCompanyRoutes, { prefix: API_V1 });
  await app.register(shareRoutes, { prefix: API_V1 });
  await app.register(publicReachRoutes, { prefix: API_V1 });
  await app.register(discoveryRoutes, { prefix: API_V1 });
  await app.register(capabilityRoutes, { prefix: API_V1 });
  await app.register(planningRoutes, { prefix: API_V1 });
  await app.register(applicationRoutes, { prefix: API_V1 });
  await app.register(candidateInviteRoutes, { prefix: API_V1 });
  await app.register(assistantRoutes, { prefix: API_V1 });
  await app.register(notificationRoutes, { prefix: API_V1 });
  await app.register(connectionRoutes, { prefix: API_V1 });
  await app.register(trackingRoutes, { prefix: API_V1 });
  await app.register(interviewRoutes, { prefix: API_V1 });
  await app.register(insightRoutes, { prefix: API_V1 });
  await app.register(employerRoutes, { prefix: `${API_V1}/employer` });
  await app.register(adminRoutes, { prefix: `${API_V1}/admin` });
  await app.register(trafficRoutes, { prefix: `${API_V1}/analytics` });

  return app;
}

export const API_V1 = "/api/v1";

/** Anonymous shop-window reads: a signed-in visitor opening them must not wake collection or matching either. */
const PUBLIC_READS = new Set(["/api/v1/public/jobs", "/api/v1/public/vacancies/:id", "/api/v1/public/reach"]);

export type App = Awaited<ReturnType<typeof buildServer>>;
