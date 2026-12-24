/** What the Continue reading widget shows. */
export type ReadingProps = {
  /** empty until something has been opened */
  title: string;
  docId: string;
  /** 0 to 1 */
  progress: number;
  minutesLeft: number;
};

/** The widget exists on iPhone only: see continue-reading.ios.tsx. */
const widget: { updateSnapshot(props: ReadingProps): void } | null = null;
export default widget as { updateSnapshot(props: ReadingProps): void } | null;
