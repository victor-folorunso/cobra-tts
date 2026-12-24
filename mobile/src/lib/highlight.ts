/** How the words being read are shown. */
export type HighlightStyle = 'off' | 'marker' | 'text';

/** `bright` is for Cobra's dark screens and as a marker; `ink` is readable as text on paper. */
export const HIGHLIGHT_COLORS = [
  { id: 'jade', name: 'Jade', bright: '#3DF2B0', ink: '#0B8F67' },
  { id: 'yellow', name: 'Yellow', bright: '#FFD84D', ink: '#A86A00' },
  { id: 'orange', name: 'Orange', bright: '#FF9F5A', ink: '#C24A00' },
  { id: 'pink', name: 'Pink', bright: '#FF8FC0', ink: '#C2186B' },
  { id: 'purple', name: 'Purple', bright: '#BBA2FF', ink: '#6B3FD4' },
  { id: 'blue', name: 'Blue', bright: '#74BFFF', ink: '#1268C4' },
] as const;

export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export const highlightColor = (id: string): HighlightColor => HIGHLIGHT_COLORS.find((c) => c.id === id) ?? HIGHLIGHT_COLORS[0];
export const isHighlightStyle = (s: unknown): s is HighlightStyle => s === 'off' || s === 'marker' || s === 'text';
