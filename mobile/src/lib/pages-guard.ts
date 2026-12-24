import { File, Paths } from 'expo-file-system';

/**
 * A safety net for the page views. Opening them leaves a mark that goes once a page shows. If
 * Cobra closed in between, the mark is still there at the next start, and Cobra opens the plain
 * scrolling text instead of closing again on the same page. It is a file because that is written
 * at once, before anything can go wrong. Only used where there are page views (iPhone).
 */
const mark = () => new File(Paths.document, 'pages-opening');
let marked = false;

export function pagesOpening() {
  if (marked) return;
  marked = true;
  try {
    mark().write('1');
  } catch {
    // no room on the phone: go without the net
  }
}

export function pagesOpened() {
  if (!marked) return;
  marked = false;
  try {
    mark().delete();
  } catch {
    // it was never written
  }
}

/** Did Cobra close last time while it was opening the pages? */
export function pagesFailed() {
  try {
    if (!mark().exists) return false;
    mark().delete();
    return true;
  } catch {
    return false;
  }
}
