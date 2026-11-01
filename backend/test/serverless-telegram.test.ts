import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import { once } from "node:events";
import { config } from "../src/config.js";
import { createBot } from "../src/bot/bot.js";
import { createTelegramApi } from "../src/bot/transport.js";

const original = { token: config.TELEGRAM_BOT_TOKEN, idle: config.WORKER_IDLE_MINUTES };
const requests: Array<{ socket: Socket; connection: string | undefined }> = [];
const server = createServer((request, response) => {
  requests.push({ socket: request.socket, connection: request.headers.connection });
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ ok: true, result: { id: 123, is_bot: true, first_name: "Local Bot", username: "local_bot" } }));
});
let apiRoot: string;
beforeAll(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Local test listener unavailable");
  apiRoot = `http://127.0.0.1:${address.port}`;
});
afterEach(() => {
  config.TELEGRAM_BOT_TOKEN = original.token;
  config.WORKER_IDLE_MINUTES = original.idle;
  requests.splice(0);
  server.closeAllConnections();
});
afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
});

describe.each([
  { name: "bot commands", createApi: (root: string) => createBot({ apiRoot: root }).api },
  { name: "notification sender", createApi: createTelegramApi },
])("idle-mode Telegram transport: $name", ({ createApi }) => {
  it("finishes real SDK requests and closes each connection in idle mode", async () => {
    config.TELEGRAM_BOT_TOKEN = "123:local-test-token";
    config.WORKER_IDLE_MINUTES = 1;
    const api = createApi(apiRoot);
    expect((await api.getMe()).username).toBe("local_bot");
    if (!requests[0]!.socket.destroyed) await once(requests[0]!.socket, "close");
    expect((await api.getMe()).username).toBe("local_bot");
    if (!requests[1]!.socket.destroyed) await once(requests[1]!.socket, "close");
    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.socket.destroyed)).toBe(true);
    expect(new Set(requests.map((request) => request.socket)).size).toBe(2);
  });
  it("preserves the SDK's connection reuse in normal mode", async () => {
    config.TELEGRAM_BOT_TOKEN = "123:local-test-token";
    config.WORKER_IDLE_MINUTES = 0;
    const api = createApi(apiRoot);
    await api.getMe();
    await api.getMe();
    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.connection === "keep-alive")).toBe(true);
    expect(new Set(requests.map((request) => request.socket)).size).toBe(1);
  });
});
