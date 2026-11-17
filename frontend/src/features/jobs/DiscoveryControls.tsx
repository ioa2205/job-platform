import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { api, unwrap } from "@/api/client";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { AssessmentView } from "./Assessment";
import { contactMethods, formatSalary, salaryBasis, workFormat, workSchedule } from "./format";
import { vacancyQueryOptions } from "./queries";
import { cleanJobSearch, hasSearchFilterParams, serverFilters, validateJobSearch, type JobSearch } from "./search";

export const discoveryInput = "mt-2 min-h-12 w-full min-w-0 rounded-panel border-0 bg-canvas px-4 py-3 text-ink";
export function DiscoveryControls({ search }: { search: JobSearch }) {
  const { t, formatNumber } = useI18n();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const chips: { name: string; clear: Partial<JobSearch> }[] = [];
  if (search.location) chips.push({ name: search.location, clear: { location: undefined } });
  if (search.workFormat && search.workFormat !== "any" && search.workFormat !== "remote")
    chips.push({ name: workFormat(search.workFormat, t)!, clear: { workFormat: undefined } });
  if (search.salaryMin)
    chips.push({
      name: `${t("candidate.minimum")}: ${formatNumber(search.salaryMin)} ${search.salaryCurrency ?? "UZS"} · ${t(`money.period.${search.salaryPeriod ?? "month"}`)}`,
      clear: { salaryMin: undefined },
    });
  if (search.days) chips.push({ name: `${t("candidate.freshness")}: ${search.days}`, clear: { days: undefined } });
  if (search.confidence && search.confidence !== "any")
    chips.push({ name: t(`candidate.${search.confidence}`), clear: { confidence: undefined } });
  if (search.sort === "salary") chips.push({ name: t("candidate.salary"), clear: { sort: undefined } });
  const count =
    chips.length + Number(search.workFormat === "remote") + Number(search.statedSalary === "true") + Number(search.sort === "newest");
  const active = count > 0 || !!search.q;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void navigate({
      to: "/jobs",
      search: validateJobSearch({
        ...Object.fromEntries(form.entries()),
        tab: search.tab,
        compare: search.compare,
        statedSalary: form.has("statedSalary") ? "true" : "false",
      }),
    });
    setExpanded(false);
    if (expanded) requestAnimationFrame(() => document.getElementById(`${id}-toggle`)?.focus());
  };
  return (
    <form onSubmit={submit} className="mt-7" key={JSON.stringify(serverFilters(search))} role="search" aria-label={t("nav.jobs")}>
      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-card bg-surface p-2 sm:gap-3 sm:p-3">
        <label className="flex min-w-0 flex-1 basis-40 items-center gap-3 pl-3">
          <Icon name="search" size={20} className="shrink-0 text-ink-3" />
          <span className="sr-only">{t("candidate.search")}</span>
          <input
            name="q"
            type="search"
            maxLength={150}
            defaultValue={search.q}
            placeholder={t("refinement.searchHint")}
            className="min-h-12 w-full min-w-0 border-0 bg-transparent py-3 text-base"
          />
        </label>
        <Button type="submit" className="shrink-0 px-3 sm:px-5">
          <Icon name="arrowRight" size={20} />
          <span className="sr-only sm:not-sr-only">{t("candidate.search")}</span>
        </Button>
        <Button
          id={`${id}-toggle`}
          variant="quiet"
          type="button"
          aria-label={t("refinement.filters")}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
          className="shrink-0 px-3 sm:px-5"
        >
          <Icon name="filters" size={18} />
          <span className="sr-only sm:not-sr-only">{t("refinement.filters")}</span>
          {count > 0 && (
            <span aria-hidden="true" className="rounded-full bg-lime px-2 py-0.5 text-xs tabular-nums">
              {count}
            </span>
          )}
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {(
          [
            {
              name: t("refinement.remote"),
              selected: search.workFormat === "remote",
              patch: { workFormat: search.workFormat === "remote" ? undefined : "remote" },
            },
            {
              name: t("refinement.salary"),
              selected: search.statedSalary === "true",
              patch: { statedSalary: search.statedSalary === "true" ? undefined : "true" },
            },
            {
              name: t("refinement.newest"),
              selected: search.sort === "newest",
              patch: { sort: search.sort === "newest" ? undefined : "newest" },
            },
          ] as const
        ).map((item) => (
          <Link
            key={item.name}
            to="/jobs"
            search={{ ...search, ...item.patch }}
            aria-current={item.selected ? "true" : undefined}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 font-medium ${item.selected ? "bg-ink text-white" : "bg-surface/70 text-ink-2 hover:bg-surface"}`}
          >
            {item.selected && <Icon name="check" size={14} />}
            {item.name}
          </Link>
        ))}
        {active && (
          <Link
            to="/jobs"
            search={{ tab: search.tab, compare: search.compare }}
            className="inline-flex min-h-11 items-center px-3 font-semibold text-ink-3 hover:text-ink"
          >
            {t("candidate.reset")}
          </Link>
        )}
      </div>
      {chips.length > 0 && (
        <div aria-label={t("refinement.activeFilters")} className="mt-2 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <Link
              key={chip.name}
              to="/jobs"
              search={{ ...search, ...chip.clear }}
              aria-label={t("refinement.removeFilter", { name: chip.name })}
              className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-lime-soft px-4 py-2 text-sm text-ink"
            >
              <span className="min-w-0 wrap-anywhere">{chip.name}</span>
              <Icon name="close" size={14} className="shrink-0" />
            </Link>
          ))}
        </div>
      )}
      <div id={id} hidden={!expanded} className="mt-4 rounded-card bg-surface p-5 sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("refinement.filters")}</h2>
          <button
            type="button"
            aria-label={t("refinement.hideFilters")}
            onClick={() => {
              setExpanded(false);
              document.getElementById(`${id}-toggle`)?.focus();
            }}
            className="flex size-11 items-center justify-center rounded-full bg-canvas"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label>
            {t("candidate.location")}
            <input name="location" maxLength={100} defaultValue={search.location} className={discoveryInput} />
          </label>
          <label>
            {t("candidate.format")}
            <select name="workFormat" defaultValue={search.workFormat ?? "any"} className={discoveryInput}>
              <option value="any">{t("candidate.any")}</option>
              {(["office", "remote", "hybrid"] as const).map((value) => (
                <option key={value} value={value}>
                  {workFormat(value, t)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("candidate.minimum")}
            <input
              name="salaryMin"
              type="number"
              min={0}
              max={10000000000}
              defaultValue={search.salaryMin}
              placeholder="0"
              className={discoveryInput}
            />
          </label>
          <label>
            {t("candidate.currency")}
            <select name="salaryCurrency" defaultValue={search.salaryCurrency ?? "UZS"} className={discoveryInput}>
              {["UZS", "USD", "EUR", "RUB"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            {t("candidate.period")}
            <select name="salaryPeriod" defaultValue={search.salaryPeriod ?? "month"} className={discoveryInput}>
              {(["month", "hour", "day", "week", "year", "project"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`money.period.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("candidate.freshness")}
            <input name="days" type="number" min={0} max={365} defaultValue={search.days ?? 0} className={discoveryInput} />
          </label>
          <label>
            {t("candidate.confidenceFilter")}
            <select name="confidence" defaultValue={search.confidence ?? "any"} className={discoveryInput}>
              {(["any", "limited", "moderate", "supported"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`candidate.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("candidate.sort")}
            <select name="sort" defaultValue={search.sort ?? "fit"} className={discoveryInput}>
              {(["fit", "newest", "salary"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`candidate.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
            <input name="statedSalary" type="checkbox" defaultChecked={search.statedSalary === "true"} />
            {t("candidate.statedOnly")}
          </label>
        </div>
        <p className="my-4 text-sm text-ink-3">{t("candidate.salaryHelp")}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="submit">{t("refinement.apply")}</Button>
        </div>
      </div>
    </form>
  );
}

export function JobComparison({ search }: { search: JobSearch }) {
  const i18n = useI18n();
  const { t } = i18n;
  const ids = search.compare?.split(",") ?? [];
  const queries = useQueries({ queries: ids.map(vacancyQueryOptions) });
  if (!ids.length) return null;
  return (
    <section className="my-8 rounded-card bg-lime-soft p-5 sm:p-7" aria-labelledby="comparison-heading">
      <h2 id="comparison-heading" className="text-xl font-semibold">
        {t("candidate.comparison")}
      </h2>
      <p className="mt-2 text-sm">{t(ids.length < 2 ? "candidate.selectMore" : "candidate.compareHelp")}</p>
      <div className="mt-5 grid min-w-0 gap-4 xl:grid-cols-3">
        {queries.map((query, index) => (
          <article key={ids[index]} className="min-w-0 rounded-panel bg-surface p-4">
            <Link
              to="/jobs"
              search={{ ...search, compare: ids.filter((id) => id !== ids[index]).join(",") || undefined }}
              className="inline-flex min-h-11 items-center text-sm font-semibold underline"
            >
              {t("candidate.remove")}
            </Link>
            {query.isPending && <p role="status">{t("states.loading")}</p>}
            {query.error && <p role="alert">{errorMessage(i18n, query.error)}</p>}
            {query.data &&
              (() => {
                const { vacancy: v, match } = query.data;
                const unknown = t("candidate.unknownValue");
                return (
                  <>
                    <h3 className="mt-2 font-semibold wrap-anywhere">
                      <Link
                        to="/jobs/$vacancyId"
                        params={{ vacancyId: v.id }}
                        search={hasSearchFilterParams(search) ? cleanJobSearch(search) : undefined}
                      >
                        {v.title}
                      </Link>
                    </h3>
                    <p>{v.company ?? unknown}</p>
                    <dl className="mt-4 space-y-3 text-sm">
                      <div>
                        <dt className="font-semibold">{t("candidate.salary")}</dt>
                        <dd>
                          {formatSalary(v, i18n)?.amount ?? unknown} · {salaryBasis(v, t)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold">{t("candidate.location")}</dt>
                        <dd>
                          {v.locationText ?? v.city ?? unknown} · {workFormat(v.workFormat, t) ?? unknown}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold">{t("candidate.schedule")}</dt>
                        <dd>{workSchedule(v.schedule, t) ?? unknown}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold">{t("candidate.method")}</dt>
                        <dd className="wrap-anywhere">
                          {contactMethods(v.applyMethods).length
                            ? contactMethods(v.applyMethods)
                                .map((m) => `${t(`channels.name.${m.type}`)}: ${m.value}`)
                                .join("; ")
                            : unknown}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold">{t("candidate.collected")}</dt>
                        <dd>{formatDate(v.lastSeenAt, i18n.locale)}</dd>
                      </div>
                    </dl>
                    <p className="mt-3 text-sm">{t(v.status === "active" ? "candidate.availability" : "jobs.expired")}</p>
                    <AssessmentView assessment={match.assessment} />
                  </>
                );
              })()}
          </article>
        ))}
      </div>
    </section>
  );
}

export function SavedSearches({ search }: { search: JobSearch }) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const query = useQuery({ queryKey: ["saved-searches"], queryFn: () => unwrap(api.GET("/api/v1/saved-searches")) });
  const mutation = useMutation({
    mutationFn: async ({ id, remove, nextName }: { id?: string; remove?: boolean; nextName?: string }) => {
      if (id && remove) return unwrap(api.DELETE("/api/v1/saved-searches/{id}", { params: { path: { id } } }));
      const body = { name: nextName ?? name, filters: serverFilters(search) };
      return id
        ? unwrap(api.PATCH("/api/v1/saved-searches/{id}", { params: { path: { id } }, body }))
        : unwrap(api.POST("/api/v1/saved-searches", { body }));
    },
    onSuccess: async () => {
      setName("");
      await client.invalidateQueries({ queryKey: ["saved-searches"] });
    },
  });
  return (
    <section className="mt-8 rounded-card bg-surface p-5">
      <h2 className="text-xl font-semibold">{t("candidate.savedSearches")}</h2>
      <p className="mt-2 text-sm text-ink-3">{t("candidate.savedHelp")}</p>
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate({});
        }}
      >
        <label className="min-w-0 flex-1">
          {t("candidate.searchName")}
          <input className={discoveryInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </label>
        <Button type="submit" busy={mutation.isPending}>
          {t("candidate.saveSearch")}
        </Button>
      </form>
      {(query.error || mutation.error) && (
        <p role="alert" className="mt-3 text-danger">
          {errorMessage(i18n, query.error ?? mutation.error)}
        </p>
      )}
      {query.isPending && <p role="status">{t("states.loading")}</p>}
      {query.data?.items.map((item) => (
        <form
          key={item.id}
          className="mt-5 flex min-w-0 flex-wrap items-end gap-2 rounded-panel bg-canvas p-4"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate({ id: item.id, nextName: String(new FormData(e.currentTarget).get("name")) });
          }}
        >
          <label className="min-w-0 flex-1">
            {t("candidate.searchName")}
            <input className={discoveryInput} name="name" defaultValue={item.name} maxLength={80} required />
          </label>
          <Button variant="secondary" type="button" onClick={() => void navigate({ to: "/jobs", search: validateJobSearch(item.filters) })}>
            {t("candidate.open")}
          </Button>
          <Button variant="quiet" type="submit" busy={mutation.isPending}>
            {t("candidate.rename")}
          </Button>
          <Button variant="quiet" type="button" busy={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, remove: true })}>
            {t("candidate.delete")}
          </Button>
        </form>
      ))}
    </section>
  );
}
