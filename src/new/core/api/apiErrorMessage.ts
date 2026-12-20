const readableMessage = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const message = value.trim();
  return message && !/^(error|unknown error|request failed)$/i.test(message)
    ? message
    : undefined;
};

/** Validation responses may put the actionable reason in error instead of message. */
export const getApiErrorMessage = (payload: unknown, status: number, fallback?: string): string => {
  const body = payload && typeof payload === 'object'
    ? payload as {message?: unknown; error?: unknown}
    : undefined;
  const message = readableMessage(body?.message);
  const detail = readableMessage(body?.error) ?? (
    body?.error && typeof body.error === 'object'
      ? readableMessage((body.error as {message?: unknown}).message)
      : undefined
  );
  const validationDetail = detail && !/^[A-Z][A-Z_0-9]+$/.test(detail) ? detail : undefined;
  return (status >= 400 && status < 500 ? validationDetail ?? message : message)
    ?? fallback
    ?? `No se pudo completar la solicitud (HTTP ${status}).`;
};
