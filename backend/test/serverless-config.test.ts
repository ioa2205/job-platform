import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function load(roles: string, token = "", webhook = "") {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("PROCESS_ROLES", roles);
  vi.stubEnv("WORKER_IDLE_MINUTES", "1");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", token);
  vi.stubEnv("TELEGRAM_WEBHOOK_URL", webhook);
  return import("../src/config.js");
}

describe("Neon's database address", () => {
  it("drops channel_binding, verifies the certificate and leaves other addresses alone", async () => {
    const { neonUrl } = await load("api,worker");
    expect(neonUrl("postgresql://u:p%40ss@ep-x-pooler.eu.neon.tech/db?sslmode=require&channel_binding=require")).toBe(
      "postgresql://u:p%40ss@ep-x-pooler.eu.neon.tech/db?sslmode=verify-full",
    );
    expect(neonUrl("postgres://u:p@localhost:5433/db")).toBe("postgres://u:p@localhost:5433/db");
  });
});

describe("idle configuration safety", () => {
  it("requires colocated API and workers so a visitor can resume processing", async () => {
    await expect(load("api")).rejects.toThrow("requires api and worker in the same process");
    await expect(load("worker")).rejects.toThrow("requires api and worker in the same process");
    expect((await load("api,worker")).config.WORKER_IDLE_MINUTES).toBe(1);
  });
  it("requires push updates rather than a continuously polling Telegram bot", async () => {
    await expect(load("api,worker,bot", "fictional-test-token")).rejects.toThrow("requires Telegram webhook mode");
    expect((await load("api,worker,bot", "fictional-test-token", "https://example.com/telegram/webhook")).config.WORKER_IDLE_MINUTES).toBe(
      1,
    );
  });
});
