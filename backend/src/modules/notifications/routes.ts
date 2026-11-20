import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { currentUser, requireUser } from "../../http/security.js";
import { listNotifications, markRead } from "./service.js";

const NotificationOut = z.object({
  id: z.uuid(),
  kind: z.string(),
  data: z.record(z.string(), z.unknown()),
  deliveredVia: z.array(z.string()),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/notifications",
    {
      schema: {
        tags: ["notifications"],
        description:
          "The in-app inbox, newest first. `kind` and `data` follow src/modules/notifications/types.ts; page with `before` (the last item's createdAt).",
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(30),
          before: z.iso.datetime().optional(),
          // employer: the hiring workspace's kinds (employer_*, except employer_update, employer_offer and employer_invitation); candidate: everything else;
          // absent: every kind (unchanged for clients that predate the two inboxes).
          audience: z.enum(["candidate", "employer"]).optional(),
        }),
        response: { 200: z.object({ items: z.array(NotificationOut), unread: z.number() }) },
      },
    },
    async (request) => {
      const { items, unread } = await listNotifications(currentUser(request).id, {
        limit: request.query.limit,
        before: request.query.before ? new Date(request.query.before) : undefined,
        audience: request.query.audience,
      });
      return {
        items: items.map((n) => ({
          id: n.id,
          kind: n.kind,
          data: n.data,
          deliveredVia: n.deliveredVia,
          readAt: n.readAt?.toISOString() ?? null,
          createdAt: n.createdAt.toISOString(),
        })),
        unread,
      };
    },
  );

  app.post(
    "/notifications/read",
    {
      schema: {
        tags: ["notifications"],
        body: z.union([
          z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
          // `audience` limits "all" to one inbox; without it every notification is marked read.
          z.object({ all: z.literal(true), audience: z.enum(["candidate", "employer"]).optional() }),
        ]),
        response: { 200: z.object({ marked: z.number() }) },
      },
    },
    async (request) => {
      const body = request.body;
      return {
        marked: await markRead(currentUser(request).id, "all" in body ? "all" : body.ids, "all" in body ? body.audience : undefined),
      };
    },
  );
};
