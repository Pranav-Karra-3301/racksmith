import type { SkinCanvasPalette } from "../skins";

export type WszSkinSource =
  | {
      kind: "curated";
      id: string;
      md5: string;
      url: string;
      name: string;
      screenshotUrl: string;
    }
  | {
      kind: "museum";
      md5: string;
      url: string;
      name: string;
      screenshotUrl: string;
    }
  | {
      kind: "url";
      url: string;
      name: string;
    }
  | {
      kind: "upload";
      id: string;
      name: string;
    };

export interface CuratedWszPreset {
  id: string;
  md5: string;
  label: string;
  shortLabel: string;
  description: string;
  url: string;
  screenshotUrl: string;
  swatch: string;
  accentSwatch: string;
  /** Highlight badge (e.g. "LOCAL" or "CLASSIC") */
  tag?: string;
}

export interface WszVisColors {
  bg: string;
  dots: string;
  /** 16 analyzer bar colors ordered BOTTOM -> TOP (index 0 = bottom, 15 = peak/top) */
  bars: readonly string[];
  /** 5 oscilloscope colors ordered brightest -> dimmest */
  osc: readonly string[];
  /** Peak hold cap color */
  peak: string;
}

export interface WszPleditColors {
  normal: string;
  current: string;
  normalBg: string;
  selectedBg: string;
  font?: string;
  mbBg?: string;
  mbFg?: string;
}

export interface WszTransportSprites {
  prev?: string;
  prevActive?: string;
  play?: string;
  playActive?: string;
  pause?: string;
  pauseActive?: string;
  stop?: string;
  stopActive?: string;
  next?: string;
  nextActive?: string;
  eject?: string;
  ejectActive?: string;
}

export interface WszCursors {
  /** Ready-to-use CSS cursor declaration, e.g. `url("data:image/png;base64,...") 0 0, auto` */
  normal?: string;
  pointer?: string;
  slider?: string;
  titlebar?: string;
}

export type WszDigitKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "-" | " ";

export interface WszSpriteSheet {
  /** Active titlebar segments sliced from titlebar.bmp or eqmain.bmp */
  titlebarLeftUrl?: string;
  titlebarCenterUrl?: string;
  titlebarRightUrl?: string;
  titlebarFullUrl?: string;
  /** Composite 60x60 9-slice border image built from pledit.bmp (slice: 20 14 14 14) */
  frameBorderImageUrl?: string;
  /** Full main.bmp data URL for authentic ambient chassis texture */
  mainBgUrl?: string;
  /** Full eqmain.bmp top panel (275x116) data URL for authentic module faceplate texture */
  eqPanelBgUrl?: string;
  /** Clean tileable surface texture cropped from safe regions of main.bmp / pledit.bmp */
  panelTileUrl?: string;
  /** 28 vertical EQ slider track frames (14x63 each) ordered bottom (0) -> top (27) */
  eqSliderFrames: readonly string[];
  /** 11x11 EQ slider thumb (normal & active/pressed) */
  eqThumbUrl?: string;
  eqThumbActiveUrl?: string;
  /** Transport button sprites sliced from cbuttons.bmp */
  transport: WszTransportSprites;
  /** Toggle ON / OFF button sprites sliced from eqmain.bmp / shufrep.bmp */
  toggleOnUrl?: string;
  toggleOffUrl?: string;
  /** Scrub bar track & thumb sprites from posbar.bmp */
  posbarTrackUrl?: string;
  posbarThumbUrl?: string;
  posbarThumbActiveUrl?: string;
  /** 9x13 pixel bitmap digits from nums_ex.bmp or numbers.bmp */
  digits: Partial<Record<WszDigitKey, string>>;
  /** Raw 155x18 text.bmp sprite sheet data URL for 5x6 Winamp bitmap typography */
  textSheetUrl?: string;
  textSheetWidth?: number;
  textSheetHeight?: number;
  /** Decoded Win32 .cur / RIFF ACON cursors as CSS cursor strings */
  cursors: WszCursors;
}

export interface CompiledWszSkin {
  /** Stable skin identifier, e.g. `wsz:<md5>`, `wsz:upload:<id>`, or `wsz:url:<hash>` */
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  source: WszSkinSource;
  swatch: string;
  accentSwatch: string;
  isLight: boolean;
  /** Complete set of Racksmith CSS custom properties (`--chassis-bg`, ..., `--wsz-*`) */
  cssVars: Record<string, string>;
  /** Canvas & SVG hardware palette compatible with SpectrumDeck, ModuleScope, Knobs, VU */
  canvas: SkinCanvasPalette;
  /** Sliced bitmap chrome sprites & decoded cursors */
  sprites: WszSpriteSheet;
  visColors: WszVisColors;
  pledit: WszPleditColors;
  readme?: string;
}

export interface MuseumSkinItem {
  md5: string;
  filename: string;
  displayName: string;
  downloadUrl: string;
  screenshotUrl: string;
}

export interface SavedUploadMeta {
  id: string;
  name: string;
  sizeBytes: number;
  addedAt: number;
}
