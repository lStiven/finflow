/**
 * Views somebody gave a name to: «Restaurantes, 6 meses».
 *
 * In this browser and per account, like the last view, and for the same
 * reasons. What is kept is the choice — period, filters, comparison — and
 * never an amount: opening one asks for its figures again, so it cannot show
 * an old one. The names are what the person wrote and go nowhere else.
 */

import { currentMonthKey } from "@/lib/dates";
import { PRESETS } from "@/lib/periods";
import {
  isInitialView,
  parseSearch,
  type ReportSearch,
  sameView,
} from "@/reports/view";

export type SavedView = { id: string; name: string; search: ReportSearch };

/** Past this it is no longer a list somebody chooses from. */
export const MOST_VIEWS = 20;
export const LONGEST_NAME = 40;

function keyFor(userId: string): string {
  return `finflow.report-views.${userId}`;
}

/** What of a view is kept: a day is of one month, and the name would outlive it. */
export function keepable(search: ReportSearch): ReportSearch {
  return parseSearch({ ...search, dia: undefined });
}

/** Read as defensively as an address: storage is somebody else's text too. */
export function parseViews(raw: string | null): SavedView[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed
      .flatMap((entry): SavedView[] => {
        const { id, name, search } = (entry ?? {}) as Record<string, unknown>;
        if (typeof id !== "string" || typeof name !== "string") return [];
        if (typeof search !== "object" || search === null) return [];
        const said = name.trim().slice(0, LONGEST_NAME);
        if (said === "" || seen.has(id)) return [];
        seen.add(id);
        return [
          { id, name: said, search: keepable(search as Record<string, unknown>) },
        ];
      })
      .slice(0, MOST_VIEWS);
  } catch {
    return [];
  }
}

export function readViews(userId: string): SavedView[] {
  try {
    return parseViews(window.localStorage.getItem(keyFor(userId)));
  } catch {
    return [];
  }
}

/** False when the browser would not keep them, which has to be said. */
export function writeViews(userId: string, views: readonly SavedView[]): boolean {
  try {
    if (views.length === 0) window.localStorage.removeItem(keyFor(userId));
    else window.localStorage.setItem(keyFor(userId), JSON.stringify(views));
    return true;
  } catch {
    return false;
  }
}

/** What is wrong with a name, or null. `except` is the one being renamed. */
export function nameWrong(
  name: string,
  views: readonly SavedView[],
  except?: string,
): string | null {
  const said = name.trim();
  if (said === "") return "Ponle un nombre.";
  if (said.length > LONGEST_NAME) return `Hasta ${LONGEST_NAME} letras.`;
  const same = (view: SavedView) =>
    view.id !== except && view.name.toLowerCase() === said.toLowerCase();
  return views.some(same) ? "Ya tienes una vista con ese nombre." : null;
}

/** Why this view cannot be saved now, or null when it can. */
export function whyNotSave(
  search: ReportSearch,
  views: readonly SavedView[],
): string | null {
  const kept = keepable(search);
  if (isInitialView(kept)) {
    return "Cambia el periodo o toca una categoría, y aquí guardas lo que quede en pantalla.";
  }
  const same = views.find((view) => sameView(view.search, kept));
  if (same) return `Lo que ves ya está guardado como «${same.name}».`;
  return views.length >= MOST_VIEWS
    ? `Ya tienes ${MOST_VIEWS} vistas. Borra una para guardar otra.`
    : null;
}

/** «Restaurantes, 6 meses», for the field to start with. */
export function suggestedName(
  search: ReportSearch,
  names: { category?: string; merchant?: string; account?: string },
): string {
  const period = PRESETS.find((entry) => entry.id === (search.periodo ?? "mes"));
  const when =
    search.periodo === "custom"
      ? `${search.from} a ${search.to}`
      : (period?.label ?? "").toLowerCase();
  const said = [names.merchant ?? names.category, names.account, when]
    .filter((part) => part)
    .join(", ")
    .slice(0, LONGEST_NAME);
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/* --------------------------------------------------------- «así fue noviembre» */

const recapKeyFor = (userId: string) => `finflow.recap.${userId}`;

/** Whether the recap of the month that closed was already closed here. */
export function recapSeen(userId: string, month: string): boolean {
  try {
    return window.localStorage.getItem(recapKeyFor(userId)) === month;
  } catch {
    // Nowhere to remember it was closed: it would come back every time.
    return true;
  }
}

export function markRecapSeen(userId: string, month: string): void {
  // Only a real month is written, and only the last one matters.
  if (month >= currentMonthKey()) return;
  try {
    window.localStorage.setItem(recapKeyFor(userId), month);
  } catch {
    // Not remembered, and then `recapSeen` does not show it either.
  }
}
