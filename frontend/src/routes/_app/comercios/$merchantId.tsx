import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Combine,
  Merge,
  Scissors,
  Store,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { type SubmitEvent, useId, useMemo, useRef, useState } from "react";
import {
  categoriesQuery,
  type MerchantAlias,
  type MerchantDetail,
  merchantQuery,
  merchantsForFilterQuery,
  summaryQuery,
  useConfirmMerchant,
  useEditMerchant,
  useMergeMerchants,
  useMoveAlias,
  useSplitAlias,
} from "@/api/queries";
import { Money } from "@/components/Money";
import { AskFirst } from "@/components/ui/AskFirst";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Said } from "@/components/ui/Said";
import { type Option, Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { useLeaving } from "@/lib/useLeaving";
import {
  aliasCountLabel,
  countGuesses,
  originCopy,
  statusLabel,
  timesSeenLabel,
} from "@/merchants/aliases";
import { CategoryPicker } from "@/merchants/CategoryPicker";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import {
  lastAliasBlocker,
  MAX_NAME_LENGTH,
  merchantNameIssue,
  newMerchantNameIssue,
} from "@/merchants/edits";

/**
 * `movement` is the movement this merchant was opened from, so the way back
 * leads to it rather than to the list it was never picked from.
 */
export type MerchantDetailSearch = {
  movement?: string;
};

export const Route = createFileRoute("/_app/comercios/$merchantId")({
  validateSearch: (raw: Record<string, unknown>): MerchantDetailSearch => ({
    movement:
      typeof raw.movement === "string" && raw.movement.trim() !== ""
        ? raw.movement
        : undefined,
  }),
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.query({
        ...merchantQuery(params.merchantId),
        staleTime: "static",
      }),
      context.queryClient.query(categoriesQuery),
      // The other merchants: what "mover a otro" and "fusionar" pick from.
      context.queryClient.query({ ...merchantsForFilterQuery, staleTime: "static" }),
      /*
       * What was actually spent here, which Merchant does not know: it counts
       * sightings of a name, never money. Grouped by merchant, the bucket key
       * *is* the merchant id, so one summary answers this screen.
       */
      context.queryClient.query({ ...summaryQuery("merchant"), staleTime: "static" }),
    ]),
  component: MerchantScreen,
});

function MerchantScreen() {
  const { merchantId } = Route.useParams();
  const { movement } = Route.useSearch();
  const navigate = useNavigate();
  const { data: merchant } = useSuspenseQuery(merchantQuery(merchantId));
  // The chip below holds a value and nothing else, so a category this person
  // wrote would render as `custom:mascotas` without the names beside it.
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const labels = categoryLabels(categories.categories);

  return (
    <>
      {/*
        Keyed on the merchant, not just rendered with it. Every form below is
        seeded from the merchant it opened on, and the router matches this
        screen by route id — so walking from one merchant to another (the
        links a move or a split hands out do exactly that) would reuse the
        same component and keep the previous one's drafts, right down to
        renaming B with A's name.
      */}
      <div key={merchant.id} className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <Button
          variant="quiet"
          className="-ml-2 -mb-3 min-h-11 self-start px-2 py-2 text-xs"
          onClick={() =>
            void (movement
              ? navigate({
                  to: "/transacciones/$transactionId",
                  params: { transactionId: movement },
                })
              : navigate({ to: "/comercios" }))
          }
        >
          <ArrowLeft className="size-3.5" />
          {movement ? "Volver al movimiento" : "Comercios"}
        </Button>

        <header className="flex items-start gap-4 pr-14 lg:pr-0">
          <span
            aria-hidden
            className={cn(
              "grid size-12 shrink-0 place-items-center rounded-xl ring-1",
              merchant.needs_review
                ? "bg-accent/12 text-accent ring-accent/25"
                : "bg-cyan/12 text-cyan ring-cyan/25",
            )}
          >
            <Store className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1
              key={merchant.display_name}
              className="swap-in font-semibold text-2xl tracking-tight"
            >
              {merchant.display_name}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-faint text-xs">
              <span className="rounded-full border border-line px-2 py-0.5">
                {labelFrom(labels, merchant.category)}
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5",
                  merchant.needs_review
                    ? "border border-accent/40 text-text"
                    : "bg-incoming/12 text-incoming",
                )}
              >
                {statusLabel(merchant.status)}
              </span>
              <span>
                Desde {formatDate(merchant.first_seen)} · último{" "}
                {formatDate(merchant.last_seen)}
              </span>
            </p>
          </div>
        </header>

        <Figures merchant={merchant} />

        <ReviewCard merchant={merchant} />

        <EditSection merchant={merchant} />
        <Spellings merchant={merchant} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ cifras */

/**
 * One figure, and it is money.
 *
 * `times_seen` counts appearances of the name and would read as an amount next
 * to an amount, so it goes in the sentence under it. What was spent comes from
 * Financial's summary: one figure per currency, all of them, because there is
 * no exchange rate anywhere to make them one.
 */
function Figures({ merchant }: { merchant: MerchantDetail }) {
  const { data: summary } = useSuspenseQuery(summaryQuery("merchant"));
  const spent = summary.groups.find((bucket) => bucket.key === merchant.id)?.totals;

  return (
    <Card
      lift={false}
      className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 py-4"
    >
      <div className="min-w-0">
        <p className="text-muted text-sm">Gastado aquí</p>
        {spent === undefined || spent.length === 0 ? (
          <p className="mt-1 font-medium text-base">Nada todavía</p>
        ) : (
          spent.map((total) => (
            <p key={total.currency} className="mt-1">
              <Money amount={total.outgoing} currency={total.currency} size="md" />
            </p>
          ))
        )}
        <p className="mt-1 text-faint text-xs">
          <span className="inline-block first-letter:uppercase">
            {timesSeenLabel(merchant.times_seen)}
          </span>
          {merchant.alias_count > 1
            ? `, con ${aliasCountLabel(merchant.alias_count)}`
            : ""}
        </p>
      </div>
      <Link
        to="/transacciones"
        search={{ merchant: merchant.id }}
        className="press -mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg text-cyan text-sm hover:text-text"
      >
        Ver sus movimientos
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </Card>
  );
}

/* ----------------------------------------------------------------- revisar */

/**
 * The one-tap way out of the review queue, with what it actually means.
 *
 * Confirming is not "this is correct" in the abstract — it is accepting the
 * guessed spellings below as belonging here. So the card counts them. Once
 * answered it folds into the one line that says so.
 */
function ReviewCard({ merchant }: { merchant: MerchantDetail }) {
  const confirm = useConfirmMerchant(merchant.id);
  const guesses = countGuesses(merchant.aliases);
  const pending = merchant.needs_review;
  // Whether it was waiting when somebody got here: one reviewed last week has
  // nothing to announce.
  const [waited] = useState(pending);
  const done = useRef<HTMLParagraphElement>(null);

  if (!waited && !pending) return null;

  return (
    <div>
      <Collapse open={pending}>
        <Card
          lift={false}
          className="flex flex-col gap-4 border-accent/30 sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1">
            <p className="font-medium">¿Es este el nombre y la categoría?</p>
            <p className="mt-1 text-muted text-sm leading-relaxed">
              Finflow los dedujo de tus alertas.
              {guesses > 0
                ? ` ${guesses === 1 ? "Una de las formas de escribirse es una conjetura" : `${guesses} de las formas de escribirse son conjeturas`}: míralas abajo antes de aceptar.`
                : ""}
            </p>
            <Failure error={confirm.error} />
          </div>
          <Button
            variant="ghost"
            className="shrink-0"
            busy={confirm.isPending ? "Guardando…" : false}
            onClick={() =>
              confirm.mutate(undefined, {
                onSuccess: () =>
                  window.setTimeout(
                    () => done.current?.focus({ preventScroll: true }),
                    0,
                  ),
              })
            }
          >
            <Check className="size-4" aria-hidden />
            Está bien así
          </Button>
        </Card>
      </Collapse>
      <p
        ref={done}
        role="status"
        tabIndex={-1}
        className="text-incoming text-sm focus:outline-none"
      >
        {pending ? null : (
          <span className="swap-in flex items-center gap-1.5">
            <Check className="size-4 shrink-0" aria-hidden />
            Revisado. Ya no está en la cola.
          </span>
        )}
      </p>
    </div>
  );
}

/* -------------------------------------------------------------- piezas ui */

/** The two rarer jobs of this screen, each closed until asked for. */
function Section({
  icon: Icon,
  title,
  hint,
  startsOpen = false,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  hint: ReactNode;
  startsOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startsOpen);
  const id = useId();

  return (
    <Card lift={false} className="px-5 py-2">
      <h2>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={id}
          className="press press-wide flex min-h-14 w-full items-center gap-3 rounded-lg text-left"
        >
          <Icon className="size-4 shrink-0 text-faint" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-sm">{title}</span>
            <span className="mt-0.5 block text-faint text-xs">{hint}</span>
          </span>
          <ChevronDown
            className={cn(
              "chevron-turn size-4 shrink-0 text-faint",
              open && "rotate-180",
            )}
            aria-hidden
          />
        </button>
      </h2>
      <Collapse id={id} open={open}>
        <div className="flex flex-col gap-4 pt-2 pb-3">{children}</div>
      </Collapse>
    </Card>
  );
}

/* ------------------------------------------------------- nombre y categoría */

/**
 * The name and the category, in one form because the endpoint takes them
 * together and because editing either one is what marks the merchant
 * reviewed. Sending only what changed keeps a rename from silently
 * re-asserting a category the user never looked at.
 */
function EditSection({ merchant }: { merchant: MerchantDetail }) {
  const edit = useEditMerchant(merchant.id);
  const [name, setName] = useState(merchant.display_name);
  const [category, setCategory] = useState(merchant.category);
  const told = useRef<HTMLParagraphElement>(null);
  const [saved, setSaved] = useState(false);

  const issue = merchantNameIssue(name);
  const nameChanged = name.trim() !== merchant.display_name;
  const categoryChanged = category !== merchant.category;
  const changed = nameChanged || categoryChanged;
  const canSave = issue === undefined && changed && !edit.isPending;

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaved(false);
    try {
      const next = await edit.mutateAsync({
        display_name: nameChanged ? name.trim() : undefined,
        category: categoryChanged ? category : undefined,
      });
      setName(next.display_name);
      setCategory(next.category);
      setSaved(true);
      // The button folds away now that nothing is left to save.
      told.current?.focus({ preventScroll: true });
    } catch {
      // `edit.error` carries it, shown below.
    }
  }

  return (
    <Card lift={false} className="flex flex-col gap-4">
      <div>
        <h2 className="font-medium text-sm">Nombre y categoría</h2>
        <p className="mt-1 text-faint text-xs leading-relaxed">
          Cambia lo que ves tú: el texto del banco se queda como está. La categoría es
          la de todos sus movimientos.
        </p>
      </div>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Field
          label="Nombre"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          error={nameChanged ? issue : null}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
        />
        <CategoryPicker
          value={category}
          onChange={(value) => {
            setCategory(value);
            setSaved(false);
          }}
        />
        <Failure error={edit.error} />
        {/* Together, so what is folded away leaves no gap behind it. */}
        <div>
          <Collapse open={changed || edit.isPending}>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                disabled={!canSave && !edit.isPending}
                busy={edit.isPending ? "Guardando…" : false}
              >
                <Check className="size-4" aria-hidden />
                Guardar
              </Button>
              {merchant.needs_review ? (
                <p className="min-w-0 flex-1 text-faint text-xs">
                  Guardar también lo da por revisado.
                </p>
              ) : null}
            </div>
          </Collapse>
          <p
            ref={told}
            role="status"
            tabIndex={-1}
            className="text-incoming text-sm focus:outline-none"
          >
            {saved && !changed ? (
              <span className="swap-in flex items-center gap-1.5">
                <Check className="size-4 shrink-0" aria-hidden />
                Guardado.
              </span>
            ) : null}
          </p>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ alias */

/**
 * Where a spelling ended up, once it is no longer on this merchant.
 *
 * Kept by the section rather than by the row that did it: moving or splitting
 * detaches the spelling, the mutation invalidates, and the row unmounts with
 * its own confirmation still inside it. A split in particular creates a
 * merchant whose only link would vanish with it.
 */
type Detached = {
  kind: "moved" | "split";
  /** The merchant it landed on — the target of a move, the one a split made. */
  merchant: MerchantDetail;
  rawText: string;
};

/**
 * The two rarer jobs, and what the last of them did.
 *
 * One notice between both: taking out the spelling a merge brought in leaves
 * «ya es parte de…» saying something that stopped being true.
 */
function Spellings({ merchant }: { merchant: MerchantDetail }) {
  const [detached, setDetached] = useState<Detached | null>(null);
  const [merged, setMerged] = useState<string | null>(null);

  return (
    <>
      <AliasSection
        merchant={merchant}
        detached={detached}
        onDetached={(result) => {
          setDetached(result);
          setMerged(null);
        }}
      />
      <MergeSection
        merchant={merchant}
        merged={merged}
        onMerged={(name) => {
          setMerged(name);
          setDetached(null);
        }}
      />
    </>
  );
}

/**
 * Every spelling this merchant answers to, and the two ways one can be wrong.
 *
 * This is the screen's real content. A user has no reason to know the system
 * groups names at all, so the list has to say what it is showing — the raw
 * text as the bank writes it — before it offers to take one away.
 */
function AliasSection({
  merchant,
  detached,
  onDetached,
}: {
  merchant: MerchantDetail;
  detached: Detached | null;
  onDetached: (result: Detached | null) => void;
}) {
  const guesses = countGuesses(merchant.aliases);
  // Guesses first: they are the only ones the user is being asked about, and
  // a queue that buries them under twenty certainties is not a queue.
  const aliases = useMemo(
    () =>
      [...merchant.aliases].sort((left, right) => {
        const byGuess =
          Number(originCopy(right.origin).guess) -
          Number(originCopy(left.origin).guess);
        return byGuess !== 0 ? byGuess : right.times_seen - left.times_seen;
      }),
    [merchant.aliases],
  );
  const rows = useLeaving(aliases, fingerprintOf);

  return (
    <Section
      icon={Combine}
      title="Cómo llega su nombre"
      hint={
        guesses > 0
          ? `${aliasCountLabel(merchant.alias_count)}, ${guesses === 1 ? "una es conjetura" : `${guesses} son conjeturas`}`
          : aliasCountLabel(merchant.alias_count)
      }
      // What it is being asked to check, when there is something to check.
      startsOpen={merchant.needs_review && guesses > 0}
    >
      <p className="text-faint text-xs leading-relaxed">
        Un mismo negocio se escribe de muchas formas en las alertas. Todas estas caen en{" "}
        <strong className="text-muted">{merchant.display_name}</strong>.
      </p>

      {detached ? (
        <Said
          key={detached.rawText}
          title={
            detached.kind === "moved"
              ? `Ahora es de ${detached.merchant.display_name}`
              : `Ya es ${detached.merchant.display_name}, un comercio aparte`
          }
        >
          Lo que llegue como <span className="font-mono">{detached.rawText}</span>{" "}
          cuenta allá.{" "}
          <Link
            to="/comercios/$merchantId"
            params={{ merchantId: detached.merchant.id }}
            className="text-cyan underline underline-offset-2"
          >
            Ver {detached.merchant.display_name}
          </Link>
        </Said>
      ) : null}

      <ul className="flex flex-col">
        {rows.map(({ item, leaving }) => (
          <li key={item.fingerprint}>
            <Collapse open={!leaving}>
              <div className="pb-2">
                <AliasRow merchant={merchant} alias={item} onDetached={onDetached} />
              </div>
            </Collapse>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const fingerprintOf = (alias: MerchantAlias) => alias.fingerprint;

function AliasRow({
  merchant,
  alias,
  onDetached,
}: {
  merchant: MerchantDetail;
  alias: MerchantAlias;
  onDetached: (detached: Detached | null) => void;
}) {
  const copy = originCopy(alias.origin);
  // Both ways of taking a spelling away are refused by the same rule, so the
  // row asks once and the fold below says it once.
  const blocker = lastAliasBlocker(merchant.alias_count);
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <div className="rounded-xl border border-line bg-ink/40 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* The bank's own text, in mono: it is a machine's string, not prose. */}
        <p className="min-w-0 break-words font-mono text-sm">{alias.raw_text}</p>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem]",
            copy.guess ? "bg-warn/15 text-warn" : "bg-surface-raised text-muted",
          )}
        >
          {copy.label}
        </span>
      </div>
      <p className="mt-1 text-faint text-xs">
        {timesSeenLabel(alias.times_seen)} · último {formatDate(alias.last_seen)}
      </p>
      <p className="mt-1.5 text-faint text-xs leading-relaxed">{copy.hint}</p>

      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="press mt-1 inline-flex min-h-11 items-center gap-2 rounded-lg text-cyan text-xs hover:text-text"
      >
        <Scissors className="size-3.5" aria-hidden />
        No es de este comercio
        <ChevronDown
          className={cn("chevron-turn size-3.5", open && "rotate-180")}
          aria-hidden
        />
      </button>
      <Collapse id={id} open={open}>
        <div className="flex flex-col gap-4 pt-1 pb-1">
          {blocker === undefined ? (
            <>
              <p className="text-faint text-xs leading-relaxed">
                Elige una de las dos. Queda fija: Finflow no la vuelve a adivinar, y
                para deshacerla hay que traerla de vuelta a mano.
              </p>
              <MoveAliasForm
                merchant={merchant}
                alias={alias}
                onDetached={onDetached}
              />
              <SplitAliasForm
                merchant={merchant}
                alias={alias}
                onDetached={onDetached}
              />
            </>
          ) : (
            /*
             * Said once, not twice. The rule refuses moving *and* splitting
             * for the same reason, so two disabled forms under one
             * explanation would be the same sentence said in two places.
             */
            <p className="text-faint text-xs leading-relaxed">{blocker}</p>
          )}
        </div>
      </Collapse>
    </div>
  );
}

/**
 * The merchants this one can hand a spelling to, or be merged with.
 *
 * A window over the hundred most recently seen, which is what the filter
 * query asks for. When it is a window rather than the whole list, the caller
 * says so — an option that is simply not there reads as a bug.
 */
function useOtherMerchants(merchantId: string): {
  options: Option[];
  capped: boolean;
} {
  const { data } = useSuspenseQuery(merchantsForFilterQuery);
  const others = data.merchants.filter((merchant) => merchant.id !== merchantId);
  return {
    options: others.map((merchant) => ({
      value: merchant.id,
      label: merchant.display_name,
    })),
    capped: data.total > data.merchants.length,
  };
}

function MoveAliasForm({
  merchant,
  alias,
  onDetached,
}: {
  merchant: MerchantDetail;
  alias: MerchantAlias;
  onDetached: (detached: Detached | null) => void;
}) {
  const move = useMoveAlias(merchant.id);
  const { options, capped } = useOtherMerchants(merchant.id);
  const [target, setTarget] = useState("");

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (target === "" || move.isPending) return;
    onDetached(null);
    try {
      // The response is the merchant it moved *to*, and the section above is
      // what reports it: this row is about to be unmounted by the refetch.
      const moved = await move.mutateAsync({
        fingerprint: alias.fingerprint,
        target_merchant_id: target,
      });
      onDetached({ kind: "moved", merchant: moved, rawText: alias.raw_text });
      setTarget("");
    } catch {
      // `move.error` carries it, shown below.
    }
  }

  if (options.length === 0) {
    return (
      <p className="border-line border-t pt-3 text-faint text-xs leading-relaxed">
        Para mover esta grafía a otro comercio hace falta que exista otro, y por ahora
        este es el único que tienes.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 border-line border-t pt-3">
      <Select
        label="Es de otro comercio que ya tienes"
        placeholder="Elige cuál"
        value={target}
        onChange={(event) => setTarget(event.target.value)}
        options={options}
        hint={
          capped ? "Se ofrecen los cien comercios vistos más recientemente." : undefined
        }
      />
      <Failure error={move.error} />
      <Button
        type="submit"
        variant="ghost"
        className="self-start"
        disabled={target === ""}
        busy={move.isPending ? "Moviendo…" : false}
      >
        Moverla allá
      </Button>
    </form>
  );
}

function SplitAliasForm({
  merchant,
  alias,
  onDetached,
}: {
  merchant: MerchantDetail;
  alias: MerchantAlias;
  onDetached: (detached: Detached | null) => void;
}) {
  const split = useSplitAlias(merchant.id);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");

  const issue = newMerchantNameIssue(name);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (issue !== undefined || split.isPending) return;
    onDetached(null);
    try {
      // The merchant this just created. Reported by the section above, which
      // outlives this row — otherwise the only link to it would unmount with
      // the spelling that is no longer here.
      const created = await split.mutateAsync({
        fingerprint: alias.fingerprint,
        display_name: name.trim() === "" ? undefined : name.trim(),
        category: category === "" ? undefined : category,
      });
      onDetached({ kind: "split", merchant: created, rawText: alias.raw_text });
      setName("");
      setCategory("");
    } catch {
      // `split.error` carries it, shown below.
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 border-line border-t pt-3">
      <p className="text-muted text-xs leading-relaxed">
        O es un negocio distinto que se llama parecido. Sácalo a comercio propio y todo
        lo que llegue con ese texto contará aparte.
      </p>
      <Field
        label="Nombre del comercio nuevo"
        placeholder={alias.raw_text}
        maxLength={MAX_NAME_LENGTH}
        value={name}
        hint="Si lo dejas vacío se queda con el texto del banco."
        error={issue}
        onChange={(event) => setName(event.target.value)}
      />
      <CategoryPicker
        placeholder="Decidir después"
        value={category}
        onChange={setCategory}
      />
      <Failure error={split.error} />
      <Button
        type="submit"
        variant="ghost"
        className="self-start"
        disabled={issue !== undefined}
        busy={split.isPending ? "Separando…" : false}
      >
        Sacarla a comercio propio
      </Button>
    </form>
  );
}

/* --------------------------------------------------------------- fusionar */

/**
 * Two records, one business — and the only action here that cannot be undone.
 *
 * Moving a spelling can be reversed by moving it back; a merge cannot, because
 * the absorbed merchant stops existing. That is what the confirmation step is
 * for, and what it has to name: which one survives.
 */
function MergeSection({
  merchant,
  merged,
  onMerged,
}: {
  merchant: MerchantDetail;
  merged: string | null;
  onMerged: (name: string | null) => void;
}) {
  const mergeMerchants = useMergeMerchants(merchant.id);
  const { options, capped } = useOtherMerchants(merchant.id);
  const [absorbed, setAbsorbed] = useState("");

  const chosen = options.find((option) => option.value === absorbed);

  return (
    <Section
      icon={Merge}
      title="Fusionar con otro comercio"
      hint="Si el mismo negocio quedó en dos fichas"
    >
      {merged ? (
        <Said key={merged} title={`${merged} ya es parte de ${merchant.display_name}`}>
          Sus movimientos y sus formas de escribirse están aquí.
        </Said>
      ) : null}
      {options.length === 0 ? (
        <p className="text-faint text-xs leading-relaxed">
          Este es el único comercio que tienes, así que no hay con qué fusionarlo.
        </p>
      ) : (
        <>
          <Select
            label="¿Cuál es el mismo negocio que este?"
            placeholder="Elige el comercio que desaparece"
            value={absorbed}
            onChange={(event) => {
              setAbsorbed(event.target.value);
              if (merged) onMerged(null);
            }}
            options={options}
            hint={
              capped
                ? "Se ofrecen los cien comercios vistos más recientemente."
                : undefined
            }
          />
          <AskFirst
            // Asked again from the start when another one is chosen.
            key={absorbed}
            label={
              <>
                <Merge className="size-4" aria-hidden />
                Fusionar
              </>
            }
            variant="ghost"
            className="text-sm"
            disabled={chosen === undefined}
            tone="warn"
            question={`¿Fusionar «${chosen?.label ?? ""}» con este?`}
            yes="Sí, fusionarlos"
            working="Fusionando…"
            onYes={async () => {
              const name = chosen?.label ?? "";
              await mergeMerchants.mutateAsync({ absorbed_merchant_id: absorbed });
              onMerged(name);
              setAbsorbed("");
            }}
          >
            <p>
              <strong className="text-text">{chosen?.label}</strong> deja de existir y
              todo lo suyo pasa a{" "}
              <strong className="text-text">{merchant.display_name}</strong>. No se
              puede deshacer.
            </p>
          </AskFirst>
        </>
      )}
    </Section>
  );
}
