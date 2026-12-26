/** What is known about something, as name and value. What is unknown is left out. */
export function Details({
  rows,
}: {
  rows: readonly (readonly [name: string, value: string | null])[];
}) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([name, value]) =>
        value === null ? null : (
          <div key={name} className="contents">
            <dt className="text-faint">{name}</dt>
            <dd className="min-w-0 truncate text-muted" title={value}>
              {value}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
