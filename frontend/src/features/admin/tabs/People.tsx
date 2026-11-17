import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState } from "@/components/States";
import { Bars, ConfirmDialog, DataTable, Drawer, Panel, SectionNote } from "../components";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import {
  type DirectoryQueryParams,
  type UserDetailReport,
  type UserSuspensionReason,
  USER_SUSPENSION_REASONS,
  useDirectory,
  useSuspendUser,
  useUserDetail,
} from "../queries";
import { useAdminFormats } from "../useAdminFormats";

const ROLES = ["all", "candidate", "admin"] as const;
const STEPS = ["all", "cv", "facts", "preferences", "done"] as const;
const METHODS = ["all", "email", "telegram", "google", "phone"] as const;
const GMAILS = ["all", "active", "needs_reconnect", "none"] as const;
const PAUSED = ["all", "paused", "active"] as const;
const SORTS = ["joined", "lastSeen", "tokens", "cost"] as const;

export function PeopleTab({ timezone = "Asia/Tashkent" }: { timezone?: string }) {
  const { t, tCode, number, date, usd, authMethodLabel } = useAdminFormats(timezone);
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [role, setRole] = useState<NonNullable<DirectoryQueryParams["role"]>>("all");
  const [step, setStep] = useState<NonNullable<DirectoryQueryParams["step"]>>("all");
  const [method, setMethod] = useState<NonNullable<DirectoryQueryParams["method"]>>("all");
  const [gmail, setGmail] = useState<NonNullable<DirectoryQueryParams["gmail"]>>("all");
  const [paused, setPaused] = useState<NonNullable<DirectoryQueryParams["paused"]>>("all");
  const [sort, setSort] = useState<NonNullable<DirectoryQueryParams["sort"]>>("joined");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const hasCustomFilters = role !== "all" || step !== "all" || method !== "all" || gmail !== "all" || paused !== "all" || sort !== "joined";
  const query = useDirectory(hasCustomFilters ? { q, page, role, step, method, gmail, paused, sort } : { q, page });

  const updateFilter = <T,>(setter: (val: T) => void, val: T) => {
    setter(val);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft.trim());
          setPage(1);
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t("admin.search")}</span>
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("admin.search")}
            maxLength={100}
            className="h-12 w-full min-w-48 rounded-full bg-surface px-5 text-sm"
          />
        </label>
        <Button type="submit">{t("admin.searchButton")}</Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <FilterSelect
          label={t("admin.filterRole")}
          value={role}
          onChange={(v) => updateFilter(setRole, v as typeof role)}
          options={ROLES.map((v) => ({
            value: v,
            label: v === "all" ? t("admin.all") : t(v === "admin" ? "admin.adminRole" : "admin.candidate"),
          }))}
        />
        <FilterSelect
          label={t("admin.filterStep")}
          value={step}
          onChange={(v) => updateFilter(setStep, v as typeof step)}
          options={STEPS.map((v) => ({ value: v, label: v === "all" ? t("admin.all") : tCode("admin", v) }))}
        />
        <FilterSelect
          label={t("admin.filterMethod")}
          value={method}
          onChange={(v) => updateFilter(setMethod, v as typeof method)}
          options={METHODS.map((v) => ({ value: v, label: v === "all" ? t("admin.all") : authMethodLabel(v) }))}
        />
        <FilterSelect
          label={t("admin.filterGmail")}
          value={gmail}
          onChange={(v) => updateFilter(setGmail, v as typeof gmail)}
          options={GMAILS.map((v) => ({
            value: v,
            label:
              v === "all"
                ? t("admin.all")
                : v === "none"
                  ? t("admin.gmailNone")
                  : v === "active"
                    ? t("admin.gmailActive")
                    : t("admin.gmailReconnect"),
          }))}
        />
        <FilterSelect
          label={t("admin.filterPaused")}
          value={paused}
          onChange={(v) => updateFilter(setPaused, v as typeof paused)}
          options={PAUSED.map((v) => ({
            value: v,
            label: v === "all" ? t("admin.all") : v === "paused" ? t("admin.paused") : t("admin.enabled"),
          }))}
        />
        <FilterSelect
          label={t("admin.sortBy")}
          value={sort}
          onChange={(v) => updateFilter(setSort, v as typeof sort)}
          options={SORTS.map((v) => ({
            value: v,
            label:
              v === "joined"
                ? t("admin.sortJoined")
                : v === "lastSeen"
                  ? t("admin.sortLastSeen")
                  : v === "tokens"
                    ? t("admin.sortTokens")
                    : t("admin.sortCost"),
          }))}
        />
      </div>

      <QueryState query={query}>
        {(data) => (
          <>
            <Panel title={t("admin.people")} note={t("admin.pagination", { page: data.page, total: data.total })}>
              {data.items.length ? (
                <DataTable
                  label={t("admin.people")}
                  headers={[
                    t("admin.name"),
                    t("admin.role"),
                    t("admin.onboarding"),
                    t("admin.authMethods"),
                    t("admin.joined"),
                    t("admin.lastSeen"),
                    t("admin.lifetimeTokens"),
                    t("admin.lifetimeCost"),
                    t("admin.appsCount"),
                  ]}
                >
                  {data.items.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setSelectedUserId(user.id)}
                          className="cursor-pointer text-left font-medium underline decoration-ink/20 underline-offset-4 hover:decoration-ink"
                        >
                          {user.displayName ?? t("admin.unnamed")}
                        </button>
                        <p className="mt-1 text-xs break-all text-ink-3">
                          {user.email ?? (user.telegramUsername ? `@${user.telegramUsername}` : user.id)}
                        </p>
                      </td>
                      <td>
                        <span className="rounded-full bg-lime-soft px-2 py-1 text-xs text-lime-ink">
                          {t(user.role === "admin" ? "admin.adminRole" : "admin.candidate")}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        {tCode("admin", user.onboardingStep)}
                        {user.paused && <span className="mt-1 block text-xs text-apricot-ink">{t("admin.paused")}</span>}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {(["email", "telegram", "google", "phone"] as const)
                            .filter((m) => user.methods?.[m])
                            .map((m) => (
                              <span key={m} className="rounded-full bg-canvas px-2 py-0.5 text-[11px] text-ink-2">
                                {authMethodLabel(m)}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">{date(user.createdAt)}</td>
                      <td className="whitespace-nowrap">{date(user.lastSeenAt, true)}</td>
                      <td className="tabular-nums">{number(user.tokens)}</td>
                      <td className="whitespace-nowrap tabular-nums">{usd(user.costUsd ?? 0)}</td>
                      <td className="whitespace-nowrap tabular-nums">
                        {number(user.applications ?? 0)} / {number(user.matches ?? 0)}
                      </td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <EmptyState title={t("admin.noPeople")} body={t("admin.noPeopleBody")} />
              )}
            </Panel>
            <div className="flex items-center justify-between gap-3">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                {t("admin.previous")}
              </Button>
              <span className="text-xs text-ink-3">{t("admin.pagination", { page: data.page, total: data.total })}</span>
              <Button variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>
                {t("admin.next")}
              </Button>
            </div>
          </>
        )}
      </QueryState>

      <UserDetailDrawer userId={selectedUserId} timezone={timezone} onClose={() => setSelectedUserId(null)} />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="block rounded-tile bg-surface px-3.5 py-2 text-xs">
      <span className="block text-ink-3">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full bg-transparent text-sm font-medium text-ink outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function UserDetailDrawer({ userId, timezone, onClose }: { userId: string | null; timezone: string; onClose: () => void }) {
  const { t } = useAdminFormats(timezone);
  const detailQuery = useUserDetail(userId);
  const [copied, setCopied] = useState(false);

  const copyId = async (id: string) => {
    try {
      await navigator.clipboard?.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in unprivileged frames; ignore cleanly.
    }
  };

  return (
    <Drawer
      open={Boolean(userId)}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
      title={detailQuery.data?.account.displayName ?? t("admin.userDetailTitle")}
      subtitle={detailQuery.data?.account.email ?? detailQuery.data?.account.id ?? userId ?? undefined}
    >
      {userId && (
        <QueryState query={detailQuery}>
          {(detail) => <UserDetailBody detail={detail} timezone={timezone} copied={copied} onCopy={() => void copyId(detail.account.id)} />}
        </QueryState>
      )}
    </Drawer>
  );
}

function UserDetailBody({
  detail,
  timezone,
  copied,
  onCopy,
}: {
  detail: UserDetailReport;
  timezone: string;
  copied: boolean;
  onCopy: () => void;
}) {
  const {
    t,
    tCode,
    number,
    date,
    usd,
    bytes,
    taskLabel,
    authMethodLabel,
    localeLabel,
    cityLabel,
    salaryFloorText,
    deviceLabel,
    providerLabel,
    connectionStatusLabel,
    pageLabel,
    eventLabel,
  } = useAdminFormats(timezone);
  const a = detail.account;

  return (
    <div className="space-y-6 pb-4">
      <SectionNote tone="warn">{t("admin.auditNotice")}</SectionNote>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-surface p-4">
        <code className="text-xs break-all text-ink-2">{a.id}</code>
        <Button variant="secondary" onClick={onCopy}>
          <Icon name={copied ? "check" : "bookmark"} size={15} />
          {copied ? t("admin.copied") : t("admin.copyId")}
        </Button>
      </div>

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.userDetailTitle")}</h3>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-ink-3">{t("admin.emailLabel")}</dt>
            <dd className="break-all">{a.email ?? t("admin.none")}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-3">Telegram</dt>
            <dd>{a.telegramUsername ? `@${a.telegramUsername}` : t("admin.none")}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-3">{t("admin.maskedPhone")}</dt>
            <dd className="tabular-nums">{a.phoneMasked ?? t("admin.none")}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-3">{t("admin.locale")}</dt>
            <dd>{localeLabel(a.locale)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-3">{t("admin.onboarding")}</dt>
            <dd>{tCode("admin", a.onboardingStep)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-3">{t("admin.lastSeen")}</dt>
            <dd>{date(a.lastSeenAt, true)}</dd>
          </div>
        </dl>
        <div className="mt-4">
          <p className="text-xs text-ink-3">{t("admin.linkedMethods")}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(["password", "telegram", "google", "phone"] as const).map((m) => (
              <span
                key={m}
                className={
                  a.methods[m]
                    ? "rounded-full bg-lime-soft px-2.5 py-0.5 text-xs font-medium text-lime-ink"
                    : "rounded-full bg-canvas px-2.5 py-0.5 text-xs text-ink-3"
                }
              >
                {authMethodLabel(m)}
              </span>
            ))}
          </div>
        </div>
      </section>

      <AccountSuspension account={a} />

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.aiBudgetToday")}</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <p className="text-xs text-ink-3">{t("admin.lifetimeAi")}</p>
            <p className="mt-1 font-semibold tabular-nums">{usd(detail.ai.lifetime.estimatedCostUsd)}</p>
            <p className="text-xs text-ink-3">
              {number(detail.ai.lifetime.calls)} {t("admin.calls")}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-3">{t("admin.last30dAi")}</p>
            <p className="mt-1 font-semibold tabular-nums">{usd(detail.ai.last30d.estimatedCostUsd)}</p>
            <p className="text-xs text-ink-3">
              {number(detail.ai.last30d.calls)} {t("admin.calls")}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-3">{detail.ai.budgetToday.day}</p>
            <p className="mt-1 font-semibold tabular-nums">
              {usd(detail.ai.budgetToday.chargedUsd)} / {usd(detail.ai.budgetToday.limitUsd)}
            </p>
            <p className="text-xs text-ink-3">
              {t("admin.reserved")}: {usd(detail.ai.budgetToday.reservedUsd)}
            </p>
          </div>
        </div>
        {detail.ai.byTask.length > 0 && (
          <div className="mt-4">
            <DataTable label={t("admin.task")} headers={[t("admin.task"), t("admin.calls"), t("admin.cost")]}>
              {detail.ai.byTask.map((row) => (
                <tr key={row.task}>
                  <td>{taskLabel(row.task)}</td>
                  <td className="tabular-nums">{number(row.calls)}</td>
                  <td className="tabular-nums">{usd(row.estimatedCostUsd)}</td>
                </tr>
              ))}
            </DataTable>
          </div>
        )}
      </section>

      <section className="rounded-panel bg-surface p-5">
        <h3 className="text-sm font-semibold">{t("admin.profileSummaryTitle")}</h3>
        <p className="mt-2 text-sm text-ink-2">
          {t("admin.documentsSummary")}: {number(detail.profile.documents.total)} ({bytes(detail.profile.documents.bytes)}) ·{" "}
          {t("admin.answersCount")}: {number(detail.profile.answersCount)}
        </p>
        <p className="mt-2 text-sm text-ink-2">
          {t("admin.matchesCount")}: {number(detail.matches.total)} · {t("admin.appsCount")}: {number(detail.applications.total)} ·{" "}
          {t("admin.interviews")}: {number(detail.interviews.total)}
        </p>
        {detail.preferences && (
          <dl className="mt-3 grid gap-2 text-xs text-ink-2 sm:grid-cols-2">
            <div>
              <dt className="text-ink-3">{t("admin.targetRoles")}</dt>
              <dd>{detail.preferences.targetRoles.join(", ") || t("admin.none")}</dd>
            </div>
            <div>
              <dt className="text-ink-3">{t("admin.locations")}</dt>
              <dd>{detail.preferences.locations.length ? detail.preferences.locations.map(cityLabel).join(", ") : t("admin.none")}</dd>
            </div>
            <div>
              <dt className="text-ink-3">{t("admin.salaryFloor")}</dt>
              <dd>
                {detail.preferences.salaryMin !== null
                  ? salaryFloorText(detail.preferences.salaryMin, detail.preferences.salaryCurrency, detail.preferences.salaryPeriod)
                  : t("admin.none")}
              </dd>
            </div>
            <div>
              <dt className="text-ink-3">{t("admin.instantAlerts")}</dt>
              <dd>
                {detail.preferences.instantAlerts ? t("admin.yes") : t("admin.no")} ({t("admin.digestHour")}:{" "}
                {detail.preferences.digestHour ?? t("admin.none")})
              </dd>
            </div>
          </dl>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Panel title={t("admin.sessionsTitle")}>
          {detail.sessions.length ? (
            <ul className="space-y-2 text-xs">
              {detail.sessions.slice(0, 8).map((s) => (
                <li key={s.id} className="rounded-tile bg-canvas p-2.5">
                  <p className="font-medium">{deviceLabel(s.device)}</p>
                  <p className="text-ink-3">
                    {authMethodLabel(s.method)} · {date(s.lastUsedAt, true)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">{t("admin.none")}</p>
          )}
        </Panel>

        <Panel title={t("admin.connectionsTitle")}>
          {detail.connections.length ? (
            <ul className="space-y-2 text-xs">
              {detail.connections.map((c) => (
                <li key={`${c.provider}:${c.accountEmail}`} className="rounded-tile bg-canvas p-2.5">
                  <p className="font-medium">
                    {providerLabel(c.provider)} · {connectionStatusLabel(c.status)}
                  </p>
                  <p className="break-all text-ink-3">{c.accountEmail}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">{t("admin.none")}</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Panel title={t("admin.pageViews90d")}>
          <Bars items={detail.pageViews90d} label={pageLabel} />
        </Panel>
        <Panel title={t("admin.recentEventsTitle")}>
          {detail.recentEvents.length ? (
            <ul className="space-y-1.5 text-xs">
              {detail.recentEvents.slice(0, 12).map((e) => (
                <li key={e.id} className="flex justify-between gap-2">
                  <span title={e.type}>{eventLabel(e.type)}</span>
                  <span className="shrink-0 text-ink-3">{date(e.at, true)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">{t("admin.none")}</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

/** Suspend or restore the account (EMPLOYER_ADMIN_PLAN.md M4). Admin accounts cannot be suspended. */
function AccountSuspension({ account: a }: { account: UserDetailReport["account"] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const suspend = useSuspendUser();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<UserSuspensionReason | "">("");
  const reasonId = useId();
  const suspended = a.status === "suspended";
  const close = () => {
    setOpen(false);
    setReason("");
    suspend.reset();
  };
  return (
    <section className={`rounded-panel p-5 ${suspended ? "bg-danger-soft" : "bg-surface"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{t("admin.userStatus")}</h3>
          <p className={`mt-1 text-sm ${suspended ? "font-semibold text-danger" : "text-ink-2"}`}>
            {t(suspended ? "admin.userSuspended" : "admin.userActive")}
            {suspended && a.suspendedReason ? ` · ${i18n.tCode("admin", `user_reason_${a.suspendedReason}`) ?? a.suspendedReason}` : ""}
          </p>
        </div>
        {a.role === "admin" ? (
          <p className="text-xs text-ink-3">{t("admin.userAdminNote")}</p>
        ) : (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {t(suspended ? "admin.userRestore" : "admin.userSuspend")}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => !next && !suspend.isPending && close()}
        title={t(suspended ? "admin.userRestoreTitle" : "admin.userSuspendTitle")}
        description={t(suspended ? "admin.userRestoreBody" : "admin.userSuspendBody")}
        confirmLabel={t(suspended ? "admin.userRestore" : "admin.userSuspend")}
        busy={suspend.isPending}
        confirmDisabled={!suspended && !reason}
        error={suspend.error ? errorMessage(i18n, suspend.error) : null}
        onConfirm={() =>
          suspend.mutate(
            { id: a.id, body: suspended ? { suspended: false } : { suspended: true, reason: reason as UserSuspensionReason } },
            { onSuccess: close },
          )
        }
      >
        {!suspended && (
          <label htmlFor={reasonId} className="block text-sm">
            <span className="font-medium">{t("admin.empReason")}</span>
            <select
              id={reasonId}
              value={reason}
              onChange={(e) => setReason(e.target.value as UserSuspensionReason)}
              className="mt-1 w-full rounded-tile bg-canvas px-3 py-2.5 text-sm font-medium text-ink"
              required
            >
              <option value="" disabled>
                {t("admin.empChooseReason")}
              </option>
              {USER_SUSPENSION_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`admin.user_reason_${r}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </ConfirmDialog>
    </section>
  );
}
