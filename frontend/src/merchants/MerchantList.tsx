import { Link } from "@tanstack/react-router";
import { ChevronRight, Store, Tag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Merchant } from "@/api/queries";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { SuccessMark } from "@/components/ui/SuccessMark";
import { cn } from "@/lib/cn";
import { useFlip } from "@/lib/useFlip";
import { useLeaving } from "@/lib/useLeaving";
import { aliasCountLabel, timesSeenLabel } from "@/merchants/aliases";
import { labelFrom } from "@/merchants/categories";
import { type Nothing, whyEmpty } from "@/merchants/queue";
import { ReviewControls } from "@/merchants/ReviewControls";

const SLIDE = { duration: 360, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" };
const idOf = (merchant: Merchant) => merchant.id;

/**
 * The merchants of one page.
 *
 * Answering for one takes it out of the queue, and it is seen leaving: it says
 * what it was filed as, folds, and the focus is already on the next one, so a
 * queue is worked through without looking for the place again.
 */
export function MerchantList({
  merchants,
  filters,
  inQueue,
  left,
  total,
  labels,
  onReviewed,
  onFirstPage,
  onSeeAll,
}: {
  merchants: readonly Merchant[];
  /** What is being listed: another filter is another list. */
  filters: string;
  /** In «Por revisar» every row is unreviewed, so saying it again is noise. */
  inQueue: boolean;
  /** How many wait to be reviewed, whatever the filters are. */
  left: number;
  /** How many match, on whichever page they are. */
  total: number;
  labels: Record<string, string>;
  onReviewed: (message: string) => void;
  onFirstPage: () => void;
  onSeeAll: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const rows = useLeaving(merchants, idOf, filters);
  const [follow, setFollow] = useState<{ id: string | null; on: string } | null>(null);
  const empty = merchants.length === 0;
  useFlip(box, merchants.map(idOf).join("|"), SLIDE);

  // Straight away, not once the row is gone: the next answer can be given
  // while this one is still folding.
  useEffect(() => {
    if (!follow?.id) return;
    box.current
      ?.querySelector<HTMLElement>(
        `[data-flip="${CSS.escape(follow.id)}"] [data-focus]`,
      )
      ?.focus({ preventScroll: true });
  }, [follow]);

  return (
    <div ref={box} className="flex flex-col gap-3">
      {rows.length > 0 ? (
        <Card lift={false} className="p-0">
          <ul>
            {rows.map(({ item, leaving }, index) => (
              <li key={item.id} data-flip={item.id} className="group/row fade-in">
                <Collapse open={!leaving}>
                  <Row
                    merchant={item}
                    inQueue={inQueue}
                    labels={labels}
                    onReviewed={(message) => {
                      const next = [
                        ...rows.slice(index + 1),
                        ...rows.slice(0, index).reverse(),
                      ].find((row) => !row.leaving && row.item.needs_review);
                      setFollow({
                        id: inQueue ? (next?.item.id ?? null) : null,
                        on: filters,
                      });
                      onReviewed(message);
                    }}
                  />
                </Collapse>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {empty ? (
        <Empty
          why={whyEmpty({ inQueue, left, total })}
          inQueue={inQueue}
          answered={follow?.on === filters}
          onFirstPage={onFirstPage}
          onSeeAll={onSeeAll}
        />
      ) : null}
    </div>
  );
}

function Row({
  merchant,
  inQueue,
  // A row holds a value and nothing else, so a category this person wrote
  // would render as `custom:mascotas` without the names beside it.
  labels,
  onReviewed,
}: {
  merchant: Merchant;
  inQueue: boolean;
  labels: Record<string, string>;
  onReviewed: (message: string) => void;
}) {
  const link = useRef<HTMLAnchorElement>(null);
  const reviewing = merchant.needs_review;

  return (
    <div className="flex flex-col border-line/40 border-b group-last/row:border-b-0 sm:flex-row sm:items-center">
      <Link
        ref={link}
        to="/comercios/$merchantId"
        params={{ merchantId: merchant.id }}
        className="press press-wide group flex min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-surface-raised/70"
      >
        <span
          aria-hidden
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-lg",
            reviewing ? "bg-accent/15 text-accent" : "bg-surface-raised text-muted",
          )}
        >
          <Store className="size-4" />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium text-sm">
              {merchant.display_name}
            </span>
            {reviewing && !inQueue ? (
              <span className="rounded-full border border-accent/40 px-2 py-0.5 text-[0.6875rem] text-text">
                Sin revisar
              </span>
            ) : null}
          </span>
          {/* The category is left out while it is a control right beside this. */}
          <span className="mt-0.5 block truncate text-faint text-xs">
            {reviewing ? null : (
              <>
                <Tag className="mr-1 inline size-3 align-[-1px]" aria-hidden />
                {labelFrom(labels, merchant.category)}
                {" · "}
              </>
            )}
            {timesSeenLabel(merchant.times_seen)}
            {merchant.alias_count > 1
              ? ` · ${aliasCountLabel(merchant.alias_count)}`
              : null}
          </span>
        </span>

        {/* On a wide screen the controls sit right after this, and a chevron
            between the name and them points at nothing. */}
        <ChevronRight
          className={cn("size-4 shrink-0 text-faint", reviewing && "sm:hidden")}
          aria-hidden
        />
      </Link>

      {/* Outside the link: a control nested in an anchor is invalid and
          swallows the click. */}
      <Collapse open={reviewing}>
        <ReviewControls
          merchant={merchant}
          labels={labels}
          onReviewed={(message) => {
            // In the whole list the row stays, and what had the focus does not.
            if (!inQueue) link.current?.focus({ preventScroll: true });
            onReviewed(message);
          }}
        />
      </Collapse>
    </div>
  );
}

function Empty({
  why,
  inQueue,
  answered,
  onFirstPage,
  onSeeAll,
}: {
  why: Nothing;
  inQueue: boolean;
  /** The last one was answered just now, and its button left with it. */
  answered: boolean;
  onFirstPage: () => void;
  onSeeAll: () => void;
}) {
  const title = useRef<HTMLParagraphElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it appears
  useEffect(() => {
    if (answered) title.current?.focus({ preventScroll: true });
  }, []);

  return (
    <Card
      lift={false}
      className="fade-in flex flex-col items-center gap-3 py-10 text-center"
    >
      {why === "reviewed" ? <SuccessMark celebrate={answered} /> : null}
      <p
        ref={title}
        tabIndex={-1}
        className="font-semibold text-base focus:outline-none"
      >
        {why === "reviewed"
          ? "Todo revisado"
          : why === "page"
            ? "En esta página no queda ninguno"
            : inQueue
              ? "Ninguno por revisar coincide con estos filtros"
              : "Ningún comercio coincide con estos filtros"}
      </p>
      {why === "reviewed" ? (
        <p className="max-w-xs text-muted text-sm">
          Los comercios nuevos aparecerán aquí cuando lleguen.
        </p>
      ) : null}
      {why === "page" ? (
        <Button variant="ghost" onClick={onFirstPage}>
          Ver los que quedan
        </Button>
      ) : (
        <Button variant="ghost" onClick={onSeeAll}>
          Ver todos los comercios
        </Button>
      )}
    </Card>
  );
}
