import type { paths } from "@/api/schema";
import type { User } from "@/api/types";

type Json<P extends keyof paths, M extends keyof paths[P], S extends number = 200> = paths[P][M] extends {
  responses: { [K in S]: { content: { "application/json": infer T } } };
}
  ? T
  : never;

export type CompanySummary = User["companies"][number];
export type Company = Json<"/api/v1/employer/companies/{companyId}", "get">["company"];
export type Member = Json<"/api/v1/employer/companies/{companyId}/members", "get">["items"][number];
export type CompanyRole = Member["role"];
export type CompanyKind = Company["kind"];
export type CompanySize = NonNullable<Company["size"]>;
export type Verification = Company["verification"];
/** The language the assistant writes in for the team (HIRING_PLAN.md 3.6). */
export type WorkingLanguage = Company["workingLanguage"];
export type Workspace = User["homeWorkspace"];

export type CompanyProfileInput = {
  name: string;
  kind: CompanyKind;
  industry: string | null;
  size: CompanySize | null;
  city: string | null;
  about: string | null;
  website: string | null;
  telegram: string | null;
  phone: string | null;
  workingLanguage: WorkingLanguage;
};

export const COMPANY_KINDS = ["company", "agency", "individual"] as const satisfies readonly CompanyKind[];
export const WORKING_LANGUAGES = ["uz_latn", "uz_cyrl", "ru", "en"] as const satisfies readonly WorkingLanguage[];
export const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1000+"] as const satisfies readonly CompanySize[];
