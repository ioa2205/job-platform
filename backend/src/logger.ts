import pino from "pino";
import { config } from "./config.js";

/** Search text and sign-in codes belong in neither request logs nor analytics. */
export function requestLog(request: { method?: string; url?: string }) {
  return { method: request.method, url: request.url?.split("?")[0] };
}

export const logger = pino({
  level: config.NODE_ENV === "test" ? "silent" : config.LOG_LEVEL,
  serializers: { req: requestLog },
  // Never write credentials or personal data to logs.
  redact: {
    paths: [
      "req.headers.cookie",
      "req.headers.authorization",
      'res.headers["set-cookie"]',
      "*.password",
      "*.passwordHash",
      "*.token",
      "*.initData",
      "*.apiKey",
    ],
    censor: "[redacted]",
  },
  ...(config.NODE_ENV === "development"
    ? { transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" } } }
    : {}),
});
