import { useMemo } from "react";
import type { WszDigitKey } from "../lib/wsz/types";

const GLYPH_W = 5;
const GLYPH_H = 6;
const DEFAULT_SHEET_W = 155;
const DEFAULT_SHEET_H = 18;

const DIGIT_W = 9;
const DIGIT_H = 13;

type GlyphCoord = readonly [row: number, col: number];

const SPACE_COORD: GlyphCoord = [2, 30];

/**
 * Canonical Winamp 2.x `text.bmp` character map (155x18 sheet, 3 rows x 31 cols, 5x6 cells).
 */
const GLYPH_MAP: Readonly<Record<string, GlyphCoord>> = {
  // Row 0 (y = 0)
  A: [0, 0],
  B: [0, 1],
  C: [0, 2],
  D: [0, 3],
  E: [0, 4],
  F: [0, 5],
  G: [0, 6],
  H: [0, 7],
  I: [0, 8],
  J: [0, 9],
  K: [0, 10],
  L: [0, 11],
  M: [0, 12],
  N: [0, 13],
  O: [0, 14],
  P: [0, 15],
  Q: [0, 16],
  R: [0, 17],
  S: [0, 18],
  T: [0, 19],
  U: [0, 20],
  V: [0, 21],
  W: [0, 22],
  X: [0, 23],
  Y: [0, 24],
  Z: [0, 25],
  '"': [0, 26],
  "@": [0, 27],

  // Row 1 (y = 6)
  "0": [1, 0],
  "1": [1, 1],
  "2": [1, 2],
  "3": [1, 3],
  "4": [1, 4],
  "5": [1, 5],
  "6": [1, 6],
  "7": [1, 7],
  "8": [1, 8],
  "9": [1, 9],
  "…": [1, 10],
  ".": [1, 11],
  ":": [1, 12],
  "(": [1, 13],
  ")": [1, 14],
  "-": [1, 15],
  "'": [1, 16],
  "!": [1, 17],
  _: [1, 18],
  "+": [1, 19],
  "\\": [1, 20],
  "/": [1, 21],
  "[": [1, 22],
  "]": [1, 23],
  "^": [1, 24],
  "&": [1, 25],
  "%": [1, 26],
  ",": [1, 27],
  "=": [1, 28],
  $: [1, 29],
  "#": [1, 30],

  // Row 2 (y = 12)
  Â: [2, 0],
  Ö: [2, 1],
  Ä: [2, 2],
  "?": [2, 3],
  "*": [2, 4],
  " ": SPACE_COORD,
};

const CHAR_ALIASES: Readonly<Record<string, string>> = {
  "–": "-",
  "—": "-",
  "−": "-",
  "~": "-",
  "‘": "'",
  "’": "'",
  "`": "'",
  "“": '"',
  "”": '"',
  "·": ".",
  "•": ".",
  "×": "X",
  ";": ":",
  "{": "(",
  "}": ")",
  "|": "/",
  À: "A",
  Á: "A",
  Ã: "A",
  Å: "A",
  È: "E",
  É: "E",
  Ê: "E",
  Ë: "E",
  Ì: "I",
  Í: "I",
  Î: "I",
  Ï: "I",
  Ñ: "N",
  Ò: "O",
  Ó: "O",
  Ô: "O",
  Õ: "O",
  Ù: "U",
  Ú: "U",
  Û: "U",
  Ü: "U",
};

function resolveGlyphCoord(ch: string): GlyphCoord {
  const direct = GLYPH_MAP[ch];
  if (direct) return direct;
  const aliased = CHAR_ALIASES[ch];
  if (aliased) {
    return GLYPH_MAP[aliased] ?? SPACE_COORD;
  }
  return SPACE_COORD;
}

function isDigitKey(ch: string): ch is WszDigitKey {
  return (ch >= "0" && ch <= "9") || ch === "-" || ch === " ";
}

export interface WszBitmapTextProps {
  text: string;
  textSheetUrl?: string;
  textSheetWidth?: number;
  textSheetHeight?: number;
  scale?: number;
  maxChars?: number;
  className?: string;
  fallbackClassName?: string;
}

/**
 * Renders crisp pixelated Winamp 5x6 bitmap typography from a skin's `text.bmp` sprite sheet.
 * Falls back seamlessly to a plain `<span>` when no `.wsz` font sheet is loaded.
 */
export function WszBitmapText({
  text,
  textSheetUrl,
  textSheetWidth,
  textSheetHeight,
  scale = 2,
  maxChars,
  className,
  fallbackClassName,
}: WszBitmapTextProps) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 2;
  const sheetW =
    typeof textSheetWidth === "number" && textSheetWidth > 0 ? textSheetWidth : DEFAULT_SHEET_W;
  const sheetH =
    typeof textSheetHeight === "number" && textSheetHeight > 0 ? textSheetHeight : DEFAULT_SHEET_H;

  const glyphCells = useMemo(() => {
    if (!textSheetUrl) return [];
    const clipped =
      typeof maxChars === "number" && maxChars >= 0 && text.length > maxChars
        ? text.slice(0, maxChars)
        : text;
    const upper = clipped.toUpperCase();
    return Array.from(upper, (ch, pos) => {
      const [row, col] = resolveGlyphCoord(ch);
      return {
        id: `${pos}:${ch.codePointAt(0) ?? 0}`,
        row,
        col,
      };
    });
  }, [text, textSheetUrl, maxChars]);

  if (!textSheetUrl) {
    return <span className={fallbackClassName ?? className}>{text}</span>;
  }

  const escapedUrl = textSheetUrl.replace(/"/g, '\\"');
  const bgImage = `url("${escapedUrl}")`;
  const bgSize = `${sheetW * safeScale}px ${sheetH * safeScale}px`;
  const cellW = GLYPH_W * safeScale;
  const cellH = GLYPH_H * safeScale;

  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={`inline-flex max-w-full items-center overflow-hidden align-middle leading-none select-none ${className ?? ""}`}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex items-center">
        {glyphCells.map((cell) => (
          <span
            key={cell.id}
            style={{
              display: "inline-block",
              flexShrink: 0,
              width: `${cellW}px`,
              height: `${cellH}px`,
              backgroundImage: bgImage,
              backgroundRepeat: "no-repeat",
              backgroundSize: bgSize,
              backgroundPosition: `${-cell.col * cellW}px ${-cell.row * cellH}px`,
              imageRendering: "pixelated",
            }}
          />
        ))}
      </span>
    </span>
  );
}

export interface WszTimecodeProps {
  text: string;
  digits?: Partial<Record<WszDigitKey, string>>;
  scale?: number;
  className?: string;
  fallbackClassName?: string;
}

/**
 * Renders crisp pixelated Winamp 9x13 LCD timecode digits from `nums_ex.bmp` / `numbers.bmp`.
 * Falls back seamlessly to plain monospace text when no digit sprites are loaded.
 */
export function WszTimecode({
  text,
  digits,
  scale = 1,
  className,
  fallbackClassName,
}: WszTimecodeProps) {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  const hasDigits = useMemo(() => {
    if (!digits) return false;
    return Object.values(digits).some((url) => typeof url === "string" && url.length > 0);
  }, [digits]);

  const chars = useMemo(
    () =>
      Array.from(text, (ch, pos) => ({
        id: `${pos}:${ch.codePointAt(0) ?? 0}`,
        ch,
      })),
    [text],
  );

  if (!hasDigits || !digits) {
    return (
      <span className={fallbackClassName ?? className ?? "font-mono-tech tabular-nums"}>
        {text}
      </span>
    );
  }

  const digitW = Math.round(DIGIT_W * safeScale);
  const digitH = Math.round(DIGIT_H * safeScale);
  const dotSize = Math.max(2, Math.round(2 * safeScale));
  const punctW = Math.max(3, Math.round(4 * safeScale));
  const slashW = Math.max(5, Math.round(6 * safeScale));
  const gapPx = Math.max(1, Math.round(safeScale));

  return (
    <span
      role="img"
      aria-label={text}
      className={`inline-flex items-center align-middle leading-none select-none ${className ?? ""}`}
      style={{ gap: `${gapPx}px` }}
    >
      <span className="sr-only">{text}</span>
      {chars.map(({ id, ch }) => {
        if (isDigitKey(ch)) {
          const spriteUrl = digits[ch];
          if (spriteUrl) {
            return (
              <img
                key={id}
                src={spriteUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                width={digitW}
                height={digitH}
                style={{
                  width: `${digitW}px`,
                  height: `${digitH}px`,
                  imageRendering: "pixelated",
                  display: "block",
                  flexShrink: 0,
                }}
              />
            );
          }

          if (ch === " ") {
            return (
              <span
                key={id}
                aria-hidden="true"
                style={{
                  display: "inline-block",
                  width: `${Math.max(4, Math.round(5 * safeScale))}px`,
                  height: `${digitH}px`,
                  flexShrink: 0,
                }}
              />
            );
          }

          if (ch === "-") {
            return (
              <span
                key={id}
                aria-hidden="true"
                className="inline-flex shrink-0 items-center justify-center"
                style={{
                  width: `${Math.max(5, Math.round(7 * safeScale))}px`,
                  height: `${digitH}px`,
                }}
              >
                <span
                  style={{
                    display: "block",
                    width: `${Math.max(4, Math.round(5 * safeScale))}px`,
                    height: `${dotSize}px`,
                    backgroundColor: "currentColor",
                  }}
                />
              </span>
            );
          }
        }

        if (ch === ":") {
          return (
            <span
              key={id}
              aria-hidden="true"
              className="inline-flex shrink-0 flex-col items-center justify-center"
              style={{
                width: `${punctW}px`,
                height: `${digitH}px`,
                gap: `${Math.max(2, Math.round(3 * safeScale))}px`,
              }}
            >
              <span
                style={{
                  display: "block",
                  width: `${dotSize}px`,
                  height: `${dotSize}px`,
                  backgroundColor: "currentColor",
                }}
              />
              <span
                style={{
                  display: "block",
                  width: `${dotSize}px`,
                  height: `${dotSize}px`,
                  backgroundColor: "currentColor",
                }}
              />
            </span>
          );
        }

        if (ch === ".") {
          return (
            <span
              key={id}
              aria-hidden="true"
              className="inline-flex shrink-0 items-end justify-center"
              style={{
                width: `${punctW}px`,
                height: `${digitH}px`,
                paddingBottom: `${Math.max(1, Math.round(safeScale))}px`,
              }}
            >
              <span
                style={{
                  display: "block",
                  width: `${dotSize}px`,
                  height: `${dotSize}px`,
                  backgroundColor: "currentColor",
                }}
              />
            </span>
          );
        }

        if (ch === "/") {
          return (
            <svg
              key={id}
              viewBox="0 0 6 13"
              width={slashW}
              height={digitH}
              aria-hidden="true"
              shapeRendering="crispEdges"
              style={{ display: "block", flexShrink: 0 }}
            >
              <rect x="4" y="1" width="1.5" height="2" fill="currentColor" opacity="0.85" />
              <rect x="3.2" y="3" width="1.5" height="2.5" fill="currentColor" opacity="0.85" />
              <rect x="2.3" y="5.5" width="1.5" height="2.5" fill="currentColor" opacity="0.85" />
              <rect x="1.4" y="8" width="1.5" height="2.5" fill="currentColor" opacity="0.85" />
              <rect x="0.5" y="10.5" width="1.5" height="1.8" fill="currentColor" opacity="0.85" />
            </svg>
          );
        }

        return (
          <span
            key={id}
            aria-hidden="true"
            className="font-mono-tech inline-flex shrink-0 items-center justify-center"
            style={{
              height: `${digitH}px`,
              fontSize: `${Math.max(9, Math.round(11 * safeScale))}px`,
              lineHeight: 1,
            }}
          >
            {ch}
          </span>
        );
      })}
    </span>
  );
}
