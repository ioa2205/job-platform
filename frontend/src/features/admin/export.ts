import type { Analytics } from "./queries";
/** Export only aggregate numeric data; the report has no account identifiers. */
export function exportDaily(data: Analytics) {
  const keys = ["date", "visits", "pageViews", "registrations", "calls", "failures", "inputTokens", "outputTokens"] as const;
  const csv = [keys.join(","), ...data.daily.map((d) => keys.map((key) => d[key]).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `admin-daily-${data.daily[0]?.date ?? "start"}-${data.daily.at(-1)?.date ?? "end"}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
