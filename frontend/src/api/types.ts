import type { paths } from "./schema";

/** Convenient names for API shapes. All come from the generated schema; regenerate with `pnpm api:generate`. */
type JsonResponse<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  responses: { 200: { content: { "application/json": infer T } } };
}
  ? T
  : never;

export type User = JsonResponse<"/api/v1/auth/me", "get">["user"];
export type AuthConfig = JsonResponse<"/api/v1/auth/config", "get">;
export type AssistantView = JsonResponse<"/api/v1/assistant", "get">;
export type AssistantLevel = AssistantView["channels"][number]["effective"];
