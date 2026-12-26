/**
 * How much has gone out so far, day by day, over the same days of before.
 *
 * Two lines and nothing else: the distance between them is the answer to
 * «¿cómo voy?», and it can be read at any day. The earlier one goes on past
 * today, dashed, which is what shows where this usually ends up.
 */

import { useLayoutEffect, useRef, useState } from "react";
import { Legend, type LegendEntry, LineMark } from "@/components/charts/Legend";
import { GUTTER, Scrub } from "@/components/charts/Scrub";
import { roundTop } from "@/components/charts/scale";
import { Money } from "@/components/Money";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";
import { formatMoney, toChartValue } from "@/lib/money";
import { useReducedMotion } from "@/lib/useReducedMotion";
import type { Lines } from "@/reports/days";

const WIDTH = 1000;
const HEIGHT = 240;
const BEFORE = "anterior";

export function Cumulative({
  lines,
  currency,
  color,
  nameNow,
  nameBefore,
  day,
  hidden,
  onHide,
}: {
  lines: Lines;
  currency: string;
  /** A CSS colour: the category's own when the screen is about one. */
  color: string;
  nameNow: string;
  nameBefore: string;
  /** The day the screen is filtered by, which is the one read at rest. */
  day?: string;
  hidden: readonly string[];
  onHide: (hidden: string[]) => void;
}) {
  const { days, current } = lines;
  const before = hidden.includes(BEFORE) ? null : lines.before;
  const [touched, setTouched] = useState<number | null>(null);
  // On a phone nothing ends a touch, and the day chosen elsewhere has to show.
  const about = `${days[0]}|${day ?? ""}`;
  const [readFor, setReadFor] = useState(about);
  if (readFor !== about) {
    setReadFor(about);
    setTouched(null);
  }
  const last = Math.max(0, current.length - 1);
  const marked = day ? days.indexOf(day) : -1;
  const rest = marked >= 0 ? marked : last;
  // A shorter period may have replaced the one being read.
  const at = touched !== null && touched < days.length ? touched : rest;

  const ceiling = roundTop(
    Math.max(0, ...current.map(toChartValue), ...(before ?? []).map(toChartValue)),
  );
  const x = (index: number) => ((index + 0.5) / days.length) * WIDTH;
  const y = (amount: string) => HEIGHT - (toChartValue(amount) / ceiling) * HEIGHT;
  const path = (amounts: readonly string[]) =>
    amounts
      .map(
        (amount, index) =>
          `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(amount).toFixed(1)}`,
      )
      .join("");

  const drawing = useRescale(ceiling);
  const describe = (index: number) => {
    const now = current[index];
    const then = before?.[index];
    return [
      formatIsoDayMonth(days[index] ?? ""),
      now === undefined ? "aún no llega" : formatMoney(now, currency),
      then === undefined
        ? null
        : `${nameBefore} llevaba ${formatMoney(then, currency)}`,
    ]
      .filter((part) => part !== null)
      .join(", ");
  };

  const entries: LegendEntry[] = [
    { key: "actual", label: nameNow, mark: <LineMark color={color} />, always: true },
    ...(lines.before
      ? [
          {
            key: BEFORE,
            label: nameBefore,
            mark: <LineMark color="var(--color-muted)" dashed />,
          },
        ]
      : []),
  ];

  return (
    <figure className="flex flex-col gap-2">
      <Scrub
        label="Gasto acumulado, día por día"
        count={days.length}
        at={at}
        onMove={setTouched}
        describe={describe}
        ceiling={ceiling}
        className="h-44 sm:h-56"
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
        >
          <g ref={drawing} className="origin-bottom [transform-box:view-box]">
            {before ? (
              <path
                d={path(before)}
                fill="none"
                stroke="var(--color-muted)"
                strokeWidth="2"
                strokeDasharray="6 5"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {current.length > 0 ? (
              <>
                <path
                  d={`${path(current)}L${x(last)} ${HEIGHT}L${x(0)} ${HEIGHT}Z`}
                  fill={color}
                  opacity="0.12"
                />
                <path
                  d={path(current)}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            ) : null}
          </g>
        </svg>
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-px bg-text/40"
          style={{ left: `${((at + 0.5) / days.length) * 100}%` }}
        />
        {current[at] === undefined ? null : (
          <Dot
            left={(at + 0.5) / days.length}
            bottom={toChartValue(current[at] ?? "0") / ceiling}
            color={color}
          />
        )}
      </Scrub>

      <div
        aria-hidden
        className={cn("flex justify-between text-[11px] text-faint tabular", GUTTER)}
      >
        <span>{shortDay(days[0])}</span>
        <span>{shortDay(days[Math.floor(days.length / 2)])}</span>
        <span>{shortDay(days.at(-1))}</span>
      </div>

      <p aria-hidden className="flex min-h-6 flex-wrap items-baseline gap-x-4 text-sm">
        <span className="text-muted">
          {touched === null && marked < 0 && current.length === days.length
            ? "Al final"
            : `Al ${formatIsoDayMonth(days[at] ?? "")}`}
        </span>
        {current[at] === undefined ? (
          <span className="text-faint">aún no llega</span>
        ) : (
          <Money amount={current[at] ?? "0"} currency={currency} size="sm" />
        )}
        {before?.[at] === undefined ? null : (
          <span className="text-muted">
            antes <Money amount={before[at] ?? "0"} currency={currency} size="sm" />
          </span>
        )}
      </p>

      {entries.length > 1 ? (
        <Legend entries={entries} hidden={hidden} onToggle={onHide} />
      ) : null}

      <div className="sr-only">
        <table>
          <caption>Gasto acumulado, día por día</caption>
          <thead>
            <tr>
              <th>Día</th>
              <th>{nameNow}</th>
              {lines.before ? <th>{nameBefore}</th> : null}
            </tr>
          </thead>
          <tbody>
            {days.map((day, index) => (
              <tr key={day}>
                <th scope="row">{formatIsoDayMonth(day)}</th>
                <td>
                  {current[index] === undefined
                    ? "aún no llega"
                    : formatMoney(current[index], currency)}
                </td>
                {lines.before ? (
                  <td>{formatMoney(lines.before[index] ?? "0", currency)}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function shortDay(day: string | undefined): string {
  return day ? formatIsoDayMonth(day) : "";
}

function Dot({ left, bottom, color }: { left: number; bottom: number; color: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-surface"
      style={{
        left: `${left * 100}%`,
        bottom: `${bottom * 100}%`,
        backgroundColor: color,
      }}
    />
  );
}

/**
 * When the scale changes, the lines start where they were and settle.
 *
 * Only `transform`: the new path is already in place and is stretched back to
 * the old scale for an instant. Interrupted half way it starts again from the
 * scale on screen, and with reduced motion it is simply drawn.
 */
function useRescale(ceiling: number) {
  const group = useRef<SVGGElement>(null);
  const was = useRef(ceiling);
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    const from = was.current / ceiling;
    was.current = ceiling;
    const element = group.current;
    if (!element || reduced || from === 1 || !Number.isFinite(from)) return;
    for (const running of element.getAnimations()) running.cancel();
    element.animate(
      [
        { transform: `scaleY(${Math.min(2, Math.max(0.4, 1 / from)).toFixed(3)})` },
        { transform: "none" },
      ],
      { duration: 360, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
  }, [ceiling, reduced]);

  return group;
}
