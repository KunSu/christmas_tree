import type { StylePreset } from './types';

export interface PresetStyle {
  /** Polaroid frame colour on the front of a photo. */
  frameColor: string;
  /** Tailwind size classes for the "Merry Christmas" heading. */
  titleSizeClassName: string;
  /** CSS font stack for the tree page; undefined = the site default (system fonts). */
  pageFontFamily: string | undefined;
  /** Font file for the message on the back of a photo; undefined = troika's default font. */
  backFontUrl: string | undefined;
}

export const PRESET_STYLES: Record<StylePreset, PresetStyle> = {
  classic: {
    frameColor: '#ffdddd',
    titleSizeClassName: 'text-4xl sm:text-5xl md:text-6xl',
    pageFontFamily: "'LXGW WenKai', sans-serif",
    backFontUrl: '/assets/fonts/LXGWWenKaiTC-Regular.ttf',
  },
  rose: {
    frameColor: '#ffffff',
    titleSizeClassName: 'text-xl sm:text-2xl md:text-3xl',
    pageFontFamily: undefined,
    backFontUrl: undefined,
  },
};
