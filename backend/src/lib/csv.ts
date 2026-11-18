/**
 * CSV cells that spreadsheet programs cannot run as formulas: a leading = + - @ (or tab or carriage return) is
 * prefixed with an apostrophe, and fields with commas, quotes or line breaks are quoted. The same rule as the web
 * app's admin export (frontend/src/features/admin/export.ts).
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
