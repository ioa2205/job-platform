import type { paths } from "./schema";

/** Convenient names for API shapes. All come from the generated schema; regenerate with `pnpm api:generate`. */
type JsonResponse<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  responses: { 200: { content: { "application/json": infer T } } };
}
  ? T
  : never;

export type User = JsonResponse<"/api/v1/auth/me", "get">["user"];
export type PublicJobs = JsonResponse<"/api/v1/public/jobs", "get">;
export type PublicJob = PublicJobs["items"][number];
export type PublicVacancy = JsonResponse<"/api/v1/public/vacancies/{id}", "get">["vacancy"];
/** A verified company's public page, /c/$slug (HIRING_PLAN.md H11). */
export type PublicCompany = JsonResponse<"/api/v1/public/companies/{slug}", "get">["company"];
export type AuthConfig = JsonResponse<"/api/v1/auth/config", "get">;
export type AssistantView = JsonResponse<"/api/v1/assistant", "get">;
export type AssistantLevel = AssistantView["channels"][number]["effective"];
export type AssistantChannel = AssistantView["channels"][number];
export type Session = JsonResponse<"/api/v1/auth/me/sessions", "get">["items"][number];
export type NotificationsView = JsonResponse<"/api/v1/notifications", "get">;
export type NotificationItem = NotificationsView["items"][number];
export type Profile = JsonResponse<"/api/v1/profile", "get">;
export type Fact = Profile["facts"][number];
export type FactKind = Fact["kind"];
export type CvDocument = Profile["documents"][number];
export type Preferences = Profile["preferences"];
export type Connections = JsonResponse<"/api/v1/connections", "get">;
export type TodayView = JsonResponse<"/api/v1/today", "get">;
export type FeedView = JsonResponse<"/api/v1/feed", "get">;
export type CatalogueRefresh = JsonResponse<"/api/v1/feed/refresh", "get">;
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
export type Interview = JsonResponse<"/api/v1/interviews/{id}", "get">["interview"];
export type InterviewPrep = NonNullable<Interview["prep"]>;
export type PracticeQuestion = InterviewPrep["questions"][number];
export type PracticeFeedback = JsonResponse<"/api/v1/interviews/{id}/practice", "post">["feedback"];
export type Answers = JsonResponse<"/api/v1/profile/answers", "get">;
export type CvReview = JsonResponse<"/api/v1/profile/review", "get">;
export type WeeklyReport = JsonResponse<"/api/v1/reports/weekly", "get">;
export type SkillGaps = JsonResponse<"/api/v1/insights/skill-gaps", "get">;
