import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { parseCover, shareMetadata } from "../lib/share-preview";

// The bundled marker font has limited glyph coverage. Keep the original title
// in the metadata and give unsupported labels a stable catalog number on disc.
export function discLabel(title: string): string {
  const upper = title.toUpperCase();
  const supported =
    /^[ -~\u00a0-\u0107Č-ēĖ-ěĞğĢģĪīĮ-ıĶķĹ-ľŁ-ňŌōŐ-śŞ-ťŪūŮ-ųŸ-žȘ-ț\u0901-\u0903\u0905-\u090d\u090f-\u0911\u0913-\u0928\u092a-\u0933\u0935-\u0939\u093c-\u0945\u0947-\u0949\u094b-\u094d\u0950\u0958-\u095e\u0960-\u0970\u0972–‘’“”•…€₹™∞]+$/u;
  if (!supported.test(upper)) {
    let id = 0;
    for (const byte of new TextEncoder().encode(title)) id = (id * 31 + byte) % 100000;
    return `MIX #${String(id).padStart(5, "0")}`;
  }
  const chars = Array.from(upper);
  return chars.length > 32 ? `${chars.slice(0, 31).join("")}…` : upper;
}

function escapeMarkup(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Both the local dev server and the edge return metadata in the original HTML.
// The same entry document boots the full app when someone follows the link.
export function sharePage(html: string, url: URL): string {
  const { title, canonical, tags } = shareMetadata(url);
  return html
    .replace(
      /<link rel="canonical" href="[^"]*"/,
      () => `<link rel="canonical" href="${escapeMarkup(canonical)}"`,
    )
    .replace(/<title>.*?<\/title>/, () => `<title>${escapeMarkup(title)}</title>`)
    .replace(/(<meta\s+(?:name|property)="([^"]+)"\s+content=")[^"]*/gi, (tag, prefix, key) =>
      Object.hasOwn(tags, key) ? prefix + escapeMarkup(tags[key] ?? "") : tag,
    );
}

type Wasm = Parameters<typeof initWasm>[0];
let ready: Promise<void> | undefined;

export async function renderCover(
  url: URL,
  wasm: Wasm,
  asset: (file: string) => Promise<Uint8Array>,
): Promise<Response> {
  ready ??= initWasm(wasm).catch((error) => {
    // Vite can reload the config while retaining the initialized WASM package.
    if (error instanceof Error && error.message.startsWith("Already initialized.")) return;
    ready = undefined;
    throw error;
  });
  const [disc, font] = await Promise.all([asset("disc.jpg"), asset("Kalam-Bold.ttf"), ready]);
  const cover = parseCover(url);
  const label = discLabel(cover.title);
  // Measure actual glyph bounds to keep long and wide names on the disc.
  const options = { font: { fontBuffers: [font], defaultFontFamily: "Kalam" } };
  const text = `<text font-family="Kalam" font-weight="700" font-size="90" text-anchor="middle" fill="#080e20">${escapeMarkup(label)}</text>`;
  const measure = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="180"><g transform="translate(1800 120)">${text}</g></svg>`,
    options,
  );
  const bounds = measure.getBBox();
  const scale = Math.min(1.1, 552 / Math.max(1, bounds?.width ?? 550));
  const visible = Boolean(bounds?.width);
  bounds?.free();
  measure.free();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
    <image width="1200" height="630" xlink:href="https://assets.invalid/disc.jpg"/>
    <g transform="translate(600 ${126 + scale * 30}) rotate(-5) scale(${scale})">${visible ? text : '<text font-family="Kalam" font-size="62" text-anchor="middle">STUDIO MIX</text>'}</g>
    <text x="600" y="597" font-family="Kalam" font-weight="700" letter-spacing="2" text-anchor="middle" font-size="23" fill="#080e20">${cover.bpm ? `${cover.bpm} BPM` : "LIVE RACK"}</text>
  </svg>`;
  const art = new Resvg(svg, options);
  try {
    art.resolveImage("https://assets.invalid/disc.jpg", disc);
    const pixels = art.render();
    try {
      return new Response(new Uint8Array(pixels.asPng()), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400, s-maxage=604800",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } finally {
      pixels.free();
    }
  } finally {
    art.free();
  }
}
