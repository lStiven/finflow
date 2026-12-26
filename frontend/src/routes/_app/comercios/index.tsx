import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpDown, Check, Store, Tag, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  categoriesQuery,
  categoryUsageQuery,
  type MerchantFilters,
  type MerchantSort,
  merchantCatalogQuery,
  merchantsQuery,
} from "@/api/queries";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Pager } from "@/components/ui/Pager";
import { SearchBar } from "@/components/ui/SearchBar";
import { Select } from "@/components/ui/Select";
import { Tabs } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";
import { useTurn } from "@/lib/useTurn";
import { sortLabel } from "@/merchants/aliases";
import { CategorySheet } from "@/merchants/CategorySheet";
import { categoryLabel, categoryLabels } from "@/merchants/categories";
import { MerchantList } from "@/merchants/MerchantList";
import { useAskedSearch } from "@/navigation/useAskedSearch";

const PAGE_SIZE = 25;

const SORTS: MerchantSort[] = ["last_seen", "times_seen", "name"];

function isSort(value: unknown): value is MerchantSort {
  return SORTS.includes(value as MerchantSort);
}

/**
 * The filters live in the URL, like the movements list and for the same
 * reasons: the back button has to undo a filter rather than leave the screen,
 * and the loader can then fetch exactly what will be rendered.
 *
 * `review` is the one that is not really a filter but a mode — it is the
 * queue, and it is where this screen opens when there is anything in it.
 */
export type MerchantSearch = {
  search?: string;
  category?: string;
  sort?: MerchantSort;
  /** `true` shows only what has never been looked at. */
  review?: boolean;
  page?: number;
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function readSearch(raw: Record<string, unknown>): MerchantSearch {
  return {
    search: text(raw.search),
    category: text(raw.category),
    sort: isSort(raw.sort) ? raw.sort : undefined,
    review: raw.review === true || raw.review === "true" ? true : undefined,
    page: raw.page === undefined ? undefined : Math.max(1, Number(raw.page) || 1),
  };
}

export const Route = createFileRoute("/_app/comercios/")({
  validateSearch: readSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) =>
    Promise.all([
      context.queryClient.query({
        ...merchantsQuery(toFilters(deps)),
        staleTime: "static",
      }),
      context.queryClient.query({ ...merchantCatalogQuery, staleTime: "static" }),
      context.queryClient.query(categoriesQuery),
      context.queryClient.query(categoryUsageQuery),
    ]),
  component: MerchantsScreen,
});

function pageOf(search: MerchantSearch): number {
  return search.page ?? 1;
}

function toFilters(search: MerchantSearch): MerchantFilters {
  return {
    limit: PAGE_SIZE,
    offset: (pageOf(search) - 1) * PAGE_SIZE,
    search: search.search,
    category: search.category,
    sort: search.sort,
    needs_review: search.review,
  };
}

function MerchantsScreen() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  const { data: page } = useSuspenseQuery(merchantsQuery(toFilters(search)));
  const { data: catalog } = useSuspenseQuery(merchantCatalogQuery);
  // Not in the catalogue and it cannot be: half of this vocabulary is theirs.
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const labels = useMemo(() => categoryLabels(categories.categories), [categories]);

  // The controls answer the finger; the list stays, dimmed, until the next one
  // is here.
  const asked = useAskedSearch("/comercios", search, readSearch);
  const waiting = JSON.stringify(asked) !== JSON.stringify(readSearch(search));

  const [managing, setManaging] = useState(false);
  // What the last answer did, for as long as the list it was given on is up.
  const [reviewed, setReviewed] = useState<{ text: string; on: string } | null>(null);

  /**
   * Every filter change resets to the first page — page 4 of a new filter is
   * empty. Pushed rather than replaced, so back undoes the filter.
   */
  function apply(patch: Partial<MerchantSearch>) {
    void navigate({
      search: (previous) => ({ ...previous, ...patch, page: undefined }),
      resetScroll: false,
    });
  }

  const inQueue = search.review === true;
  const narrowed = search.search !== undefined || search.category !== undefined;
  const current = pageOf(search);
  const filters = JSON.stringify({ ...readSearch(search), page: undefined });
  const list = useRef<HTMLDivElement>(null);
  const turn = useTurn(filters, current, list);
  // Nothing at all, ever — the only case the explanation is for. Somebody who
  // has merchants but filtered them all away needs a different sentence.
  const nothingYet = page.total === 0 && !narrowed && !inQueue;
  const here = `${filters}${current}`;

  return (
    <>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Comercios"
          lead="El negocio real detrás del texto que escribe tu banco."
          help={HELP}
          actions={
            nothingYet ? null : (
              <Button
                variant="ghost"
                aria-haspopup="dialog"
                onClick={() => setManaging(true)}
              >
                <Tag className="size-4" aria-hidden />
                Tus categorías
              </Button>
            )
          }
        />

        {nothingYet ? (
          <FirstRun />
        ) : (
          <>
            <div className="flex flex-col gap-3">
              <Tabs
                label="Qué comercios ver"
                value={asked.review ? "review" : "all"}
                options={[
                  { value: "all", label: "Todos" },
                  {
                    value: "review",
                    // The global count: it does not move with a search, so it
                    // stays «how much is left» and not «of what you see».
                    label:
                      page.needs_review > 0
                        ? `Por revisar · ${page.needs_review}`
                        : "Por revisar",
                  },
                ]}
                onChange={(next) =>
                  apply({ review: next === "review" ? true : undefined })
                }
                className="sm:max-w-sm"
              />

              <div className="flex flex-col gap-2 lg:flex-row">
                <SearchBar
                  label="Buscar comercios"
                  placeholder="Busca un comercio…"
                  value={asked.search ?? ""}
                  onSubmit={(value) => apply({ search: value })}
                  className="min-w-0 flex-1"
                />
                <div className="grid grid-cols-2 gap-2 lg:w-104">
                  <Select
                    variant="toolbar"
                    icon={Tag}
                    label="Categoría"
                    placeholder="Todas"
                    value={asked.category ?? ""}
                    onChange={(event) =>
                      apply({ category: event.target.value || undefined })
                    }
                    options={categories.categories.map((option) => ({
                      value: option.value,
                      label: categoryLabel(option.value, option.label),
                    }))}
                  />
                  <Select
                    variant="toolbar"
                    icon={ArrowUpDown}
                    label="Orden"
                    value={asked.sort ?? "last_seen"}
                    onChange={(event) =>
                      apply({
                        sort: isSort(event.target.value)
                          ? event.target.value
                          : undefined,
                      })
                    }
                    options={catalog.sorts.map((option) => ({
                      value: option.value,
                      label: sortLabel(option.value, option.label),
                    }))}
                  />
                </div>
              </div>

              {/* One line that says how many there are, or what the last
                  answer did: a second one would push the list under a finger. */}
              <div className="flex min-h-11 items-center justify-between gap-3">
                <p role="status" className="min-w-0 text-sm">
                  {reviewed?.on === here ? (
                    <span
                      key={reviewed.text}
                      className="swap-in flex items-center gap-1.5 text-incoming"
                    >
                      <Check className="size-4 shrink-0" aria-hidden />
                      <span className="min-w-0">Listo: {reviewed.text}</span>
                    </span>
                  ) : (
                    <span className="text-muted">{countLine(page.total, search)}</span>
                  )}
                </p>
                {narrowed ? (
                  <Button
                    variant="quiet"
                    className="min-h-11 shrink-0 px-2 py-2 text-xs"
                    onClick={() => apply({ search: undefined, category: undefined })}
                  >
                    <X className="size-3.5" aria-hidden />
                    Limpiar
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="-mx-4 -mt-3 overflow-x-clip px-4">
              {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form, and this holds none */}
              <div
                ref={list}
                key={turn.count}
                role="group"
                aria-label="Comercios"
                tabIndex={-1}
                aria-busy={waiting}
                className={cn(
                  "transition-opacity focus:outline-none",
                  turn.from && `step-in-${turn.from}`,
                  waiting && "opacity-60",
                )}
              >
                <MerchantList
                  merchants={page.merchants}
                  filters={here}
                  inQueue={inQueue}
                  left={page.needs_review}
                  total={page.total}
                  labels={labels}
                  onReviewed={(text) => setReviewed({ text, on: here })}
                  onFirstPage={() => apply({})}
                  onSeeAll={() => void navigate({ search: {} })}
                />
              </div>
            </div>

            <Pager
              page={current}
              size={PAGE_SIZE}
              total={page.total}
              onTurn={(step) =>
                void navigate({
                  search: (previous) => ({
                    ...previous,
                    page: pageOf(previous) + step,
                  }),
                })
              }
            />
          </>
        )}
      </div>

      <CategorySheet open={managing} onClose={() => setManaging(false)} />
    </>
  );
}

const HELP: PageHelp = {
  id: "comercios",
  points: [
    "Aparecen solos: Finflow limpia el texto que escribe tu banco.",
    "Si un negocio salió dos veces, únelos y sus gastos se juntan.",
    "La categoría es del comercio: al cambiarla, cambian todos sus movimientos.",
  ],
};

function countLine(total: number, search: MerchantSearch): string {
  const many = `${total} ${total === 1 ? "comercio" : "comercios"}`;
  const filtered = search.search !== undefined || search.category !== undefined;

  return [
    many,
    search.review ? "sin revisar" : null,
    filtered ? "con estos filtros" : null,
  ]
    .filter((part) => part !== null)
    .join(" ");
}

/**
 * What somebody sees before a single alert has arrived.
 *
 * The explanation *is* the content here, because a merchant is the one thing
 * on this app nobody creates: they appear on their own out of the emails, and
 * a screen with an "Añadir comercio" button would be lying about that.
 */
function FirstRun() {
  return (
    <Card glow="cyan" lift={false} className="relative overflow-hidden p-7 sm:p-9">
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan/60 to-transparent"
      />
      <div className="rise flex flex-col gap-5">
        <span
          aria-hidden
          className="grid size-14 place-items-center rounded-2xl bg-cyan/15 ring-1 ring-cyan/30"
        >
          <Store className="size-6 text-cyan" />
        </span>
        <div>
          <h2 className="font-semibold text-xl tracking-tight">
            Todavía no hay comercios
          </h2>
          <p className="mt-2 max-w-2xl text-muted text-sm leading-relaxed">
            Estos no se crean a mano: aparecen solos.{" "}
            <strong className="text-text">
              Cada vez que llega una alerta de tu banco
            </strong>
            , Finflow lee el texto del negocio, lo limpia y lo agrupa con las otras
            formas en que ese mismo sitio se escribe. Cuando eso pase, este es el lugar
            para corregirle el nombre, la categoría, o decirle que dos son el mismo.
          </p>
        </div>
        <Link to="/conectar" className={cn(buttonClass(), "self-start")}>
          Conectar mi banco
        </Link>
      </div>
    </Card>
  );
}
