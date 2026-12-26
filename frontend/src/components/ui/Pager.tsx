import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * Which stretch of a long list is on screen, and the two ways to the rest.
 *
 * It stays past the first page however short the list has become: without it,
 * emptying page two would leave somebody on it with no way back.
 */
export function Pager({
  page,
  size,
  total,
  onTurn,
}: {
  page: number;
  size: number;
  total: number;
  onTurn: (step: 1 | -1) => void;
}) {
  if (total <= size && page <= 1) return null;
  const first = (page - 1) * size + 1;

  return (
    <nav className="flex items-center justify-between gap-3" aria-label="Paginación">
      <Button
        variant="ghost"
        className="min-h-11 px-3 py-2 text-xs"
        disabled={page <= 1}
        onClick={() => onTurn(-1)}
      >
        <ChevronLeft className="size-4" aria-hidden />
        Anterior
      </Button>
      <p className="text-faint text-xs tabular">
        {first > total
          ? `${total} en total`
          : `${first}–${Math.min(page * size, total)} de ${total}`}
      </p>
      <Button
        variant="ghost"
        className="min-h-11 px-3 py-2 text-xs"
        disabled={page * size >= total}
        onClick={() => onTurn(1)}
      >
        Siguiente
        <ChevronRight className="size-4" aria-hidden />
      </Button>
    </nav>
  );
}
