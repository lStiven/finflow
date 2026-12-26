/** A failed action, said where it was tried and announced as it happens. */
export function Failure({ error }: { error: Error | null }) {
  if (!error) return null;

  return (
    <p role="alert" className="swap-in text-outgoing text-sm">
      {error.message}
    </p>
  );
}
