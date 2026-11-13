import type { Analytics } from "./queries";

export type CsvColumn<T> = {
  key: keyof T | ((row: T) => string | number | boolean | null | undefined);
  label: string;
};

/** Escapes CSV formula injection (= + - @) and quotes fields containing commas, quotes or newlines. */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (/^[=+\-@]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsv<T>(rows: readonly T[], columns: ReadonlyArray<CsvColumn<T>>): string {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(",");
  const lines = rows.map((row) =>
    columns
      .map((col) => {
        const raw = typeof col.key === "function" ? col.key(row) : (row[col.key] as string | number | boolean | null | undefined);
        return escapeCsvCell(raw);
      })
      .join(","),
  );
  return [header, ...lines].join("\r\n");
}

export function downloadCsv<T>(rows: readonly T[], columns: ReadonlyArray<CsvColumn<T>>, filename: string): void {
  const csv = buildCsv(rows, columns);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Export only aggregate numeric data; the report has no account identifiers. */
export function exportDaily(data: Analytics) {
  const keys = ["date", "visits", "pageViews", "registrations", "calls", "failures", "inputTokens", "outputTokens"] as const;
  downloadCsv(
    data.daily,
    keys.map((key) => ({ key, label: key })),
    `admin-daily-${data.daily[0]?.date ?? "start"}-${data.daily.at(-1)?.date ?? "end"}.csv`,
  );
}
