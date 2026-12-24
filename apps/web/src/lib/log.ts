/**
 * Server-side error logging. Database errors carry the offending values in `detail` (and in
 * their `cause`), e.g. `Key (email)=(…) already exists`: those never reach the log.
 */
export function logError(context: string, ...rest: unknown[]): void {
  console.error(context, ...rest.map(redact));
}

function redact(value: unknown): unknown {
  if (!(value instanceof Error)) return value;
  const sqlState = (value as { sqlState?: unknown; code?: unknown }).sqlState ?? sqlCode(value);
  if (typeof sqlState !== "string") return value;
  const { constraint, table } = value as { constraint?: unknown; table?: unknown };
  return { name: value.name, message: value.message, sqlState, constraint, table };
}

/** `pg` errors put the SQLSTATE in `code` (five characters) next to `detail`. */
function sqlCode(err: Error): string | undefined {
  const { code } = err as { code?: unknown };
  return "detail" in err && typeof code === "string" && code.length === 5 ? code : undefined;
}
