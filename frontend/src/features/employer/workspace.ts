import { useMe } from "@/features/session/queries";
import { useSelectedCompany } from "./selection";

/** The signed-in person, their companies and the company the workspace shows. */
export function useWorkspace() {
  const me = useMe().data ?? null;
  const companies = me?.companies ?? [];
  const selected = useSelectedCompany(companies);
  return { me, companies, selected };
}
