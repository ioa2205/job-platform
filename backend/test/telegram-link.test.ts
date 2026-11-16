import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { Update } from "grammy/types";

// A bot token and username for this file only. No request leaves the process: every Bot API call is answered below.
vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
  process.env.TELEGRAM_BOT_USERNAME = "ish_test_bot";
});

import { createBot } from "../src/bot/bot.js";
import { db } from "../src/db/client.js";
import { documents, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { signedIn } from "./fixtures.js";
import { newApp, resetDb } from "./helpers.js";

type Call = { method: string; payload: Record<string, unknown> };

function testBot() {
  const calls: Call[] = [];
  const bot = createBot();
  bot.botInfo = {
    id: 123456,
    is_bot: true,
    first_name: "ISH",
    username: "ish_test_bot",
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  } as typeof bot.botInfo;
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    const result = method === "sendMessage" ? { message_id: calls.length, date: 0, chat: { id: 1, type: "private" } } : true;
    return { ok: true, result } as never;
  });
  return { bot, calls };
}

const victim = { id: 777001, is_bot: false, first_name: "Victim", username: "victim_tg", language_code: "en" };
const chat = { id: victim.id, type: "private" as const, first_name: "Victim" };
let updateId = 1;

const startUpdate = (text: string, from = victim, chatType: "private" | "group" = "private"): Update => ({
  update_id: updateId++,
  message: {
    message_id: updateId,
    date: Math.floor(Date.now() / 1000),
    chat: chatType === "private" ? { ...chat, id: from.id } : { id: -100, type: "group", title: "Jobs chat" },
    from,
    text,
    entities: [{ type: "bot_command", offset: 0, length: 6 }],
  },
});

const callbackUpdate = (data: string, from = victim): Update => ({
  update_id: updateId++,
  callback_query: {
    id: String(updateId),
    from,
    chat_instance: "ci",
    data,
    message: { message_id: 5, date: Math.floor(Date.now() / 1000), chat: { ...chat, id: from.id }, text: "prompt" },
  },
});

const replies = (calls: Call[]) => calls.filter((c) => c.method === "sendMessage").map((c) => String(c.payload.text));
const buttons = (call: Call) =>
  ((call.payload.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> })?.inline_keyboard ?? [])
    .flat()
    .map((b) => b.callback_data);

let app: App;
beforeAll(async () => {
  app = await newApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

async function linkCodeFor(email: string): Promise<string> {
  const web = await signedIn(app, email);
  const r = await web.req("POST", "/api/v1/auth/me/telegram-link");
  expect(r.status).toBe(200);
  return /start=link_(.+)$/.exec(r.body.url)![1]!;
}

describe("linking Telegram from a bot link", () => {
  it("asks which profile before linking, and links only on Confirm", async () => {
    const code = await linkCodeFor("owner@example.com");
    const { bot, calls } = testBot();

    await bot.handleUpdate(startUpdate(`/start link_${code}`));
    const prompt = calls.find((c) => c.method === "sendMessage")!;
    expect(String(prompt.payload.text)).toContain("Dilnoza Karimova (o***@example.com)");
    expect(buttons(prompt)).toEqual([`lk:${code}:ok`, `lk:${code}:no`]);
    // Nothing is linked yet.
    expect(await db.query.users.findFirst({ where: eq(users.email, "owner@example.com") })).toMatchObject({ telegramId: null });

    await bot.handleUpdate(callbackUpdate(`lk:${code}:ok`));
    // Sent in the web profile's language (uz).
    expect(replies(calls).at(-1)).toMatch(/Telegram hisobingiz ulandi/);
    const owner = await db.query.users.findFirst({ where: eq(users.email, "owner@example.com") });
    expect(owner?.telegramId).toBe(victim.id);
  });

  it("'Not me' links nothing and uses the code up", async () => {
    const code = await linkCodeFor("attacker@example.com");
    const { bot, calls } = testBot();
    await bot.handleUpdate(startUpdate(`/start link_${code}`));
    await bot.handleUpdate(callbackUpdate(`lk:${code}:no`));
    expect(replies(calls).at(-1)).toMatch(/Not connected/);
    const attacker = await db.query.users.findFirst({ where: eq(users.email, "attacker@example.com") });
    expect(attacker?.telegramId).toBeNull();
    // The bot account of the person who pressed "Not me" is untouched.
    expect(await db.query.users.findFirst({ where: eq(users.telegramId, victim.id) })).toBeTruthy();

    await bot.handleUpdate(callbackUpdate(`lk:${code}:ok`));
    expect(replies(calls).at(-1)).toMatch(/expired or is invalid/);
    expect((await db.query.users.findFirst({ where: eq(users.email, "attacker@example.com") }))?.telegramId).toBeNull();
  });

  it("refuses to replace a Telegram account that holds documents", async () => {
    const { bot, calls } = testBot();
    await bot.handleUpdate(startUpdate("/start")); // creates the bot account
    const tgAccount = (await db.query.users.findFirst({ where: eq(users.telegramId, victim.id) }))!;
    await db.insert(documents).values({
      userId: tgAccount.id,
      kind: "cv_original",
      filename: "cv.pdf",
      mimeType: "application/pdf",
      sizeBytes: 10,
      storageKey: "00000000-0000-0000-0000-000000000000.bin",
    });
    const code = await linkCodeFor("other@example.com");
    await bot.handleUpdate(startUpdate(`/start link_${code}`));
    await bot.handleUpdate(callbackUpdate(`lk:${code}:ok`));
    expect(replies(calls).at(-1)).toMatch(/already linked to another profile/);
    expect(await db.query.users.findFirst({ where: eq(users.id, tgAccount.id) })).toBeTruthy();
    expect((await db.query.users.findFirst({ where: eq(users.email, "other@example.com") }))?.telegramId).toBeNull();
  });

  it("rejects unknown codes without a prompt", async () => {
    const { bot, calls } = testBot();
    await bot.handleUpdate(startUpdate("/start link_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
    expect(replies(calls)).toHaveLength(1);
    expect(replies(calls)[0]).toMatch(/expired or is invalid/);
  });

  it("ignores group chats: no account is created", async () => {
    const { bot, calls } = testBot();
    const member = { ...victim, id: 777002 };
    await bot.handleUpdate(startUpdate("/start", member, "group"));
    expect(calls.filter((c) => c.method === "sendMessage")).toHaveLength(0);
    expect(await db.query.users.findFirst({ where: eq(users.telegramId, member.id) })).toBeUndefined();
  });
});
