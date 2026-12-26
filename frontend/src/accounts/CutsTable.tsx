import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { formatIsoDayMonth } from "@/lib/dates";

/** Half a year: enough to see which way it goes. */
const FIRST = 6;

export type Column<T> = { label: string; cell: (row: T) => ReactNode };

/**
 * A projection, one row per cut: the next six, and the rest when asked for.
 *
 * A table where there is room for one. On a phone it would scroll sideways and
 * hide the column that matters, so each cut is a small card there instead: its
 * day and `main` on top, and the parts it is made of underneath.
 */
export function CutsTable<T>({
  dayLabel,
  dayOf,
  main,
  parts,
  rows,
}: {
  dayLabel: string;
  dayOf: (row: T) => string;
  main: Column<T>;
  parts: Column<T>[];
  rows: readonly T[];
}) {
  const id = useId();
  const [all, setAll] = useState(false);
  const rest = rows.slice(FIRST);
  const columns = [main, ...parts];

  const card = (row: T) => (
    <li key={dayOf(row)} className="border-line/60 border-b py-3 last:border-0">
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted">{formatIsoDayMonth(dayOf(row))}</span>
        <span className="flex items-baseline gap-2">
          <span className="text-faint text-xs">{main.label}</span>
          {main.cell(row)}
        </span>
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {parts.map((part) => (
          <div key={part.label} className="min-w-0">
            <dt className="text-faint text-xs">{part.label}</dt>
            <dd>{part.cell(row)}</dd>
          </div>
        ))}
      </dl>
    </li>
  );

  const line = (row: T) => (
    <tr key={dayOf(row)} className="border-line/60 border-b last:border-0">
      <td className="py-2.5 pr-4 text-muted">{formatIsoDayMonth(dayOf(row))}</td>
      {columns.map((column) => (
        <td key={column.label} className="py-2.5 pl-4 text-right">
          {column.cell(row)}
        </td>
      ))}
    </tr>
  );

  return (
    <div>
      <div className="sm:hidden">
        <ul>{rows.slice(0, FIRST).map(card)}</ul>
        <Collapse id={id} open={all}>
          <ul className="border-line/60 border-t">{rest.map(card)}</ul>
        </Collapse>
      </div>

      <table className="hidden w-full border-collapse text-sm sm:table">
        <thead>
          <tr className="border-line border-b text-faint text-xs">
            <th className="py-2 pr-4 text-left font-normal">{dayLabel}</th>
            {columns.map((column) => (
              <th key={column.label} className="py-2 pl-4 text-right font-normal">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{rows.slice(0, FIRST).map(line)}</tbody>
        {all ? (
          <tbody className="fade-in border-line/60 border-t">{rest.map(line)}</tbody>
        ) : null}
      </table>

      {rest.length > 0 ? (
        <Button
          variant="quiet"
          full
          aria-expanded={all}
          className="mt-1 min-h-11 py-2 text-xs"
          onClick={() => setAll((is) => !is)}
        >
          {all ? "Ver menos" : `Ver los ${rows.length}`}
        </Button>
      ) : null}
    </div>
  );
}
