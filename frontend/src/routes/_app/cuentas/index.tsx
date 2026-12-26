import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  CreditCard,
  Eye,
  Lock,
  Pencil,
  Percent,
  Plus,
  Radio,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { attentionOf, watchedCount } from "@/accounts/attention";
import { balanceIssue, creditLimitIssue, nameIssue } from "@/accounts/edits";
import { isFinanceable, RATE_BASIS_COPY, toPercent } from "@/accounts/financing";
import { describeInstrument, parseInstrument } from "@/accounts/instruments";
import { canLinkAlerts, instrumentLabel, kindCopy } from "@/accounts/kinds";
import {
  type Account,
  accountsQuery,
  financialCatalogQuery,
  type InstrumentKind,
  useCloseAccount,
  useLinkInstrument,
  useRenameAccount,
  useReopenAccount,
  useRestateBalance,
  useSetCreditLimit,
  useUnlinkInstrument,
} from "@/api/queries";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Money } from "@/components/Money";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { AmountField } from "@/components/ui/AmountField";
import { AskFirst } from "@/components/ui/AskFirst";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { Said } from "@/components/ui/Said";
import { Select } from "@/components/ui/Select";
import { Tabs } from "@/components/ui/Tabs";
import { storyOf } from "@/guides/stories";
import { formatAmountInput, plainAmount } from "@/lib/amount";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { describeBalance, signOf, toChartValue } from "@/lib/money";
import { useFlip } from "@/lib/useFlip";
import { useAskedSearch } from "@/navigation/useAskedSearch";

/** Which accounts the list shows. The API's own vocabulary. */
type Scope = "open" | "closed" | "all";

const SCOPE_TABS: { value: Scope; label: string }[] = [
  { value: "open", label: "Abiertas" },
  { value: "closed", label: "Cerradas" },
  { value: "all", label: "Todas" },
];

/** The tab, in the address, so back undoes it. Absent means «Abiertas». */
type AccountsSearch = { ver?: "cerradas" | "todas" };

const SCOPE_OF = { cerradas: "closed", todas: "all" } as const;

function scopeOf(search: AccountsSearch): Scope {
  return search.ver ? SCOPE_OF[search.ver] : "open";
}

function searchOf(scope: Scope): AccountsSearch {
  return scope === "closed"
    ? { ver: "cerradas" }
    : scope === "all"
      ? { ver: "todas" }
      : {};
}

function readSearch(raw: Record<string, unknown>): AccountsSearch {
  return raw.ver === "cerradas" || raw.ver === "todas" ? { ver: raw.ver } : {};
}

export const Route = createFileRoute("/_app/cuentas/")({
  validateSearch: readSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) =>
    Promise.all([
      context.queryClient.query({
        ...accountsQuery(scopeOf(deps)),
        staleTime: "static",
      }),
      /*
       * `open`, the same scope the dashboard reports on. The net worth that
       * travels with this list is computed over the scope asked for, so the
       * figures above the list stay on this one however the list is filtered
       * — two numbers for one question, one of them apparently wrong, is
       * exactly what the scope tabs must not introduce.
       */
      context.queryClient.query({ ...accountsQuery("open"), staleTime: "static" }),
      /*
       * And `all`, which answers a different question: has this person ever
       * declared an account? Only that may decide between the first-run
       * explanation and the list, because somebody who has closed every
       * account they had is not a first-run — and showing them the pitch
       * would hide the tabs that are the only way back to what they closed.
       */
      context.queryClient.query({ ...accountsQuery("all"), staleTime: "static" }),
      context.queryClient.query({ ...financialCatalogQuery, staleTime: "static" }),
    ]),
  component: AccountsScreen,
});

function AccountsScreen() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const scope = scopeOf(search);
  // The tab answers the finger; the list stays, dimmed, until the next one is
  // here.
  const asked = scopeOf(useAskedSearch("/cuentas", search, readSearch));
  const pending = asked !== scope;
  // Closing takes the account out of the list, so what happened, and the way
  // back, is said above it.
  const [moved, setMoved] = useState<Moved | null>(null);
  const move = (id: string, name: string, closed: boolean) =>
    setMoved((was) => ({ id, name, closed, count: (was?.count ?? 0) + 1 }));
  const showScope = (next: Scope) => void navigate({ search: searchOf(next) });

  const { data: open } = useSuspenseQuery(accountsQuery("open"));
  const { data: every } = useSuspenseQuery(accountsQuery("all"));
  const { data } = useSuspenseQuery(accountsQuery(scope));
  const { data: catalog } = useSuspenseQuery(financialCatalogQuery);

  const accounts = data.accounts;
  // Whatever is left when one goes slides into its place.
  const list = useRef<HTMLElement>(null);
  useFlip(list, accounts.map((account) => account.id).join());
  const primary = open.net_worth[0] ?? null;
  const others = open.net_worth.slice(1);
  // Nothing at all, ever — the only case the first-run explanation is for. A
  // brand-new account holder also has nothing to filter, so the tabs go with
  // it rather than sitting above a paragraph about what an account is.
  const declaredAny = every.accounts.length > 0;

  /** The catalogue's own label, for a kind this build has no Spanish copy for. */
  const labelOf = (kind: string) =>
    catalog.account_kinds.find((option) => option.value === kind)?.label ?? kind;

  return (
    <>
      <div className="mb-8">
        <PageHeader
          title="Cuentas"
          lead={
            declaredAny
              ? "Lo que tienes y lo que debes."
              : "Dónde vive tu plata: la cuenta del banco, la tarjeta, el efectivo."
          }
          help={HELP}
          actions={
            declaredAny ? (
              <Link to="/cuentas/nueva" className={buttonClass("primary")}>
                <Plus className="size-4" />
                Nueva cuenta
              </Link>
            ) : null
          }
        />
      </div>

      {!declaredAny ? (
        <EmptyState />
      ) : (
        <div className="flex flex-col gap-8">
          {primary ? (
            <Position
              total={primary.total}
              assets={primary.assets}
              liabilities={primary.liabilities}
              currency={primary.currency}
              watched={watchedCount(open.accounts)}
            />
          ) : null}

          {others.length > 0 ? (
            <p className="-mt-5 text-faint text-xs">
              También tienes saldos en{" "}
              {others.map((figure) => figure.currency).join(", ")}. Se muestran aparte
              porque no hay tasa de cambio para sumarlos.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-medium text-sm">
              Tus cuentas
              <span className="rounded-full bg-surface-raised px-2 py-0.5 text-faint text-xs tabular-nums">
                {accounts.length}
              </span>
            </h2>
            <Tabs
              label="Qué cuentas ver"
              value={asked}
              options={SCOPE_TABS}
              onChange={showScope}
              compact
            />
          </div>

          {moved ? (
            <MovedNotice key={moved.count} moved={moved} onMoved={move} />
          ) : null}

          {accounts.length === 0 ? (
            <Card lift={false} className={cn(pending && "opacity-60")}>
              <p className="py-8 text-center text-muted text-sm">
                {scope === "closed"
                  ? "No has cerrado ninguna cuenta."
                  : "Cerraste todas tus cuentas. Míralas en «Cerradas», o declara una nueva."}
              </p>
            </Card>
          ) : (
            <section
              ref={list}
              aria-busy={pending}
              className={cn(
                // Stretched so a row's feet line up, except while a card has a
                // section open: its neighbour would grow by the whole panel.
                "grid grid-cols-1 gap-4 transition-opacity has-data-unfolded:items-start [&>*]:min-w-0 md:grid-cols-2",
                pending && "opacity-60",
              )}
            >
              {accounts.map((account, index) => (
                <div key={account.id} data-flip={account.id} className="grid">
                  <AccountCard
                    account={account}
                    kindLabel={labelOf(account.kind)}
                    index={index}
                    onMoved={move}
                  />
                </div>
              ))}
            </section>
          )}

          <GuideLink />
        </div>
      )}
    </>
  );
}

const HELP: PageHelp = {
  id: "cuentas",
  story: storyOf("traslado"),
  points: [
    "Las declaras tú: Finflow no entra a tu banco.",
    "Enlaza los últimos cuatro dígitos en «Alertas» y sus movimientos caen solos en esa cuenta.",
    "Un préstamo o una hipoteca se vigila, pero no resta de tu patrimonio.",
  ],
};

/** An account that has just been closed, or opened again. */
type Moved = { id: string; name: string; closed: boolean; count: number };

type OnMoved = (id: string, name: string, closed: boolean) => void;

function MovedNotice({ moved, onMoved }: { moved: Moved; onMoved: OnMoved }) {
  const reopen = useReopenAccount(moved.id);

  return moved.closed ? (
    <Said title={`Cerraste ${moved.name}.`}>
      <p>Sigue en «Cerradas», con sus movimientos y su saldo.</p>
      <Failure error={reopen.error} />
      <Button
        variant="ghost"
        className="mt-2 min-h-11 py-2 text-xs"
        busy={reopen.isPending ? "Reabriendo…" : false}
        onClick={() =>
          void reopen.mutateAsync().then(
            () => onMoved(moved.id, moved.name, false),
            () => undefined,
          )
        }
      >
        <RotateCcw className="size-3.5" aria-hidden />
        Reabrir
      </Button>
    </Said>
  ) : (
    <Said title={`${moved.name} está abierta otra vez.`} />
  );
}

/* ------------------------------------------------------------- sin cuentas */

/**
 * What somebody sees before they have declared anything.
 *
 * The one screen where the explanation *is* the content: an account is not a
 * connection to a bank and declaring one is not required, which is the
 * opposite of what every other finance app has taught people to expect. It
 * disappears for good the moment there is one account, because after that the
 * balances say it better than any paragraph.
 */
function EmptyState() {
  return (
    <div className="flex flex-col gap-4">
      <Card glow="accent" lift={false} className="relative overflow-hidden p-7 sm:p-9">
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent"
        />

        <div className="rise flex flex-col gap-5">
          <span
            aria-hidden
            className="pulse-ring grid size-14 place-items-center rounded-2xl bg-accent/15 ring-1 ring-accent/30"
          >
            <Wallet className="size-6 text-accent" />
          </span>

          <div>
            <h2 className="font-semibold text-xl tracking-tight">
              Todavía no tienes cuentas
            </h2>
            <p className="mt-2 max-w-2xl text-muted text-sm leading-relaxed">
              Una cuenta es cada sitio donde vive tu plata: tu cuenta de ahorros, tu
              tarjeta de crédito, el efectivo que cargas.{" "}
              <strong className="text-text">Finflow funciona sin ninguna</strong> — todo
              lo que llegue se registra igual, solo queda sin asignar. Declararlas es lo
              que convierte esa lista en saldos y patrimonio.
            </p>
          </div>
        </div>

        <ul className="mt-8 grid gap-5 sm:grid-cols-2">
          {PITCH.map(({ icon: Icon, title, body }, index) => (
            <li
              key={title}
              className="rise flex items-start gap-3"
              style={{ animationDelay: `${90 + index * 80}ms` }}
            >
              <span
                aria-hidden
                className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-ink"
              >
                <Icon className="size-4 text-cyan" />
              </span>
              <span className="min-w-0">
                <span className="block font-medium text-sm">{title}</span>
                <span className="mt-0.5 block text-muted text-sm leading-relaxed">
                  {body}
                </span>
              </span>
            </li>
          ))}
        </ul>

        <div
          className="rise mt-9 flex flex-col gap-3 sm:flex-row sm:items-center"
          style={{ animationDelay: "420ms" }}
        >
          <Link
            to="/cuentas/nueva"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent-solid px-5 py-3.5 font-semibold text-accent-ink text-sm transition-all duration-150 hover:brightness-108"
          >
            <Plus className="size-4" />
            Crear mi primera cuenta
          </Link>
          <Link
            to="/guias/cuentas-y-movimientos"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-5 py-3.5 text-muted text-sm transition-colors duration-150 hover:border-cyan/40 hover:text-text"
          >
            <BookOpen className="size-4" />
            Leer la guía primero
          </Link>
        </div>
      </Card>
    </div>
  );
}

const PITCH = [
  {
    icon: Sparkles,
    title: "Ordena lo que ya llegó",
    body: "Al declararla adopta los movimientos que estaban esperando por ella. No hay que reenviar nada.",
  },
  {
    icon: TrendingDown,
    title: "Te dice cuánto tienes y cuánto debes",
    body: "Lo que tienes suma y lo que debes resta. Eso es tu patrimonio, y sale de aquí.",
  },
  {
    icon: ShieldCheck,
    title: "No conecta con tu banco",
    body: "No pedimos claves ni entramos a ningún lado. Una cuenta es una etiqueta tuya, nada más.",
  },
  {
    icon: Radio,
    title: "La declaras tú, siempre",
    body: "Finflow nunca crea una sola. Si llega una alerta de una tarjeta que no declaraste, queda sin asignar.",
  },
];

/* ------------------------------------------------------------- con cuentas */

/**
 * One question, «¿cuánto tengo?», and the two figures its answer is made of.
 *
 * «Debes» says what it leaves out: a loan watched rather than counted sits in
 * the list below with a debt on it, and without that line the sum reads as one
 * that does not add up.
 */
function Position({
  total,
  assets,
  liabilities,
  currency,
  watched,
}: {
  total: string;
  assets: string;
  liabilities: string;
  currency: string;
  /** Open accounts kept outside every total. */
  watched: number;
}) {
  return (
    <section aria-label="Tu posición">
      <Card
        glow="violet"
        lift={false}
        className="rise flex flex-col gap-5 md:flex-row md:items-center md:justify-between md:gap-10"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-muted text-sm">Patrimonio</p>
          <CountUpMoney amount={total} currency={currency} size="lg" />
          <p className="text-faint text-xs">Lo que tienes menos lo que debes</p>
        </div>

        <div className="grid grid-cols-2 gap-4 border-line border-t pt-4 md:gap-10 md:border-t-0 md:border-l md:pt-0 md:pl-10">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-muted text-sm">Tienes</p>
            <CountUpMoney
              amount={assets}
              currency={currency}
              size="sm"
              tone="positive"
              className="font-semibold"
            />
            <p className="text-faint text-xs">Cuentas, efectivo e inversiones</p>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-muted text-sm">Debes</p>
            <CountUpMoney
              amount={liabilities}
              currency={currency}
              size="sm"
              tone="negative"
              className="font-semibold"
            />
            {/* Loans and mortgages are watched, never counted (the catalogue's
                `informational`), so what is owed here is the cards. */}
            <p className="text-faint text-xs">
              {watched === 0
                ? "Tus tarjetas de crédito"
                : `Tus tarjetas; sin ${watched === 1 ? "el crédito" : `los ${watched} créditos`} que solo vigilas`}
            </p>
          </div>
        </div>
      </Card>
    </section>
  );
}

/** Longer than a section takes to fold (`--time-panel`). */
const FOLDED_MS = 420;

/**
 * True from the moment a section opens until the last one has folded: the card
 * beside it is only stretched to match while neither is on the move.
 */
function useUnfolded(open: boolean): boolean {
  const [unfolded, setUnfolded] = useState(open);
  if (open && !unfolded) setUnfolded(true);

  useEffect(() => {
    if (open || !unfolded) return;
    const timer = window.setTimeout(() => setUnfolded(false), FOLDED_MS);
    return () => window.clearTimeout(timer);
  }, [open, unfolded]);

  return unfolded;
}

function AccountCard({
  account,
  kindLabel,
  index,
  onMoved,
}: {
  account: Account;
  kindLabel: string;
  index: number;
  onMoved: OnMoved;
}) {
  // Tone and caption both from the one place allowed to decide what a balance
  // means: a paid-off card must not read "Debes" beside a zero.
  const { tone, label } = describeBalance(
    account.balance,
    account.currency,
    account.category,
  );
  const owed = account.category === "liability";
  const closed = account.closed_at !== null;
  const copy = kindCopy(account.kind, kindLabel);
  const Icon = copy.icon;
  const attention = attentionOf(account);
  const shape = isFinanceable(account.kind);
  // One section at a time, so the notice above can open the one it names.
  const [open, setOpen] = useState<Section | null>(null);
  const toggle = (section: Section) =>
    setOpen((current) => (current === section ? null : section));
  const unfolded = useUnfolded(open !== null);

  return (
    <Card
      glow={closed ? "none" : owed ? "accent" : "cyan"}
      lift={false}
      className={cn(
        "rise relative flex flex-col gap-5 overflow-hidden",
        closed && "border-dashed",
      )}
      style={{ animationDelay: `${index * 60}ms` }}
      data-unfolded={unfolded ? "" : undefined}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent",
          closed ? "via-line" : owed ? "via-accent/50" : "via-cyan/50",
        )}
      />

      <div className="flex items-start gap-4">
        <span
          aria-hidden
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl ring-1",
            closed
              ? "bg-surface-raised text-faint ring-line"
              : owed
                ? "bg-accent/12 text-accent ring-accent/25"
                : "bg-cyan/12 text-cyan ring-cyan/25",
          )}
        >
          <Icon className="size-5" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {/* Two lines before it gives up: this is the card's title, and
                "Ahorros Bancolo…" on a phone is the one truncation nobody
                should have to accept. */}
            <span className="line-clamp-2 break-words">{account.name}</span>
            {closed ? (
              <span className="rounded-full border border-line px-2 py-0.5 text-[0.625rem] text-faint uppercase tracking-wider">
                Cerrada
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 line-clamp-2 text-faint text-xs">
            {copy.label}
            {account.bank ? (
              <>
                {" · "}
                <span className="capitalize">{account.bank}</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="text-right">
          <Money
            amount={account.balance}
            currency={account.currency}
            tone={tone}
            size="sm"
          />
          <p className="mt-0.5 text-faint text-xs">
            {account.informational ? "Saldo del crédito" : label}
          </p>
        </div>
      </div>

      {owed && !account.informational ? <CreditBar account={account} /> : null}

      {/* On the card and not folded away: right above this sits a «Debes»
          that leaves this figure out, and the two read as a contradiction
          until somebody is told which question each answers. */}
      {account.informational ? (
        <p className="flex items-start gap-2 rounded-xl border border-line bg-ink p-3 text-faint text-xs leading-relaxed">
          <Eye aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          Solo la vigilas: no suma ni resta en tu patrimonio ni en tus gastos.
        </p>
      ) : null}

      {attention ? (
        <AttentionNotice
          account={account}
          attention={attention}
          onLink={() => setOpen("alerts")}
          onRestate={() => setOpen("settings")}
        />
      ) : null}

      {account.closed_at !== null ? (
        <p className="text-faint text-xs">
          Cerrada el {formatDate(account.closed_at)}.
        </p>
      ) : null}

      <div className="flex flex-col gap-2.5">
        {canLinkAlerts(account.kind) ? (
          <Panel
            id={`${account.id}-alerts`}
            icon={Radio}
            summary="Alertas"
            badge={account.instruments.length}
            open={open === "alerts"}
            onToggle={() => toggle("alerts")}
          >
            <Instruments account={account} />
          </Panel>
        ) : null}
        {shape === null ? null : (
          <Panel
            id={`${account.id}-financing`}
            icon={Percent}
            summary={financingSummary(account, shape)}
            open={open === "financing"}
            onToggle={() => toggle("financing")}
          >
            <Financing account={account} />
          </Panel>
        )}
        <Panel
          id={`${account.id}-settings`}
          icon={Pencil}
          summary="Ajustes de la cuenta"
          open={open === "settings"}
          onToggle={() => toggle("settings")}
        >
          <Settings account={account} onMoved={onMoved} />
        </Panel>
      </div>

      {account.movements_applied === 0 ? (
        <p className="mt-auto text-faint text-xs">
          Todavía no se le ha asignado ningún movimiento.
        </p>
      ) : (
        <Link
          to="/transacciones"
          search={{ account: account.id }}
          className="-my-3 mt-auto flex min-h-11 items-center gap-1.5 self-start text-cyan text-sm transition-colors hover:text-text"
        >
          {account.movements_applied === 1
            ? "Ver su movimiento"
            : `Ver sus ${account.movements_applied} movimientos`}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )}
    </Card>
  );
}

/**
 * What a loan or an investment costs or yields, and the way to the screen
 * that keeps it.
 *
 * The gap it names is invisible otherwise: a mortgage declared with a balance
 * and no terms looks complete, its number falls by exactly what is paid, and
 * it is wrong every month by the interest nobody charged. Once the terms
 * exist it says the rate, the one figure worth checking against a contract.
 */
function Financing({ account }: { account: Account }) {
  const shape = isFinanceable(account.kind);
  if (shape === null) return null;

  const terms = account.loan ?? account.investment ?? null;

  // The rate is already on the panel's line; this says what it does.
  return (
    <>
      <p className="text-muted text-sm">
        {terms === null
          ? shape === "loan"
            ? "Sin la tasa y los seguros, este saldo baja exactamente lo que pagas, y una deuda no funciona así."
            : "Con la tasa pactada, Finflow abona los rendimientos en cada corte."
          : "Lo que cobra o rinde cada corte queda como movimientos, así el saldo sigue siendo la suma de cosas que puedes ver."}
      </p>

      <Link
        to="/cuentas/$accountId/financiacion"
        params={{ accountId: account.id }}
        className="-my-2 inline-flex min-h-11 items-center gap-1.5 self-start text-cyan text-sm transition-colors hover:text-text"
      >
        {terms === null ? "Registrar las condiciones" : "Ver la tabla y actualizar"}
        <ArrowRight className="size-3.5" />
      </Link>
    </>
  );
}

/**
 * How much of the card is spent, when both figures exist.
 *
 * `available` is signed and may be null: null means no limit was declared,
 * and zero would mean "nothing left", which is a different fact.
 */
function CreditBar({ account }: { account: Account }) {
  if (account.credit_limit === null || account.available === null) return null;

  const limit = toChartValue(account.credit_limit);
  if (limit === 0) return null;

  /*
   * An overpaid card carries a negative balance — money in your favour, and
   * `toChartValue` takes the absolute value. Without this the bar would fill
   * as if the card were drawn, right above a caption saying the opposite.
   */
  const used =
    signOf(account.balance) < 0
      ? 0
      : Math.min(1, toChartValue(account.balance) / limit);

  const percent = Math.round(used * 100);

  return (
    <div className="flex flex-col gap-2">
      <div
        role="progressbar"
        aria-label="Cupo usado"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent} % del cupo usado`}
        className="h-1.5 overflow-hidden rounded-full bg-surface-raised"
      >
        <div
          className="share-bar h-full rounded-full bg-gradient-to-r from-accent to-violet"
          style={{ "--share": used } as CSSProperties}
        />
      </div>
      <p className="flex flex-wrap items-baseline gap-x-1.5 text-faint text-xs">
        Te quedan
        <Money
          amount={account.available}
          currency={account.currency}
          size="sm"
          className="text-text text-xs"
        />
        de un cupo de
        <Money
          amount={account.credit_limit}
          currency={account.currency}
          size="sm"
          className="text-xs"
        />
      </p>
    </div>
  );
}

type Section = "alerts" | "financing" | "settings";

/** One foldable section at the bottom of a card, opened by the card. */
function Panel({
  id,
  icon: Icon,
  summary,
  badge,
  open,
  onToggle,
  children,
}: {
  id: string;
  icon: ComponentType<{ className?: string }>;
  summary: string;
  badge?: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-ink/60">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        className="press press-wide flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left hover:bg-surface-raised"
      >
        <Icon className="size-3.5 shrink-0 text-faint" />
        <span className="min-w-0 flex-1 truncate text-muted text-xs">{summary}</span>
        {badge === undefined ? null : (
          <span className="rounded-full bg-surface-raised px-1.5 text-[0.625rem] text-muted tabular-nums">
            {badge}
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={cn(
            "chevron-turn size-3.5 shrink-0 text-faint",
            open && "rotate-180",
          )}
        />
      </button>

      <Collapse id={id} open={open}>
        <div className="flex flex-col gap-4 border-line border-t p-3.5">{children}</div>
      </Collapse>
    </div>
  );
}

/**
 * The financing panel's line. Neutral while the terms are missing — the
 * notice above the panels already says so, with its action — and the rate
 * once they exist, the one figure worth checking against a contract.
 */
function financingSummary(account: Account, shape: "loan" | "investment"): string {
  const terms = account.loan ?? account.investment ?? null;
  if (terms === null) return shape === "loan" ? "Intereses y seguros" : "Rendimiento";

  const rate = account.loan?.rate ?? account.investment?.rate ?? null;
  return rate === null
    ? `Su valor lo registras tú · corte el ${terms.statement_day}`
    : `${toPercent(rate.value)} % ${
        RATE_BASIS_COPY[rate.basis]?.label ?? rate.basis
      } · corte el ${terms.statement_day}`;
}

/**
 * The one thing this account still needs, said first and with its action.
 *
 * Without it, an account nothing reaches looks exactly like one that works:
 * the alerts that should land here wait unassigned, and nothing on the card
 * says so.
 */
function AttentionNotice({
  account,
  attention,
  onLink,
  onRestate,
}: {
  account: Account;
  attention: NonNullable<ReturnType<typeof attentionOf>>;
  onLink: () => void;
  onRestate: () => void;
}) {
  if (attention.kind === "below-zero") {
    return (
      <Notice
        tone="warn"
        icon={TriangleAlert}
        title="Esta cuenta no puede estar en negativo"
      >
        <p>
          {account.kind === "cash"
            ? "Falta registrar plata que te entró, o lo que tenías al empezar no era eso."
            : "Tu banco no lo permite: a Finflow le falta un ingreso que nunca vio, o el saldo de partida no era el real."}
        </p>
        <div className="mt-1 flex flex-wrap gap-x-4">
          {canLinkAlerts(account.kind) ? (
            <Link
              to="/transacciones"
              search={{ unassigned: true }}
              className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-cyan hover:underline"
            >
              Ver movimientos sin asignar
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}
          <button
            type="button"
            onClick={onRestate}
            className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-cyan hover:underline"
          >
            Corregir el saldo
            <ArrowRight className="size-3.5" aria-hidden />
          </button>
        </div>
      </Notice>
    );
  }

  if (attention.kind === "terms") {
    return (
      <Notice
        tone="warn"
        icon={Percent}
        title={
          attention.shape === "loan"
            ? "Falta decir qué intereses te cobran"
            : "Falta decir cómo rinde"
        }
      >
        <Link
          to="/cuentas/$accountId/financiacion"
          params={{ accountId: account.id }}
          className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-cyan hover:underline"
        >
          Registrar las condiciones
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </Notice>
    );
  }

  return (
    <Notice tone="warn" icon={Radio} title="Ninguna alerta cae aquí todavía">
      <button
        type="button"
        onClick={onLink}
        className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-cyan hover:underline"
      >
        Enlazar su tarjeta o cuenta
        <ArrowRight className="size-3.5" aria-hidden />
      </button>
    </Notice>
  );
}

/**
 * The names this account's alerts arrive under, and the way to add another.
 *
 * The silent failure this exists for: one real account emails as a card for
 * purchases and as an account number for transfers, under different last four
 * digits. Link only one and half its movements wait forever, with nothing on
 * screen to say why. So the panel says what it is *for* rather than counting
 * the keys — "3 formas de llegar" named the mechanism to somebody who has no
 * reason to know there is one.
 */
function Instruments({ account }: { account: Account }) {
  const count = account.instruments.length;
  // The one just linked, pointed at once it is in the list.
  const [linked, setLinked] = useState<string | null>(null);
  // How many have been taken off: the row that asked goes with its card.
  const [gone, setGone] = useState(0);
  const farewell = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (gone > 0) farewell.current?.focus({ preventScroll: true });
  }, [gone]);

  return (
    <>
      <p className="text-muted text-sm">
        Las alertas solo traen el banco, si fue tarjeta o cuenta y los últimos cuatro
        dígitos. Enlázalos y sus movimientos caen en{" "}
        <strong className="text-text">{account.name}</strong>.
      </p>

      {count > 0 ? (
        <ul className="flex flex-col gap-2">
          {account.instruments.map((instrument) => (
            <InstrumentRow
              key={instrument}
              account={account}
              instrument={instrument}
              fresh={instrument === linked}
              onUnlinked={() => setGone((times) => times + 1)}
            />
          ))}
        </ul>
      ) : null}

      {gone > 0 ? (
        <p
          ref={farewell}
          key={gone}
          role="status"
          tabIndex={-1}
          className="rise flex items-center gap-1.5 text-incoming text-xs focus:outline-none"
        >
          <Check className="size-3.5" aria-hidden />
          Desenlazada. Sus movimientos quedaron sin asignar.
        </p>
      ) : null}

      {account.closed_at === null ? (
        <LinkInstrumentForm account={account} onLinked={setLinked} />
      ) : (
        <p className="text-faint text-xs">
          Está cerrada, así que no adopta movimientos nuevos y no tiene sentido
          enlazarle más alertas.
        </p>
      )}
    </>
  );
}

/**
 * One linked card, and the way to take it back off this account.
 *
 * Unlinking is not a tidy-up: the movements that arrived under this card go
 * back to unassigned, so the warning says so before anything happens. That is
 * also what makes it useful — it is the first half of moving a card to the
 * account it should have been on, and the second half is linking it there.
 *
 * The three parts are read back out of the stored key rather than kept
 * separately, because that key is what the API published. One it cannot read
 * is shown without the control instead of guessing at it.
 */
function InstrumentRow({
  account,
  instrument,
  fresh,
  onUnlinked,
}: {
  account: Account;
  instrument: string;
  fresh: boolean;
  onUnlinked: () => void;
}) {
  const unlink = useUnlinkInstrument(account.id);
  const parts = parseInstrument(instrument);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (fresh) row.current?.focus({ preventScroll: true });
  }, [fresh]);

  return (
    <li
      ref={row}
      tabIndex={-1}
      className={cn(
        "relative rounded-lg border border-line bg-surface text-xs focus:outline-none",
        fresh && "arrived before:inset-x-0",
      )}
    >
      <p className="flex min-h-11 items-center pr-12 pl-2.5">
        {describeInstrument(instrument)}
      </p>

      {parts === null ? null : (
        <AskFirst
          tone="warn"
          label={<Trash2 className="size-3.5" aria-hidden />}
          name={`Desenlazar ${describeInstrument(instrument)}`}
          className="absolute top-0 right-0 size-11 rounded-lg p-0 text-faint hover:bg-outgoing/10 hover:text-outgoing"
          question={`¿Desenlazar ${describeInstrument(instrument)}?`}
          yes="Sí, desenlazar"
          working="Desenlazando…"
          onYes={async () => {
            await unlink.mutateAsync({
              bank: parts.bank,
              instrument_kind: parts.kind as InstrumentKind,
              last_four: parts.lastFour,
            });
            onUnlinked();
          }}
        >
          <p>
            Sus movimientos vuelven a quedar sin asignar y el saldo de{" "}
            <strong className="text-text">{account.name}</strong> baja lo que ellos
            aportaban. Para moverlos a otra cuenta, enlaza ahí la misma tarjeta.
          </p>
        </AskFirst>
      )}
    </li>
  );
}

function LinkInstrumentForm({
  account,
  onLinked,
}: {
  account: Account;
  onLinked: (instrument: string | null) => void;
}) {
  // Already in the cache: the route loads it, so this suspends on nothing.
  const { data: catalog } = useSuspenseQuery(financialCatalogQuery);
  const link = useLinkInstrument(account.id);
  const [bank, setBank] = useState(account.bank ?? "");
  const [kind, setKind] = useState("");
  const [lastFour, setLastFour] = useState("");
  const [applied, setApplied] = useState<number | null>(null);

  const ready = bank.trim() !== "" && kind !== "" && /^\d{4,}$/.test(lastFour.trim());

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || link.isPending) return;

    // Cleared first: a failed retry must not sit beside the previous
    // attempt's "adopted N movements".
    setApplied(null);
    onLinked(null);
    const before = account.movements_applied;
    try {
      const updated = await link.mutateAsync({
        bank: bank.trim(),
        instrument_kind: kind as InstrumentKind,
        last_four: lastFour.trim(),
      });
      setApplied(updated.movements_applied - before);
      onLinked(
        updated.instruments.find((each) => !account.instruments.includes(each)) ?? null,
      );
      setKind("");
      setLastFour("");
    } catch {
      // `link.error` carries it and the form reports it below.
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Banco"
          placeholder="Bancolombia"
          maxLength={512}
          value={bank}
          onChange={(event) => setBank(event.target.value)}
        />
        <Field
          label="Últimos cuatro"
          inputMode="numeric"
          placeholder="0530"
          value={lastFour}
          onChange={(event) => setLastFour(event.target.value)}
        />
      </div>

      <Select
        label="¿Cómo llegan esas alertas?"
        placeholder="Elige una"
        value={kind}
        onChange={(event) => setKind(event.target.value)}
        // The vocabulary comes from the API — these are the only words that
        // ever appear in an alert, and a list copied here would drift.
        options={catalog.instrument_kinds.map((option) => ({
          value: option.value,
          label: instrumentLabel(option.value, option.label),
        }))}
      />

      <Failure error={link.error} />

      {applied !== null ? (
        <p
          role="status"
          className="rise flex items-center gap-1.5 text-incoming text-xs"
        >
          <Check className="size-3.5" />
          {applied > 0
            ? `Enlazada. Adoptó ${applied} ${applied === 1 ? "movimiento" : "movimientos"} que estaban esperando.`
            : "Enlazada. Desde ahora sus alertas caen en esta cuenta."}
        </p>
      ) : null}

      <Button
        type="submit"
        variant="ghost"
        className="min-h-11 self-start py-2 text-xs"
        disabled={!ready}
        busy={link.isPending ? "Enlazando…" : false}
      >
        Enlazar{" "}
        {kind === "" ? "otra tarjeta o cuenta" : instrumentLabel(kind).toLowerCase()}
      </Button>
    </form>
  );
}

/* ------------------------------------------------------------------ ajustes */

/** The three things about an account that are the owner's to change, and the end of it. */
function Settings({ account, onMoved }: { account: Account; onMoved: OnMoved }) {
  const owed = account.category === "liability";

  return (
    <>
      <RenameForm account={account} />
      <BalanceForm account={account} />
      {owed ? <CreditLimitForm account={account} /> : null}
      {account.closed_at === null ? (
        <CloseForm account={account} onMoved={onMoved} />
      ) : (
        <ReopenForm account={account} onMoved={onMoved} />
      )}
    </>
  );
}

/** Shared shell for the little one-field forms below. */
function EditRow({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-line border-t pt-4 first:border-0 first:pt-0">
      <p className="flex items-center gap-2 font-medium text-xs">
        <Icon className="size-3.5 shrink-0 text-faint" />
        {title}
      </p>
      <p className="text-faint text-xs leading-relaxed">{hint}</p>
      {children}
    </div>
  );
}

function Saved({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rise flex items-center gap-1.5 text-incoming text-xs">
      <Check className="size-3.5" />
      {children}
    </p>
  );
}

function RenameForm({ account }: { account: Account }) {
  const rename = useRenameAccount(account.id);
  const [name, setName] = useState(account.name);
  const [saved, setSaved] = useState(false);

  const issue = nameIssue(name);
  const changed = name.trim() !== account.name;
  const canSave = issue === undefined && changed && !rename.isPending;

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaved(false);
    try {
      const next = await rename.mutateAsync({ name: name.trim() });
      setName(next.name);
      setSaved(true);
    } catch {
      // `rename.error` carries it shown below.
    }
  }

  return (
    <EditRow
      icon={Pencil}
      title="Nombre"
      hint="Solo cómo la llamas. No mueve saldos ni movimientos."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <Field
          label="Nombre de la cuenta"
          value={name}
          error={changed ? issue : undefined}
          maxLength={120}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
        />
        <Failure error={rename.error} />
        {saved && !changed ? <Saved>Nombre guardado.</Saved> : null}
        <Button
          type="submit"
          variant="ghost"
          className="min-h-11 self-start py-2 text-xs"
          disabled={!changed || issue !== undefined}
          busy={rename.isPending ? "Guardando…" : false}
        >
          Guardar nombre
        </Button>
      </form>
    </EditRow>
  );
}

/**
 * Restating the balance: the figure the bank shows today, not a movement.
 *
 * The backend solves the opening balance backwards from the movements already
 * on record, so nothing in the transaction list changes and every row still
 * counts exactly once. That is the whole point, and it is also the thing that
 * needs saying on screen — otherwise this reads like a way to invent money.
 */
function BalanceForm({ account }: { account: Account }) {
  const restate = useRestateBalance(account.id);
  const [balance, setBalance] = useState(() => formatAmountInput(account.balance));
  const [saved, setSaved] = useState(false);

  const issue = balanceIssue(plainAmount(balance), account.kind);
  const changed = balance.trim() !== formatAmountInput(account.balance);
  const canSave = issue === undefined && changed && !restate.isPending;
  const owed = account.category === "liability";

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaved(false);
    try {
      const next = await restate.mutateAsync({ balance: plainAmount(balance) });
      setBalance(formatAmountInput(next.balance));
      setSaved(true);
    } catch {
      // `restate.error` carries it shown below.
    }
  }

  return (
    <EditRow
      icon={Scale}
      title="Saldo"
      hint={
        owed
          ? "Lo que la tarjeta debe hoy, según tu banco. No crea ningún movimiento: Finflow recalcula el saldo de partida para que las compras que ya tiene sigan cuadrando."
          : "Lo que la cuenta tiene hoy, según tu banco. No crea ningún movimiento: Finflow recalcula el saldo de partida para que lo que ya tiene siga cuadrando."
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <AmountField
          signed
          label={owed ? "¿Cuánto debe hoy?" : "¿Cuánto tiene hoy?"}
          placeholder="0"
          value={balance}
          error={changed ? issue : undefined}
          onChange={(value) => {
            setBalance(value);
            setSaved(false);
          }}
        />
        <Failure error={restate.error} />
        {saved && !changed ? (
          <Saved>Saldo corregido. Ningún movimiento se tocó.</Saved>
        ) : null}
        <Button
          type="submit"
          variant="ghost"
          className="min-h-11 self-start py-2 text-xs"
          disabled={!changed || issue !== undefined}
          busy={restate.isPending ? "Guardando…" : false}
        >
          Corregir saldo
        </Button>
      </form>
    </EditRow>
  );
}

/** Only a liability has one; sending a limit on an asset is a 422, not a no-op. */
function CreditLimitForm({ account }: { account: Account }) {
  const setLimit = useSetCreditLimit(account.id);
  const shown = (stored: string | null) =>
    stored === null ? "" : formatAmountInput(stored);
  const [limit, setLimit_] = useState(() => shown(account.credit_limit));
  const [saved, setSaved] = useState(false);

  const issue = creditLimitIssue(plainAmount(limit));
  const changed = limit.trim() !== shown(account.credit_limit);
  const canSave = issue === undefined && changed && !setLimit.isPending;

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaved(false);
    try {
      // Empty clears it: the endpoint takes the whole fact, so "no limit" is
      // a value that has to be sent rather than a field left out.
      const next = await setLimit.mutateAsync({
        credit_limit: limit.trim() === "" ? null : plainAmount(limit),
      });
      setLimit_(shown(next.credit_limit));
      setSaved(true);
    } catch {
      // `setLimit.error` carries it shown below.
    }
  }

  return (
    <EditRow
      icon={CreditCard}
      title="Cupo"
      hint="El máximo que el banco te deja deber. Es lo que permite mostrar cuánto te queda disponible. Déjalo vacío para quitarlo."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <AmountField
          label="Cupo total"
          placeholder="Sin cupo declarado"
          value={limit}
          error={changed ? issue : undefined}
          onChange={(value) => {
            setLimit_(value);
            setSaved(false);
          }}
        />
        <Failure error={setLimit.error} />
        {saved && !changed ? <Saved>Cupo guardado.</Saved> : null}
        <Button
          type="submit"
          variant="ghost"
          className="min-h-11 self-start py-2 text-xs"
          disabled={!changed || issue !== undefined}
          busy={setLimit.isPending ? "Guardando…" : false}
        >
          Guardar cupo
        </Button>
      </form>
    </EditRow>
  );
}

/**
 * Closing, behind a question. What it has to say is the consequence somebody
 * would not guess: alerts from its card keep arriving and land unassigned,
 * because a closed account takes no movements.
 */
function CloseForm({ account, onMoved }: { account: Account; onMoved: OnMoved }) {
  const close = useCloseAccount(account.id);

  return (
    <EditRow
      icon={Archive}
      title="Cerrar la cuenta"
      hint="Deja de recibir movimientos nuevos. No se borra: sus movimientos y su saldo siguen ahí, explicando lo que ya pasó."
    >
      <AskFirst
        variant="ghost"
        tone="warn"
        label={
          <>
            <Archive className="size-3.5" aria-hidden />
            Cerrar cuenta
          </>
        }
        question={`¿Cerrar ${account.name}?`}
        yes="Sí, cerrarla"
        working="Cerrando…"
        onYes={async () => {
          await close.mutateAsync();
          onMoved(account.id, account.name, true);
        }}
      >
        Si su tarjeta sigue enviando alertas, esos movimientos quedarán sin asignar.
        Puedes volver a abrirla cuando quieras.
      </AskFirst>
    </EditRow>
  );
}

/** The way back from a closure that turned out to be wrong. */
function ReopenForm({ account, onMoved }: { account: Account; onMoved: OnMoved }) {
  const reopen = useReopenAccount(account.id);

  return (
    <EditRow
      icon={Lock}
      title="Cuenta cerrada"
      hint="No recibe movimientos nuevos, pero sigue explicando los que ya tiene y su saldo sigue contando en tu patrimonio."
    >
      <p className="text-faint text-xs leading-relaxed">
        Al reabrirla vuelve a la lista de cuentas abiertas y sus alertas caen otra vez
        aquí. Nada de lo que ya tiene cambia: la historia nunca se fue.
      </p>
      <Failure error={reopen.error} />
      <Button
        variant="ghost"
        className="min-h-11 self-start py-2 text-xs"
        busy={reopen.isPending ? "Reabriendo…" : false}
        onClick={() =>
          void reopen.mutateAsync().then(
            () => onMoved(account.id, account.name, false),
            () => undefined,
          )
        }
      >
        <RotateCcw className="size-3.5" aria-hidden />
        Volver a abrirla
      </Button>
    </EditRow>
  );
}

function GuideLink() {
  // A line, not a card: it is the way to the long answer, and a card the
  // size of an account weighed as much as the accounts above it.
  return (
    <Link
      to="/guias/cuentas-y-movimientos"
      className="-my-2 inline-flex min-h-11 items-center gap-2 self-start text-muted text-sm transition-colors hover:text-text"
    >
      <BookOpen className="size-4 text-cyan" aria-hidden />
      ¿Algo no cuadra? Lee la guía de cuentas y movimientos
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}
