import { queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import { retryDatabaseWake } from "@/features/landing/queries";

/** The public page of an employer's vacancy (EMPLOYER_ADMIN_PLAN.md M7), readable signed out. */
export function publicVacancyQueryOptions(vacancyId: string) {
  return queryOptions({
    queryKey: ["public-vacancy", vacancyId],
    queryFn: ({ signal }) => unwrap(api.GET("/api/v1/public/vacancies/{id}", { params: { path: { id: vacancyId } }, signal })),
    staleTime: 60_000,
    retry: (count: number, error: Error) => retryDatabaseWake(count, error),
    retryDelay: 1000,
    refetchOnWindowFocus: false,
  });
}

/** Where "Apply" leads: the candidate's own page of this vacancy, through sign-in when needed (`next` survives). */
export const applyPath = (vacancyId: string) => `/jobs/${vacancyId}`;
