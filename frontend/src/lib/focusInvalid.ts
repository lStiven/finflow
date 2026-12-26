/**
 * Once the fields are marked: the first one that needs a hand gets it.
 *
 * `data-invalid` is for what is wrong with a group, which has no box of its
 * own: its message takes the focus, and the page goes to it.
 */
export function focusInvalid(form: HTMLElement | null): void {
  requestAnimationFrame(() =>
    form?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus(),
  );
}
