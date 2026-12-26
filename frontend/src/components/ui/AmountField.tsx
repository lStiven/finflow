import {
  type ChangeEvent,
  type ComponentProps,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Field } from "@/components/ui/Field";
import { type AmountEdit, editAmount, editSignedAmount } from "@/lib/amount";

type Props = Omit<ComponentProps<typeof Field>, "onChange" | "value" | "ref"> & {
  value: string;
  onChange: (value: string) => void;
  /** Where less than nothing is a real figure: an overdrawn account. */
  signed?: boolean;
};

/**
 * An amount that groups its thousands as it is typed.
 *
 * Regrouping rewrites the whole value, which would throw the caret to the end
 * of a figure somebody is correcting in the middle. So it is put back after
 * the same number of digits, counted from the right.
 */
export function AmountField({ value, onChange, signed = false, ...rest }: Props) {
  const input = useRef<HTMLInputElement>(null);
  // Held as state so that a keystroke that changes nothing renders too: the
  // browser has moved the caret all the same.
  const [edit, setEdit] = useState<AmountEdit | null>(null);

  useLayoutEffect(() => {
    const field = input.current;
    if (!edit || !field || document.activeElement !== field) return;
    let left = edit.behind;
    let at = field.value.length;
    while (at > 0 && left > 0) {
      at -= 1;
      if (/[\d,]/.test(field.value[at] ?? "")) left -= 1;
    }
    field.setSelectionRange(at, at);
  }, [edit]);

  function onType(event: ChangeEvent<HTMLInputElement>) {
    const { value: raw, selectionEnd } = event.target;
    const native = event.nativeEvent instanceof InputEvent ? event.nativeEvent : null;
    const kind = native?.inputType ?? "";
    const caret = selectionEnd ?? raw.length;
    const next = (signed ? editSignedAmount : editAmount)({
      before: value,
      raw,
      caret,
      forward: kind === "deleteContentForward",
      // Not every browser says what a paste brought.
      inserted:
        native?.data ?? (kind.startsWith("insertFrom") ? raw.slice(0, caret) : null),
      undo: edit?.undo,
    });
    setEdit(next);
    onChange(next.value);
  }

  return (
    <Field
      ref={input}
      inputMode="decimal"
      autoComplete="off"
      value={value}
      onChange={onType}
      {...rest}
    />
  );
}
