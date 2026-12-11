import type { CuratedWszPreset } from "./types";

const R2_SCREENSHOT_BASE = "https://r2.webampskins.org/screenshots";

export const CURATED_WSZ_SKINS: readonly CuratedWszPreset[] = [
  {
    id: "super-mario-gb",
    md5: "3e5f4c237cbad07fce684f0e171abe6a",
    label: "Super Mario Land GB",
    shortLabel: "Game Boy",
    description: "DMG-01 Game Boy green LCD, olive dot-matrix chrome & warp-pipe sliders",
    url: "/skins/super-mario-gb.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/3e5f4c237cbad07fce684f0e171abe6a.png`,
    swatch: "#a3d62a",
    accentSwatch: "#005033",
    tag: "LOCAL",
  },
  {
    id: "microchip-2",
    md5: "03a967351bc69b83a3c063782997d434",
    label: "Microchip 2",
    shortLabel: "Microchip",
    description: "Green PCB circuit board traces, gold IC pins & cyan dot-matrix LCD",
    url: "/skins/microchip-2.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/03a967351bc69b83a3c063782997d434.png`,
    swatch: "#0b5d3b",
    accentSwatch: "#00e5e5",
    tag: "LOCAL",
  },
  {
    id: "bvamp-se",
    md5: "608de825ecf551b80a21a0191a023df2",
    label: "BVAmp SE",
    shortLabel: "Win95",
    description: "Classic Windows 95 beveled gray chrome, navy titlebar & toolbar controls",
    url: "/skins/bvamp-se.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/608de825ecf551b80a21a0191a023df2.png`,
    swatch: "#c0c4c8",
    accentSwatch: "#000080",
    tag: "LOCAL",
  },
  {
    id: "winamp-base-291",
    md5: "5e4f10275dcb1fb211d4a8b4f1bda236",
    label: "Winamp 2.91 Classic",
    shortLabel: "Winamp 2.91",
    description: "Original 1998 Nullsoft beveled steel chrome & neon phosphor analyzer bars",
    url: "/skins/winamp-base-291.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/5e4f10275dcb1fb211d4a8b4f1bda236.png`,
    swatch: "#282c3c",
    accentSwatch: "#00ff00",
    tag: "CLASSIC",
  },
  {
    id: "pip-boy-2000",
    md5: "80fb8e391fc925f297174a8fd9c5b6ad",
    label: "Fallout Pip-Boy 2000",
    shortLabel: "Pip-Boy",
    description: "Vault-Tec riveted CRT steel chassis & amber-green terminal readout",
    url: "/skins/pip-boy-2000.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/80fb8e391fc925f297174a8fd9c5b6ad.png`,
    swatch: "#3a403a",
    accentSwatch: "#ffb000",
    tag: "CRT",
  },
  {
    id: "deus-ex-amp",
    md5: "971c1afc05b56f5160903d0748b73239",
    label: "Deus Ex Amp",
    shortLabel: "Deus Ex",
    description: "Dark UNATCO cyber-gold HUD chrome, crisp meters & custom Win32 cursors",
    url: "/skins/deus-ex-amp.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/971c1afc05b56f5160903d0748b73239.png`,
    swatch: "#1f2329",
    accentSwatch: "#d4a63a",
    tag: "CYBER",
  },
  {
    id: "zelda-amp-3",
    md5: "d770a634cc1ab252cfb16c64f4f5f616",
    label: "Zelda Amp 3",
    shortLabel: "Zelda",
    description: "Hyrule forest emerald & Triforce gold ornate bitmap chrome",
    url: "/skins/zelda-amp-3.wsz",
    screenshotUrl: `${R2_SCREENSHOT_BASE}/d770a634cc1ab252cfb16c64f4f5f616.png`,
    swatch: "#124524",
    accentSwatch: "#eab308",
    tag: "CLASSIC",
  },
] as const;

export function findCuratedWszByMd5(md5: string): CuratedWszPreset | undefined {
  const normalized = md5.trim().toLowerCase();
  if (!normalized) return undefined;
  return CURATED_WSZ_SKINS.find((skin) => skin.md5 === normalized);
}

export function findCuratedWszById(id: string): CuratedWszPreset | undefined {
  const normalized = id.trim().toLowerCase();
  if (!normalized) return undefined;
  return CURATED_WSZ_SKINS.find((skin) => skin.id === normalized);
}
