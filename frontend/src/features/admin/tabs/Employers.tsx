import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { EmptyState, QueryState } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { errorMessage } from "@/lib/errorMessage";
import { ConfirmDialog, DataTable, Drawer, Pager, Panel, SectionNote, Stat } from "../components";
import {
  HEALTH_SORTS,
  type HealthSort,
  REFUSAL_REASONS,
  SUSPENSION_REASONS,
  type AdminCompaniesQuery,
  type AdminCompany,
  type AdminCompanyDetail,
  type RefusalReason,
  type SuspensionReason,
  useAdminCompanies,
  useAdminCompany,
  useDecideCompany,
  useRemoveCompanyImage,
  useSetCompanySlug,
  useEmployerSummary,
  useSuspendCompany,
  useUnclaimVacancy,
} from "../queries";
import { useAdminFormats } from "../useAdminFormats";
import { LimitsSection, Signals, VerificationHelper } from "./EmployerSafety";

type Target = { id: string; name: string };
type Action = { kind: "approve" | "refuse" | "unverify" | "restore"; company: Target } | { kind: "suspend"; company: Target };

const VERIFICATIONS = ["all", "pending", "verified", "unverified", "rejected"] as const;
const SUSPENSIONS = ["all", "true", "false"] as const;

const stateTone: Record<AdminCompany["verification"], string> = {
  verified: "bg-lime-soft text-lime-ink",
  pending: "bg-apricot-soft text-apricot-ink",
  unverified: "bg-canvas text-ink-2",
  rejected: "bg-canvas text-ink-2",
};

function StateTag({ company }: { company: Pick<AdminCompany, "verification" | "suspended"> }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap gap-1">
      <span className={cn("rounded-full px-2 py-1 text-xs whitespace-nowrap", stateTone[company.verification])}>
        {t(`admin.emp_state_${company.verification}`)}
      </span>
      {company.suspended && (
        <span className="rounded-full bg-danger-soft px-2 py-1 text-xs whitespace-nowrap text-danger">{t("admin.empSuspendedTag")}</span>
      )}
    </span>
  );
}

const selectClass = "mt-1 w-full rounded-tile bg-canvas px-3 py-2.5 text-sm font-medium text-ink";

/** One dialog for every decision: the reason select and the note appear only where the action needs them. */
function ActionDialog({ action, onClose }: { action: Action | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const decide = useDecideCompany();
  const suspend = useSuspendCompany();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const busy = decide.isPending || suspend.isPending;
  const error = decide.error ?? suspend.error;

  const close = () => {
    setReason("");
    setNote("");
    decide.reset();
    suspend.reset();
    onClose();
  };

  if (!action) return null;
  const name = action.company.name;
  const copy = {
    approve: { title: t("admin.empApproveTitle", { company: name }), body: t("admin.empApproveBody"), label: t("admin.empApprove") },
    refuse: { title: t("admin.empRefuseTitle", { company: name }), body: t("admin.empRefuseBody"), label: t("admin.empRefuse") },
    unverify: { title: t("admin.empUnverifyTitle", { company: name }), body: t("admin.empUnverifyBody"), label: t("admin.empUnverify") },
    suspend: { title: t("admin.empSuspendTitle", { company: name }), body: t("admin.empSuspendBody"), label: t("admin.empSuspend") },
    restore: { title: t("admin.empRestoreTitle", { company: name }), body: t("admin.empRestoreBody"), label: t("admin.empRestore") },
  }[action.kind];
  const needsReason = action.kind === "refuse" || action.kind === "suspend";
  const reasons = action.kind === "refuse" ? REFUSAL_REASONS : SUSPENSION_REASONS;
  const withNote = action.kind === "approve" || action.kind === "refuse" || action.kind === "unverify";

  const confirm = () => {
    const id = action.company.id;
    const trimmed = note.trim() || undefined;
    const done = { onSuccess: close };
    switch (action.kind) {
      case "approve":
        return decide.mutate({ id, body: { decision: "verified", note: trimmed } }, done);
      case "unverify":
        return decide.mutate({ id, body: { decision: "unverified", note: trimmed } }, done);
      case "refuse":
        return decide.mutate({ id, body: { decision: "rejected", reason: reason as RefusalReason, note: trimmed } }, done);
      case "suspend":
        return suspend.mutate({ id, body: { suspended: true, reason: reason as SuspensionReason } }, done);
      case "restore":
        return suspend.mutate({ id, body: { suspended: false } }, done);
    }
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !busy && close()}
      title={copy.title}
      description={copy.body}
      confirmLabel={copy.label}
      busy={busy}
      confirmDisabled={needsReason && !reason}
      error={error ? errorMessage(i18n, error) : null}
      onConfirm={confirm}
    >
      {(needsReason || withNote) && (
        <>
          {needsReason && (
            <label className="block text-sm">
              <span className="font-medium">{t("admin.empReason")}</span>
              <select value={reason} onChange={(e) => setReason(e.target.value)} className={selectClass} required>
                <option value="" disabled>
                  {t("admin.empChooseReason")}
                </option>
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {t(action.kind === "refuse" ? `admin.emp_reason_${r as RefusalReason}` : `admin.emp_susp_${r as SuspensionReason}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {withNote && (
            <label className="block text-sm">
              <span className="font-medium">{t("admin.empNote")}</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                rows={2}
                className="mt-1 w-full rounded-tile bg-canvas px-3 py-2.5 text-sm leading-relaxed"
              />
              <span className="mt-1 block text-xs text-ink-3">{t("admin.empNoteHelp")}</span>
            </label>
          )}
        </>
      )}
    </ConfirmDialog>
  );
}

/** The verification queue on an apricot panel, oldest request first, like "Needs attention" on Overview. */
function Queue({ timezone, onAction, onOpen }: { timezone: string; onAction: (a: Action) => void; onOpen: (id: string) => void }) {
  const { t, date } = useAdminFormats(timezone);
  const query = useAdminCompanies({ verification: "pending", suspended: "false", page: 1 });
  // Apricot only while something waits; an empty queue is a quiet line, not an alert.
  const waiting = Boolean(query.data?.items.length);
  return (
    <section aria-labelledby="emp-queue" className={cn("rounded-card p-5 sm:p-6", waiting ? "bg-apricot-soft" : "bg-surface")}>
      <h2 id="emp-queue" className={cn("text-base font-semibold", waiting && "text-apricot-ink")}>
        {t("admin.empQueue")}
      </h2>
      {waiting && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-apricot-ink">{t("admin.empQueueBody")}</p>}
      <div className={waiting ? "mt-5" : "mt-2"}>
        <QueryState query={query}>
          {(data) =>
            data.items.length ? (
              <ul className="grid gap-3 xl:grid-cols-2">
                {data.items.map((c) => (
                  <li key={c.id} className="min-w-0 rounded-panel bg-surface p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpen(c.id)}
                        className="min-w-0 cursor-pointer text-left font-semibold break-words underline decoration-ink/20 underline-offset-4 hover:decoration-ink"
                      >
                        {c.name}
                      </button>
                      {c.request && (
                        <span className="text-xs text-ink-3">{t("admin.empRequested", { date: date(c.request.requestedAt, true) })}</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-ink-3">
                      {t(`admin.emp_kind_${c.kind}`)}
                      {c.city ? ` · ${c.city}` : ""}
                    </p>
                    {c.request && (
                      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                        <div className="min-w-0">
                          <dt className="text-xs text-ink-3">{t("admin.empLegalName")}</dt>
                          <dd className="break-words">{c.request.legalName}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-3">{t("admin.empStir")}</dt>
                          <dd className="tabular-nums">{c.request.stir}</dd>
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-xs text-ink-3">{t("admin.empProof")}</dt>
                          <dd className="leading-relaxed break-words whitespace-pre-wrap">{c.request.proof}</dd>
                        </div>
                      </dl>
                    )}
                    {c.duplicateStir && (
                      <p className="mt-3 rounded-tile bg-apricot-soft px-3 py-2 text-xs text-apricot-ink">{t("admin.empDuplicateStir")}</p>
                    )}
                    <div className="mt-4">
                      <VerificationHelper companyId={c.id} timezone={timezone} />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button onClick={() => onAction({ kind: "approve", company: c })}>{t("admin.empApprove")}</Button>
                      <Button variant="secondary" onClick={() => onAction({ kind: "refuse", company: c })}>
                        {t("admin.empRefuse")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">{t("admin.empQueueEmpty")}</p>
            )
          }
        </QueryState>
      </div>
    </section>
  );
}

type Unclaim = { vacancyId: string; title: string };

/** An admin reverses a claim (EMPLOYER_ADMIN_PLAN.md M8) with an internal reason, like a takedown. */
function UnclaimDialog({ target, onClose }: { target: Unclaim | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const unclaim = useUnclaimVacancy();
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const close = () => {
    setReason("");
    unclaim.reset();
    onClose();
  };
  if (!target) return null;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !unclaim.isPending && close()}
      title={t("admin.empUnclaimTitle", { title: target.title })}
      description={t("admin.empUnclaimBody")}
      confirmLabel={t("admin.empUnclaim")}
      busy={unclaim.isPending}
      confirmDisabled={!reason.trim()}
      error={unclaim.error ? errorMessage(i18n, unclaim.error) : null}
      onConfirm={() => unclaim.mutate({ vacancyId: target.vacancyId, reason: reason.trim() }, { onSuccess: close })}
    >
      <label htmlFor={reasonId} className="block text-sm font-medium">
        {t("admin.empUnclaimReason")}
      </label>
      <textarea
        id={reasonId}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={200}
        rows={2}
        required
        className={`${selectClass} resize-y`}
      />
    </ConfirmDialog>
  );
}

type ImageTarget = { companyId: string; company: string; photoId?: string; n?: number };

/** The address of the company's public page; admins only change it (HIRING_PLAN.md H11). */
function SlugForm({ companyId, slug }: { companyId: string; slug: string | null }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const save = useSetCompanySlug();
  const [value, setValue] = useState(slug ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    const next = value.trim().toLowerCase();
    if (!next || next === slug) return;
    save.mutate({ id: companyId, slug: next }, { onSuccess: (r) => (setValue(r.slug), announce(t("admin.empSlugSaved"))) });
  }
  return (
    <form onSubmit={submit} className="space-y-2" data-testid="admin-slug">
      <label htmlFor={id} className="block text-xs text-ink-3">
        {t("admin.empSlug")}
      </label>
      {slug === null && <p className="text-sm text-ink-3">{t("admin.empSlugNone")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-3">/c/</span>
        <input
          id={id}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={50}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={`${id}-help`}
          className={cn(selectClass, "mt-0 w-auto min-w-0 flex-1 basis-40")}
        />
        <Button type="submit" variant="secondary" busy={save.isPending} disabled={!value.trim() || value.trim().toLowerCase() === slug}>
          {t("admin.empSlugSave")}
        </Button>
      </div>
      <p id={`${id}-help`} className="text-xs text-ink-3">
        {t("admin.empSlugHelp")}
      </p>
      {save.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </form>
  );
}

function RemoveImageDialog({ target, onClose }: { target: ImageTarget | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const remove = useRemoveCompanyImage();
  const close = () => {
    remove.reset();
    onClose();
  };
  if (!target) return null;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !remove.isPending && close()}
      title={
        target.photoId
          ? t("admin.empRemovePhotoTitle", { n: target.n ?? 1, company: target.company })
          : t("admin.empRemoveLogoTitle", { company: target.company })
      }
      description={t("admin.empRemoveImageBody")}
      confirmLabel={t("admin.empRemoveImage")}
      busy={remove.isPending}
      error={remove.error ? errorMessage(i18n, remove.error) : null}
      onConfirm={() => remove.mutate({ id: target.companyId, photoId: target.photoId }, { onSuccess: close })}
    />
  );
}

const adminImage = (companyId: string, path: string, version: string) =>
  `${config.apiUrl}/api/v1/admin/companies/${companyId}/${path}?v=${encodeURIComponent(version)}`;

/** The health numbers (H13) of one company, as labelled pairs. */
function HealthSection({ health, timezone }: { health: AdminCompany["health"]; timezone: string }) {
  const { t } = useAdminFormats(timezone);
  const cells = useHealthCells(timezone)(health);
  return (
    <section aria-labelledby="emp-health" className="rounded-panel bg-surface p-5" data-testid="admin-health">
      <h3 id="emp-health" className="text-sm font-semibold">
        {t("admin.hlTitle")}
      </h3>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {cells.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-ink-3">{label}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-ink-3">{t("admin.hlNote")}</p>
    </section>
  );
}

/** Labels and formatted values of the health columns, in table order. */
function useHealthCells(timezone: string) {
  const { t, number, pct, usd, date } = useAdminFormats(timezone);
  return (h: AdminCompany["health"]): Array<[string, string]> => [
    [t("admin.hlAnswerRate"), h.answerRate === null ? "—" : pct(h.answerRate)],
    [t("admin.hlMedian"), h.medianDaysToAnswer === null ? "—" : number(h.medianDaysToAnswer)],
    [t("admin.hlWaiting"), number(h.waitingOver7d)],
    [t("admin.hlDownloads"), `${number(h.cvDownloads30d)} · ${number(h.exports30d)}`],
    [t("admin.hlAdded"), number(h.added30d)],
    [t("admin.hlReports"), number(h.reports30d)],
    [t("admin.hlAi"), usd(h.aiUsd30d)],
    [t("admin.hlLastActive"), h.lastActiveAt ? date(h.lastActiveAt) : t("admin.hlNever")],
  ];
}

function CompanyDetailBody({
  detail,
  timezone,
  onAction,
}: {
  detail: AdminCompanyDetail;
  timezone: string;
  onAction: (a: Action) => void;
}) {
  const { t, tCode, date, eventLabel, auditDetailEntries } = useAdminFormats(timezone);
  const [unclaim, setUnclaim] = useState<Unclaim | null>(null);
  const [image, setImage] = useState<ImageTarget | null>(null);
  const c = detail.company;
  const target = { id: c.id, name: c.name };
  // Postings by state (M3), translated; applications on the platform arrive in M5.
  const countEntries = [
    ...Object.entries(detail.postings).map(([key, n]) => [tCode("admin", `mod_status_${key}`), n] as const),
    ...Object.entries(detail.submissions),
  ];
  const profile: Array<[string, string | null]> = [
    [t("admin.empKindLabel"), t(`admin.emp_kind_${c.kind}`)],
    [t("admin.empLegalName"), c.legalName],
    [t("admin.empStir"), c.stir],
    [t("admin.empCity"), c.city],
    [t("employer.form.industry"), c.industry],
    [t("employer.form.size"), c.size],
    [t("employer.form.website"), c.website],
    [t("employer.form.telegram"), c.telegram],
    [t("employer.form.phone"), c.phone],
    [t("admin.empCreated"), date(c.createdAt)],
  ];

  return (
    <div className="space-y-6 pb-4">
      <SectionNote tone="warn">{t("admin.auditNotice")}</SectionNote>

      <section className="space-y-3 rounded-panel bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">{t("admin.empVerification")}</h3>
          <StateTag company={c} />
        </div>
        {c.verification === "verified" && c.verifiedAt && (
          <p className="text-sm text-ink-2">
            {c.verifiedByName
              ? t("admin.empVerifiedBy", { date: date(c.verifiedAt), name: c.verifiedByName })
              : t("admin.empVerifiedOn", { date: date(c.verifiedAt) })}
          </p>
        )}
        {c.verification === "rejected" && c.reviewReason && (
          <p className="text-sm text-ink-2">
            {t("admin.empReviewReason", { reason: tCode("admin", `emp_reason_${c.reviewReason}`) ?? c.reviewReason })}
          </p>
        )}
        {c.suspended && c.suspendedAt && (
          <p className="text-sm text-danger">
            {t("admin.empSuspendedSince", {
              date: date(c.suspendedAt),
              reason: (c.suspendedReason && tCode("admin", `emp_susp_${c.suspendedReason}`)) ?? t("admin.none"),
            })}
          </p>
        )}
        {c.request && (
          <div className="rounded-tile bg-canvas p-4 text-sm">
            <p className="text-xs font-semibold text-ink-3">
              {t("admin.empRequestTitle")} · {date(c.request.requestedAt, true)}
            </p>
            <p className="mt-2 break-words">
              {c.request.legalName} · <span className="tabular-nums">{c.request.stir}</span>
            </p>
            <p className="mt-1 leading-relaxed break-words whitespace-pre-wrap text-ink-2">{c.request.proof}</p>
          </div>
        )}
        {c.duplicateStir && (
          <p className="rounded-tile bg-apricot-soft px-3 py-2 text-xs text-apricot-ink">{t("admin.empDuplicateStir")}</p>
        )}
        {(c.request || c.verification === "pending") && <VerificationHelper companyId={c.id} timezone={timezone} />}
        <div className="flex flex-wrap gap-2 pt-1">
          {c.verification === "pending" && (
            <>
              <Button onClick={() => onAction({ kind: "approve", company: target })}>{t("admin.empApprove")}</Button>
              <Button variant="secondary" onClick={() => onAction({ kind: "refuse", company: target })}>
                {t("admin.empRefuse")}
              </Button>
            </>
          )}
          {(c.verification === "unverified" || c.verification === "rejected") && (
            <Button variant="secondary" onClick={() => onAction({ kind: "approve", company: target })}>
              {t("admin.empVerifyNow")}
            </Button>
          )}
          {c.verification === "verified" && (
            <Button variant="secondary" onClick={() => onAction({ kind: "unverify", company: target })}>
              {t("admin.empUnverify")}
            </Button>
          )}
          {c.suspended ? (
            <Button variant="secondary" onClick={() => onAction({ kind: "restore", company: target })}>
              {t("admin.empRestore")}
            </Button>
          ) : (
            <Button variant="secondary" className="text-danger" onClick={() => onAction({ kind: "suspend", company: target })}>
              {t("admin.empSuspend")}
            </Button>
          )}
        </div>
      </section>

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.empProfile")}</h3>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          {profile.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="break-words">{value ?? t("admin.none")}</dd>
            </div>
          ))}
        </dl>
        {c.about && <p className="mt-4 text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-2">{c.about}</p>}
      </section>

      <HealthSection health={c.health} timezone={timezone} />

      <LimitsSection companyId={c.id} timezone={timezone} />

      <section aria-labelledby="emp-images" className="space-y-4 rounded-panel bg-surface p-5" data-testid="admin-images">
        <div>
          <h3 id="emp-images" className="text-sm font-semibold">
            {t("admin.empImages")}
          </h3>
          <p className="mt-1 text-xs text-ink-3">{t("admin.empImagesBody")}</p>
        </div>
        <SlugForm key={c.slug ?? "none"} companyId={c.id} slug={c.slug} />
        {c.images.logo || c.images.photos.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {c.images.logo && (
              <li className="min-w-0">
                <img
                  src={adminImage(c.id, "logo", c.images.logo.version)}
                  crossOrigin="use-credentials"
                  alt={t("admin.empLogo")}
                  className="aspect-square w-full rounded-tile bg-canvas object-contain"
                />
                <Button
                  variant="quiet"
                  className="mt-1 min-h-11 text-danger"
                  onClick={() => setImage({ companyId: c.id, company: c.name })}
                >
                  {t("admin.empRemoveImage")}
                  <span className="sr-only"> {t("admin.empLogo")}</span>
                </Button>
              </li>
            )}
            {c.images.photos.map((photo, index) => (
              <li key={photo.id} className="min-w-0">
                <img
                  src={adminImage(c.id, `photos/${photo.id}`, photo.version)}
                  crossOrigin="use-credentials"
                  alt={t("admin.empPhoto", { n: index + 1 })}
                  className="aspect-square w-full rounded-tile bg-canvas object-cover"
                />
                <Button
                  variant="quiet"
                  className="mt-1 min-h-11 text-danger"
                  onClick={() => setImage({ companyId: c.id, company: c.name, photoId: photo.id, n: index + 1 })}
                >
                  {t("admin.empRemoveImage")}
                  <span className="sr-only"> {t("admin.empPhoto", { n: index + 1 })}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">{t("admin.empImagesEmpty")}</p>
        )}
      </section>

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.empMembersTitle")}</h3>
        <ul className="mt-3 space-y-3 text-sm">
          {detail.members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{m.displayName ?? t("admin.unnamed")}</span>
                <span className="text-ink-3"> · {t(`admin.emp_role_${m.role}`)}</span>
              </span>
              <span className="text-xs text-ink-3">
                {[m.phoneMasked, m.telegramUsername ? `@${m.telegramUsername}` : null, date(m.joinedAt)].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.empCounts")}</h3>
        {countEntries.length ? (
          <ul className="mt-3 flex flex-wrap gap-2 text-xs">
            {countEntries.map(([key, n]) => (
              <li key={key} className="rounded-full bg-canvas px-3 py-1">
                {key}: {n}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-3">{t("admin.empCountsEmpty")}</p>
        )}
      </section>

      <section aria-labelledby="emp-claims" className="rounded-panel bg-surface p-5">
        <h3 id="emp-claims" className="text-sm font-semibold">
          {t("admin.empClaimsTitle")}
        </h3>
        <p className="mt-1 text-xs text-ink-3">{t("admin.empClaimsBody")}</p>
        {detail.claims.length ? (
          <ul className="mt-3 space-y-4 text-sm">
            {detail.claims.map((claim) => (
              <li key={claim.postingId} className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{claim.title}</p>
                  <p className="mt-0.5 text-xs text-ink-3">
                    {[
                      t("admin.empClaimProof", { proof: tCode("admin", `emp_proof_${claim.proof}`) ?? claim.proof }),
                      t("admin.empClaimBy", { name: claim.claimedByName ?? t("admin.unnamed"), date: date(claim.claimedAt) }),
                      tCode("admin", `mod_status_${claim.postingStatus}`) ?? claim.postingStatus,
                    ].join(" · ")}
                  </p>
                  {claim.unclaimedAt && (
                    <p className="mt-0.5 text-xs text-ink-3">{t("admin.empClaimUnclaimed", { date: date(claim.unclaimedAt) })}</p>
                  )}
                  <p className="font-mono mt-0.5 text-xs break-all text-ink-3">{claim.vacancyId}</p>
                </div>
                {!claim.unclaimedAt && (
                  <Button variant="secondary" onClick={() => setUnclaim({ vacancyId: claim.vacancyId, title: claim.title })}>
                    {t("admin.empUnclaim")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-3">{t("admin.empClaimsEmpty")}</p>
        )}
      </section>

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.empHistory")}</h3>
        {detail.history.length ? (
          <ol className="mt-3 space-y-3 text-sm">
            {detail.history.map((e) => {
              const details = auditDetailEntries(e.details);
              return (
                <li key={e.id} className="min-w-0">
                  <p>
                    <span className="font-medium">{eventLabel(e.type)}</span>
                    <span className="text-ink-3">
                      {" "}
                      · {e.actorName ?? t("admin.unnamed")} · {date(e.at, true)}
                    </span>
                  </p>
                  {details.length > 0 && <p className="mt-0.5 text-xs text-ink-3">{details.map((d) => d.text).join(" · ")}</p>}
                  {e.note && <p className="mt-1 text-xs break-words text-ink-2">“{e.note}”</p>}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-ink-3">{t("admin.empHistoryEmpty")}</p>
        )}
      </section>
      <UnclaimDialog target={unclaim} onClose={() => setUnclaim(null)} />
      <RemoveImageDialog target={image} onClose={() => setImage(null)} />
    </div>
  );
}

function CompanyDrawer({
  id,
  timezone,
  onClose,
  onAction,
}: {
  id: string | null;
  timezone: string;
  onClose: () => void;
  onAction: (a: Action) => void;
}) {
  const { t } = useAdminFormats(timezone);
  const query = useAdminCompany(id);
  return (
    <Drawer
      open={Boolean(id)}
      onOpenChange={(open) => !open && onClose()}
      title={query.data?.company.name ?? t("admin.employers")}
      subtitle={query.data?.company.id ?? id ?? undefined}
    >
      {id && (
        <QueryState query={query}>{(detail) => <CompanyDetailBody detail={detail} timezone={timezone} onAction={onAction} />}</QueryState>
      )}
    </Drawer>
  );
}

/** The employer side in numbers for the chosen period (M7): no company or candidate is named. */
function Summary({ days, timezone }: { days: number; timezone: string }) {
  const { t, number, pct } = useAdminFormats(timezone);
  const query = useEmployerSummary(days);
  return (
    <QueryState query={query}>
      {(s) => (
        <section aria-label={t("admin.empSummaryTitle", { days })} className="space-y-3">
          <h2 className="text-sm font-medium text-ink-2">{t("admin.empSummaryTitle", { days })}</h2>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
            <Stat
              label={t("admin.empStatCompanies")}
              value={number(s.companies.unverified + s.companies.pending + s.companies.verified + s.companies.rejected)}
              note={t("admin.empStatCompaniesNote", { verified: number(s.companies.verified), pending: number(s.companies.pending) })}
              accent
            />
            <Stat label={t("admin.empStatLive")} value={number(s.liveDirectPostings)} note={t("admin.empStatLiveNote")} />
            <Stat label={t("admin.empStatApplications")} value={number(s.platformApplications)} note={t("admin.empStatApplicationsNote")} />
            <Stat label={t("admin.empStatAnswered")} value={pct(s.answeredWithin7d)} note={t("admin.empStatAnsweredNote")} />
            <Stat
              label={t("admin.empStatMedian")}
              value={s.medianDaysToFirstAction === null ? "—" : number(s.medianDaysToFirstAction)}
              note={t("admin.empStatMedianNote")}
            />
          </div>
        </section>
      )}
    </QueryState>
  );
}

export function EmployersTab({ timezone = "Asia/Tashkent", days = 30 }: { timezone?: string; days?: number }) {
  const { t, number, date } = useAdminFormats(timezone);
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [verification, setVerification] = useState<(typeof VERIFICATIONS)[number]>("all");
  const [suspended, setSuspended] = useState<(typeof SUSPENSIONS)[number]>("all");
  const [sort, setSort] = useState<HealthSort | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const healthCells = useHealthCells(timezone);
  const [action, setAction] = useState<Action | null>(null);

  const query: AdminCompaniesQuery = {
    q,
    page,
    ...(verification === "all" ? {} : { verification }),
    ...(suspended === "all" ? {} : { suspended }),
    ...(sort ? { sort } : {}),
  };
  const list = useAdminCompanies(query);
  const filtered = q !== "" || verification !== "all" || suspended !== "all";

  return (
    <div className="space-y-6">
      <Queue timezone={timezone} onAction={setAction} onOpen={setOpenId} />
      <Signals timezone={timezone} onOpen={setOpenId} onSuspend={(company) => setAction({ kind: "suspend", company })} />
      <Summary days={days} timezone={timezone} />

      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft.trim());
          setPage(1);
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t("admin.empSearch")}</span>
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("admin.empSearch")}
            maxLength={100}
            className="h-12 w-full min-w-48 rounded-full bg-surface px-5 text-sm"
          />
        </label>
        <Button type="submit">{t("admin.searchButton")}</Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block rounded-tile bg-surface px-3.5 py-2 text-xs">
          <span className="block text-ink-3">{t("admin.empFilterVerification")}</span>
          <select
            value={verification}
            onChange={(e) => {
              setVerification(e.target.value as typeof verification);
              setPage(1);
            }}
            className="mt-1 w-full bg-transparent text-sm font-medium text-ink outline-none"
          >
            {VERIFICATIONS.map((v) => (
              <option key={v} value={v}>
                {v === "all" ? t("admin.all") : t(`admin.emp_state_${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block rounded-tile bg-surface px-3.5 py-2 text-xs">
          <span className="block text-ink-3">{t("admin.empFilterSuspended")}</span>
          <select
            value={suspended}
            onChange={(e) => {
              setSuspended(e.target.value as typeof suspended);
              setPage(1);
            }}
            className="mt-1 w-full bg-transparent text-sm font-medium text-ink outline-none"
          >
            {SUSPENSIONS.map((v) => (
              <option key={v} value={v}>
                {v === "all" ? t("admin.all") : v === "true" ? t("admin.empSuspendedOnly") : t("admin.empActiveOnly")}
              </option>
            ))}
          </select>
        </label>
        <label className="block rounded-tile bg-surface px-3.5 py-2 text-xs">
          <span className="block text-ink-3">{t("admin.hlSort")}</span>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as HealthSort | "");
              setPage(1);
            }}
            className="mt-1 w-full bg-transparent text-sm font-medium text-ink outline-none"
          >
            <option value="">{t("admin.hlSortDefault")}</option>
            {HEALTH_SORTS.map((v) => (
              <option key={v} value={v}>
                {t(`admin.hlSort_${v}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <QueryState query={list}>
        {(data) => (
          <>
            <Panel
              title={t("admin.empDirectory")}
              note={`${t("admin.empPagination", { page: data.page, total: data.total })} · ${t("admin.hlNote")}`}
            >
              {data.items.length ? (
                <DataTable
                  label={t("admin.empDirectory")}
                  headers={[
                    t("admin.empName"),
                    t("admin.empState"),
                    t("admin.empLivePostings"),
                    t("admin.hlAnswerRate"),
                    t("admin.hlMedian"),
                    t("admin.hlWaiting"),
                    t("admin.hlDownloads"),
                    t("admin.hlAdded"),
                    t("admin.hlReports"),
                    t("admin.hlAi"),
                    t("admin.hlLastActive"),
                  ]}
                >
                  {data.items.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setOpenId(c.id)}
                          className="cursor-pointer text-left font-medium break-words underline decoration-ink/20 underline-offset-4 hover:decoration-ink"
                        >
                          {c.name}
                        </button>
                        <p className="mt-1 text-xs text-ink-3">
                          {t(`admin.emp_kind_${c.kind}`)}
                          {c.city ? ` · ${c.city}` : ""} · {t("admin.empMembers")}: {number(c.membersCount)} · {date(c.createdAt)}
                        </p>
                      </td>
                      <td>
                        <StateTag company={c} />
                        {c.duplicateStir && <p className="mt-1 text-xs text-apricot-ink">{t("admin.empStir")} ⚠</p>}
                      </td>
                      <td className="tabular-nums">{number(c.livePostings)}</td>
                      {healthCells(c.health).map(([label, value], i) => (
                        <td key={label} className={cn("tabular-nums", i === 7 ? "whitespace-nowrap" : undefined)}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </DataTable>
              ) : filtered ? (
                <EmptyState title={t("admin.empNoMatches")} />
              ) : (
                <EmptyState title={t("admin.empNoCompanies")} body={t("admin.empNoCompaniesBody")} />
              )}
            </Panel>
            <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </QueryState>

      <CompanyDrawer id={openId} timezone={timezone} onClose={() => setOpenId(null)} onAction={setAction} />
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </div>
  );
}
