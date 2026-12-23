import { CobraVoice } from '../../modules/cobra-voice';

/**
 * Adds a line to Cobra's diagnostic log. JS lines go into the same file as the voice's
 * own lines (prefixed "js"), so one copy shows everything in order, including the last
 * moments before iOS closed the app.
 */
export function log(message: string) {
  try {
    CobraVoice?.log(message);
  } catch {
    // logging must never break reading
  }
  if (__DEV__) console.log(`[cobra] ${message}`);
}

/** The whole log (newest at the bottom), or '' where the native voice is unavailable. */
export function readLog() {
  try {
    return CobraVoice?.readLog() ?? '';
  } catch {
    return '';
  }
}

export function clearLog() {
  try {
    CobraVoice?.clearLog();
  } catch {}
}

export function errorText(e: unknown) {
  const err = e as { code?: string; message?: string } | null;
  return `${err?.code ? `${err.code} ` : ''}${err?.message ?? String(e)}`;
}
