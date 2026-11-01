import { Api, type ApiClientOptions } from "grammy";
import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { config } from "../config.js";

export function telegramClientOptions(apiRoot?: string): ApiClientOptions {
  return {
    apiRoot,
    // grammY's cached keep-alive agent sends idle TCP packets that prevent Railway sleep.
    // Active requests finish normally; only idle-mode connection reuse is disabled.
    ...(config.WORKER_IDLE_MINUTES > 0
      ? {
          baseFetchConfig: {
            agent: apiRoot?.startsWith("http:") ? new HttpAgent({ keepAlive: false }) : new HttpsAgent({ keepAlive: false }),
          },
        }
      : {}),
  };
}

export function createTelegramApi(apiRoot?: string): Api {
  return new Api(config.TELEGRAM_BOT_TOKEN, telegramClientOptions(apiRoot));
}
