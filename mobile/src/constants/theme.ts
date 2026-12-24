import { Platform } from 'react-native';

/** Cobra's palette: near-black with a jade "venom" accent. Dark only for now. */
export const C = {
  bg: '#07090D',
  bgDeep: '#030406',
  glowA: '#0E6B53',
  glowB: '#25195E',
  text: '#F4F7F6',
  textDim: '#9AA5A1',
  textFaint: '#5D6763',
  accent: '#3DF2B0',
  accentDeep: '#14B886',
  accentInk: '#03130D',
  glassBorder: 'rgba(255,255,255,0.10)',
  glassFill: 'rgba(22,27,32,0.55)',
  glassFillStrong: 'rgba(22,27,32,0.78)',
  danger: '#FF6B6B',
} as const;

export const Space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 } as const;
export const Radius = { s: 12, m: 18, l: 26, pill: 999 } as const;

export const Font = {
  display: Platform.select({ ios: 'ui-rounded', web: 'var(--font-rounded)', default: undefined }),
  serif: Platform.select({ ios: 'ui-serif', web: 'var(--font-serif)', default: 'serif' }),
};

/** Leaves room so content never sits under the floating pill tab bar or mini player. */
export const BottomInset = 170;
/** How far the tab bar reaches above the home bar. */
export const TabBarHeight = Platform.OS === 'ios' ? 62 : 86;
export const MaxWidth = 720;
