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
export type Profile = JsonResponse<"/api/v1/profile", "get">;
export type Fact = Profile["facts"][number];
export type FactKind = Fact["kind"];
export type CvDocument = Profile["documents"][number];
export type Preferences = Profile["preferences"];
export type Connections = JsonResponse<"/api/v1/connections", "get">;
export type TodayView = JsonResponse<"/api/v1/today", "get">;
export type FeedView = JsonResponse<"/api/v1/feed", "get">;
export type FeedItem = FeedView["items"][number];
export type Match = FeedItem["match"];
export type MatchNote = Match["reasons"][number];
export type VacancySummary = FeedItem["vacancy"];
export type VacancyView = JsonResponse<"/api/v1/vacancies/{id}", "get">;
export type VacancyDetail = VacancyView["vacancy"];
export type Application = JsonResponse<"/api/v1/applications/{id}", "get">["application"];
export type ApplicationStatus = Application["status"];
export type ApplicationChannel = Application["channel"];
export type ApplicationList = JsonResponse<"/api/v1/applications", "get">;
export type ApplicationListItem = ApplicationList["items"][number];
export type Materials = NonNullable<Application["materials"]>;
export type TailoredCv = Materials["cv"];
export type FollowUp = JsonResponse<"/api/v1/applications/{id}/follow-up", "get">;
export type OffersView = JsonResponse<"/api/v1/offers", "get">;
