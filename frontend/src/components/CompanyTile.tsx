export function CompanyTile({ company, title }: { company: string | null; title: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-11 shrink-0 items-center justify-center rounded-tile bg-canvas font-display font-semibold text-ink"
    >
      {(company?.trim() || title).slice(0, 1).toUpperCase()}
    </span>
  );
}
