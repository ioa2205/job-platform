import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { QueryState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import { membersQueryOptions, useChangeRole, useCreateInvite, useRemoveMember } from "./queries";
import { chooseCompany } from "./selection";
import { ROLES } from "./teamwork";
import type { Company, CompanyRole, Member } from "./types";

const quiet = "min-h-11 cursor-pointer rounded-full px-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink disabled:opacity-50";

function MemberRow({
  member,
  company,
  me,
  canManage,
  soleOwner,
}: {
  member: Member;
  company: Company;
  me: string;
  canManage: boolean;
  soleOwner: boolean;
}) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const remove = useRemoveMember(company.id);
  const role = useChangeRole(company.id);
  const self = member.userId === me;
  const name = member.displayName || t("employer.team.noName");
  const roleId = useId();

  function confirmRemove() {
    remove.mutate(member.userId, {
      onSuccess: () => {
        setConfirming(false);
        if (self) {
          chooseCompany(null);
          announce(t("employer.team.left", { company: company.name }));
          void navigate({ to: "/employer", replace: true });
        } else announce(t("employer.team.removed", { name }));
      },
    });
  }

  const error = remove.error ?? role.error;
  return (
    <li className="py-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold wrap-anywhere">
            {name}
            {self && <span className="font-normal text-ink-3"> · {t("employer.team.you")}</span>}
          </p>
          <p className="mt-1 text-sm text-ink-3">
            {t(`employer.roles.${member.role}`)} ·{" "}
            {t("employer.team.joined", { date: formatDate(new Date(member.joinedAt), locale, { day: "numeric", month: "long" }) })}
          </p>
        </div>
        {!confirming && (
          <div className="flex flex-wrap items-center gap-x-3">
            {canManage && !self && !(member.role === "owner" && soleOwner) && (
              <>
                <label htmlFor={roleId} className="sr-only">
                  {t("teamwork.roleLabel", { name })}
                </label>
                <select
                  id={roleId}
                  value={member.role}
                  disabled={role.isPending}
                  onChange={(event) => {
                    const next = event.target.value as CompanyRole;
                    role.mutate(
                      { userId: member.userId, role: next },
                      { onSuccess: () => announce(t("teamwork.roleSaved", { name, role: t(`employer.roles.${next}`) })) },
                    );
                  }}
                  className="min-h-11 cursor-pointer rounded-full bg-canvas px-4 text-[0.9375rem] font-semibold text-ink"
                >
                  {ROLES.map((value) => (
                    <option key={value} value={value}>
                      {t(`employer.roles.${value}`)}
                    </option>
                  ))}
                </select>
              </>
            )}
            {(self || canManage) && !(member.role === "owner" && soleOwner) && (
              <button type="button" className={cn(quiet, "text-apricot-deep hover:text-apricot-ink")} onClick={() => setConfirming(true)}>
                {self ? t("employer.team.leave") : t("employer.team.remove")}
              </button>
            )}
          </div>
        )}
      </div>
      {confirming && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-panel bg-apricot-soft px-4 py-3">
          <p className="min-w-0 flex-1 text-[0.9375rem] text-apricot-ink">
            {self ? t("employer.team.confirmLeave", { company: company.name }) : t("employer.team.confirmRemove", { name })}
          </p>
          <Button size="sm" busy={remove.isPending} onClick={confirmRemove}>
            {t("employer.team.confirm")}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>
            {t("employer.team.cancel")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[0.9375rem] text-danger">
          {errorMessage(i18n, error)}
        </p>
      )}
    </li>
  );
}

function Invite({ company }: { company: Company }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const id = useId();
  const [role, setRole] = useState<CompanyRole>("recruiter");
  const invite = useCreateInvite(company.id);
  const link = invite.data;

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      announce(t("employer.team.copied"));
    } catch {
      (document.getElementById(`${id}-link`) as HTMLInputElement | null)?.select();
    }
  }

  return (
    <div className="rounded-card bg-surface p-5 sm:p-8">
      <h3 className="text-lg font-semibold">{t("employer.team.invite")}</h3>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.team.inviteLead")}</p>
      <fieldset className="mt-5 min-w-0">
        <legend className="mb-2 text-sm font-semibold">{t("employer.team.inviteRole")}</legend>
        <div className="flex flex-wrap gap-2">
          {(["recruiter", "interviewer", "owner"] as const).map((value) => (
            <label
              key={value}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 font-semibold has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)]",
                role === value ? "bg-ink text-white" : "bg-canvas text-ink-2",
              )}
            >
              <input
                type="radio"
                name={`${id}-role`}
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="sr-only"
              />
              {t(`employer.roles.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-sm leading-relaxed text-ink-3">{t(`teamwork.roleHelp.${role}`)}</p>
      <Button className="mt-5" busy={invite.isPending} onClick={() => invite.mutate(role)}>
        {t("employer.team.inviteCreate")}
      </Button>
      {invite.isError && (
        <p role="alert" className="mt-3 text-[0.9375rem] text-danger">
          {errorMessage(i18n, invite.error)}
        </p>
      )}
      {link && (
        <div className="mt-5 space-y-3 rounded-panel bg-lime-soft p-4">
          <p className="text-sm font-semibold text-lime-ink">
            {t("teamwork.inviteFor", { role: t(`employer.roles.${invite.variables ?? role}`) })}
          </p>
          <p className="text-[0.9375rem] text-lime-ink">
            {t("employer.team.inviteReady", {
              date: formatDate(new Date(link.expiresAt), locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }),
            })}
          </p>
          <label htmlFor={`${id}-link`} className="sr-only">
            {t("employer.team.inviteLink")}
          </label>
          <input
            id={`${id}-link`}
            readOnly
            value={link.url}
            onFocus={(e) => e.target.select()}
            className={cn(fieldClass, "bg-surface text-sm")}
          />
          <Button size="md" variant="secondary" onClick={() => void copy()}>
            {t("employer.team.copy")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Who works here, their roles, and invitations. Members are names and roles only, never contacts. */
export function Team({ company, me }: { company: Company; me: string }) {
  const { t } = useI18n();
  const members = useQuery(membersQueryOptions(company.id));
  const canManage = company.role === "owner" && !company.suspended;
  return (
    <section id="team" aria-labelledby="team-title" className="scroll-mt-24 space-y-4">
      <h2 id="team-title" className="text-xl font-semibold">
        {t("employer.team.title")}
      </h2>
      <p className="max-w-prose text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.team.lead")}</p>
      <dl className="grid gap-3 rounded-card bg-surface p-5 sm:p-6">
        {ROLES.map((value) => (
          <div key={value}>
            <dt className="font-semibold">{t(`employer.roles.${value}`)}</dt>
            <dd className="mt-0.5 text-[0.9375rem] leading-relaxed text-ink-2">{t(`teamwork.roleHelp.${value}`)}</dd>
          </div>
        ))}
      </dl>
      <QueryState query={members} loading={<Skeleton className="h-40" />}>
        {(items) => (
          <ul className="rounded-card bg-surface px-5 py-2 sm:px-8">
            {items.map((member) => (
              <MemberRow
                key={member.userId}
                member={member}
                company={company}
                me={me}
                canManage={canManage}
                soleOwner={items.filter((m) => m.role === "owner").length === 1}
              />
            ))}
          </ul>
        )}
      </QueryState>
      {canManage && <Invite company={company} />}
    </section>
  );
}
