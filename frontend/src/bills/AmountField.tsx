import {
  type ChangeEvent,
  type ComponentProps,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type AmountEdit, editAmount } from "@/bills/schedule";
import { Field } from "@/components/ui/Field";

type Props = Omit<ComponentProps<typeof Field>, "onChange" | "value" | "ref"> & {
  value: string;
  onChange: (value: string) => void;
};

/**
 * An amount that groups its thousands as it is typed.
 *
 * Regrouping rewrites the whole value, which would throw the caret to the end
 * of a figure somebody is correcting in the middle. So it is put back after
 * the same number of digits, counted from the right.
 */
export function AmountField({ value, onChange, ...rest }: Props) {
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
    const kind = event.nativeEvent instanceof InputEvent && event.nativeEvent.inputType;
    const next = editAmount({
      before: value,
      raw,
      caret: selectionEnd ?? raw.length,
      forward: kind === "deleteContentForward",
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
