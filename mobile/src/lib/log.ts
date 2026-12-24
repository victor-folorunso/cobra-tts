/** Notes for whoever is working on Cobra. Released apps write nothing. */
export function log(message: string) {
  if (__DEV__) console.log(`[cobra] ${message}`);
}

export function errorText(e: unknown) {
  const err = e as { code?: string; message?: string } | null;
  return `${err?.code ? `${err.code} ` : ''}${err?.message ?? String(e)}`;
}
