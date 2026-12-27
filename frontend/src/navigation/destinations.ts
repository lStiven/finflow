/**
 * Where the shell can take somebody, and which of those the phone's bar can
 * actually fit.
 *
 * Its own module because of the rule at the bottom: for a while the bar
 * listed five of these and nothing else linked to the other two, so Reportes
 * and Comercios existed, worked, and could only be reached on a phone by
 * typing the address. The split is data, the rule is testable, and the shell
 * only draws it.
 */

import {
  ArrowLeftRight,
  BarChart3,
  LayoutGrid,
  Receipt,
  Store,
  Target,
  Wallet,
} from "lucide-react";
import type { ComponentType } from "react";

export type Destination = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  to:
    | "/"
    | "/transacciones"
    | "/cuentas"
    | "/facturas"
    | "/presupuestos"
    | "/comercios"
    | "/reportes"
    | "/perfil"
    | "/conectar"
    | "/guias";
};

/** Everything, in the order the rail lists it. */
export const DESTINATIONS: Destination[] = [
  { label: "Resumen", icon: LayoutGrid, to: "/" },
  { label: "Transacciones", icon: ArrowLeftRight, to: "/transacciones" },
  { label: "Cuentas", icon: Wallet, to: "/cuentas" },
  // Con las pantallas del dinero y no al final: una factura es un gasto que
  // todavía no ocurrió, y se busca donde se buscan los gastos.
  { label: "Facturas", icon: Receipt, to: "/facturas" },
  // Junto a Facturas por el mismo argumento: un tope es una decisión sobre
  // gasto, y se busca donde se buscan los gastos.
  { label: "Presupuestos", icon: Target, to: "/presupuestos" },
  { label: "Reportes", icon: BarChart3, to: "/reportes" },
  { label: "Comercios", icon: Store, to: "/comercios" },
];

/**
 * How many the bottom bar shows beside the action.
 *
 * Three, measured rather than chosen: at 320px a fourth leaves each label
 * about 60px, which is where "Transacciones" stops being a word.
 */
export const BAR_SIZE = 3;

/** What the bar shows, in thumb order. */
export const BAR: Destination[] = DESTINATIONS.slice(0, BAR_SIZE);

/** What it cannot fit, and the sheet therefore has to carry. */
export const OVERFLOW: Destination[] = DESTINATIONS.slice(BAR_SIZE);

/**
 * What the sheet carries that is not a section: the account, its settings, the
 * guide, and the walkthrough the guide's entry points at while the setup is
 * open. They have no place in `DESTINATIONS` — the rail reaches them from its
 * own footer — but somebody on one of them is still somewhere the bar can
 * only describe as "Más".
 */
const SHEET_ONLY = ["/perfil", "/configuracion", "/conectar", "/guias"] as const;

/**
 * Whether "Más" is standing in for the screen somebody is on.
 *
 * The bar's job is to say where you are, and on a phone more than half the
 * app lives behind that one button. Without this, opening Reportes lights
 * nothing at all and the bar claims you are nowhere — which is worse than
 * the rail, not merely different from it.
 *
 * Prefix match on a segment boundary, so a merchant's own page counts as
 * being in Comercios and `/comercios-de-alguien` would not.
 */
export function inSheet(pathname: string): boolean {
  const paths = [...OVERFLOW.map((destination) => destination.to), ...SHEET_ONLY];

  return paths.some((path) => within(pathname, path));
}

/** Whether an address is a section or something inside it. */
function within(pathname: string, to: string): boolean {
  // Everything starts with "/", so the summary only answers for itself.
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * The rail's row for an address, or -1 when none of them is where you are.
 *
 * The rows are the sections and, after them, the guide's entry. That one says
 * «Conectar» while the setup is open, so it only claims the guides once it is
 * called «Guías».
 */
export function railRow(pathname: string, connecting: boolean): number {
  const row = DESTINATIONS.findIndex(({ to }) => within(pathname, to));
  if (row !== -1) return row;

  const guide = connecting ? ["/conectar"] : ["/guias", "/conectar"];
  return guide.some((to) => within(pathname, to)) ? DESTINATIONS.length : -1;
}

/** The bar's cell for an address: its own sections, then «Más», or -1. */
export function barCell(pathname: string): number {
  const cell = BAR.findIndex(({ to }) => within(pathname, to));
  if (cell !== -1) return cell;

  return inSheet(pathname) ? BAR_SIZE : -1;
}
