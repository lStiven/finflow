/**
 * What is going to be charged, before it is charged.
 *
 * The screen for the spending that repeats: the rent, the gym, a subscription.
 * Declaring it here is what stops the balance this app shows from drifting away
 * from the real one, month after month, on the most predictable money there is.
 *
 * **Declaring a bill is not money.** No balance changes and no movement is
 * recorded: the figure at the top is a forecast.
 *
 * **Confirming a charge is**, and what gets paid is one charge of one month,
 * never the bill. That is why there are two views and not one list. «Este mes»
 * holds the charges, on their days, each answered where it stands. «Mis
 * facturas» holds the bills, and nothing there can pay anything.
 *
 * This file is the address, the loading and what outlives a view; the parts are
 * in `bills/`, and what has a right answer is in `bills/month.ts`.
 */

import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Check, Plus, Receipt, Sparkles, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  accountsQuery,
  type Bill,
  billsQuery,
  categoriesQuery,
  merchantsForFilterQuery,
  recurringQuery,
  useSettleDueCharges,
} from "@/api/queries";
import { BillList } from "@/bills/BillList";
import { BillSheet, type Editing } from "@/bills/BillSheet";
import { ListSkeleton } from "@/bills/BillsSkeleton";
import { MonthView, useDirection } from "@/bills/MonthView";
import { monthName, unansweredIn } from "@/bills/month";
import { Suggestions } from "@/bills/Suggestions";
import { AppShell } from "@/components/AppShell";
import { MonthBar } from "@/components/MonthBar";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Tabs } from "@/components/ui/Tabs";
import { storyOf } from "@/guides/stories";
import { cn } from "@/lib/cn";
import {
  currentMonthKey,
  formatIsoDayMonth,
  previousMonthKey,
  todayIso,
} from "@/lib/dates";

/**
 * Both in the address, so that back undoes a change of view or of month, and a
 * link to December opens December. Absent means this month's charges.
 */
type BillsSearch = { vista?: "facturas"; mes?: string };

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

export const Route = createFileRoute("/facturas")({
  beforeLoad: ({ context }) => {
    if (!context.session) throw redirect({ to: "/login" });
  },
  validateSearch: (raw: Record<string, unknown>): BillsSearch => ({
    ...(raw.vista === "facturas" && { vista: "facturas" as const }),
    ...(typeof raw.mes === "string" && MONTH_KEY.test(raw.mes) && { mes: raw.mes }),
  }),
  loaderDeps: ({ search }) => ({ mes: search.mes }),
  // Asked for early and waited for by nobody: the screen draws its own shape
  // while the bills arrive, and the lists the form offers never hold it up.
  loader: ({ context, deps }) => {
    const { queryClient } = context;
    const quietly = (asked: Promise<unknown>) => void asked.catch(() => {});

    quietly(queryClient.query(billsQuery(monthAsked(deps.mes))));
    quietly(queryClient.query({ ...accountsQuery("open"), staleTime: "static" }));
    quietly(queryClient.query({ ...categoriesQuery, staleTime: "static" }));
    quietly(queryClient.query(merchantsForFilterQuery));
    quietly(queryClient.query(recurringQuery));
  },
  component: BillsScreen,
});

/** The current month is asked for as such, and the server says which one it is. */
function monthAsked(mes: string | undefined): string | null {
  return mes === undefined || mes === currentMonthKey() ? null : mes;
}

const VIEWS = [
  { value: "mes", label: "Este mes" },
  { value: "facturas", label: "Mis facturas" },
] as const;

function BillsScreen() {
  const { vista, mes } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const today = todayIso();
  const current = currentMonthKey();
  const month = mes ?? current;
  const showing = vista ?? "mes";
  const from = useDirection(showing === "mes" ? 0 : 1);

  const settlement = useSettleDueCharges();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Editing>({ bill: null, id: 0 });
  const [declared, setDeclared] = useState<Bill | null>(null);

  const { data: view } = useQuery({
    ...billsQuery(monthAsked(mes)),
    // Without anything to draw the route's own error screen takes over, with
    // its retry; a refresh that fails leaves what was there.
    throwOnError: (_error, query) => query.state.data === undefined,
  });

  // Last month is only asked about from this one, and it is an aside: while it
  // loads, or if it fails, nothing is missing.
  const last = previousMonthKey(current);
  const { data: before } = useQuery({
    ...billsQuery(last),
    enabled: month === current && view !== undefined && view.bills.length > 0,
  });
  const unanswered =
    before && month === current && !answered.has(`previous:${last}`)
      ? unansweredIn(before)
      : 0;

  // Once per visit, as the screen opens. Nothing in this deployment can walk
  // every user on a schedule yet, so the charges that fell due while nobody
  // was looking are settled while somebody *is* — which is also the only
  // moment an undo is worth anything. The ref is what stops React's double
  // mount in development from asking twice.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    settlement.mutate();
  }, [settlement.mutate]);

  function edit(bill: Bill | null) {
    setDeclared(null);
    setEditing(({ id }) => ({ bill, id: id + 1 }));
    setSheetOpen(true);
  }

  function toMonth(next: string) {
    void navigate({
      search: next === current ? {} : { mes: next },
      resetScroll: false,
    });
  }

  const empty = view !== undefined && view.bills.length === 0;

  return (
    <AppShell>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Facturas"
          lead="Lo que se repite cada mes: cuánto falta y qué hay que hacer."
          help={HELP}
          actions={
            <Button onClick={() => edit(null)}>
              <Plus className="size-4" aria-hidden />
              Declarar una factura
            </Button>
          }
        />

        {declared ? (
          <div role="status">
            <Notice
              tone="success"
              icon={Check}
              title={`«${declared.name}» quedó declarada`}
              className="rise"
            >
              {declared.next_occurrence
                ? `Su próximo cobro es el ${formatIsoDayMonth(declared.next_occurrence.due_on)}. Declararla no movió plata.`
                : "Declararla no movió plata."}
            </Notice>
          </div>
        ) : null}

        {empty ? (
          <>
            <Empty />
            <Suggestions today={today} />
          </>
        ) : (
          <>
            {/* What is on screen, on one line: which view, and which month. */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Tabs
                label="Qué ver"
                value={showing}
                options={VIEWS}
                onChange={(next) =>
                  void navigate({
                    search: ({ mes: kept }) => ({
                      ...(next === "facturas" && { vista: next }),
                      ...(kept !== undefined && { mes: kept }),
                    }),
                    resetScroll: false,
                  })
                }
                className="sm:w-80"
              />
              {showing === "mes" ? (
                <MonthBar
                  month={month}
                  label={monthName(month, current)}
                  onChange={toMonth}
                  className="fade-in sm:w-60"
                />
              ) : null}
            </div>

            {/* What comes in sideways starts past the edge of a phone, and one
                frame of that is enough to leave the whole page wider. */}
            <div className="-mx-4 overflow-x-clip px-4">
              <div key={showing} className={cn(from && `step-in-${from}`)}>
                {showing === "mes" ? (
                  <MonthView
                    view={view}
                    month={month}
                    current={current}
                    today={today}
                    settlement={settlement.data}
                    answered={answered}
                    onAnswered={(key) => setAnswered((had) => new Set(had).add(key))}
                    onMonth={toMonth}
                    onEdit={edit}
                    previousUnanswered={
                      unanswered > 0 ? { month: last, count: unanswered } : null
                    }
                  />
                ) : view ? (
                  <BillList bills={view.bills} today={today} onEdit={edit} />
                ) : (
                  <Card lift={false} className="px-4 py-4 sm:px-6 sm:py-5">
                    <ListSkeleton />
                  </Card>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <BillSheet
        open={sheetOpen}
        editing={editing}
        onClose={() => setSheetOpen(false)}
        onSaved={(bill, isNew) => {
          setSheetOpen(false);
          setDeclared(isNew ? bill : null);
        }}
      />
    </AppShell>
  );
}

const HELP: PageHelp = {
  id: "facturas",
  story: storyOf("factura"),
  points: [
    {
      icon: Receipt,
      title: "Declarar no mueve plata",
      body: "Una factura avisa lo que viene. Ningún saldo cambia al declararla.",
    },
    {
      icon: Check,
      title: "Pagada es cuando cuenta",
      body: "Toca el círculo de un cobro para marcarlo como pagado: se registra el gasto y baja el saldo. Se puede deshacer.",
    },
    {
      icon: Zap,
      title: "El círculo dice quién la marca",
      body: "Punteado, tu banco cuando avise. Entero, tú. De color, se cobra sola: espera unos días por si tu banco avisa, y si encuentra el movimiento no agrega nada.",
    },
    {
      icon: Sparkles,
      title: "Propuestas",
      body: "Lo que se repite en tu historial aparece en «Mis facturas» para declararlo con un toque. Nada se declara sin ti.",
    },
  ],
};

function Empty() {
  return (
    <Card lift={false} className="flex flex-col items-center gap-3 py-12 text-center">
      <span
        aria-hidden
        className="grid size-12 place-items-center rounded-2xl bg-surface-raised"
      >
        <Receipt className="size-5 text-faint" />
      </span>
      <p className="font-semibold text-base">Declara la primera</p>
      <p className="max-w-xs text-muted text-sm leading-relaxed">
        El arriendo, el gimnasio, el streaming: lo que se repite. Declarar no mueve
        plata.
      </p>
    </Card>
  );
}
