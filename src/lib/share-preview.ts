import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "../audio/grooveConstants";
// Only the cover label goes before the fragment. The actual OpenUI program and
// knob settings still travel in #rack= and never enter the preview request.
export type Cover = { title: string; bpm?: number };

export function coverLabel(title: unknown, bpm?: number): Cover {
  const plain =
    typeof title === "string"
      ? title
          .replace(/\u2014+/gu, " - ")
          .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
          .trim()
      : "";
  const clean = Array.from(plain.normalize("NFC")).slice(0, 64).join("") || "Studio Mix";
  return {
    title: clean,
    bpm:
      bpm && Number.isInteger(bpm) && bpm >= MIN_GROOVE_BPM && bpm <= MAX_GROOVE_BPM
        ? bpm
        : undefined,
  };
}

export function coverQuery(cover: Cover): string {
  const values = new URLSearchParams({ mix: cover.title });
  if (cover.bpm) values.set("bpm", String(cover.bpm));
  return values.toString();
}

export function shareLink(origin: string, hash: string, title: unknown, bpm?: number): string {
  return `${origin}/share?${coverQuery(coverLabel(title, bpm))}${hash}`;
}

export function parseCover(url: URL): Cover {
  return coverLabel(url.searchParams.get("mix"), Number(url.searchParams.get("bpm")));
}

// Both crawler requests and the open tab use these tags when a mix is shared.
export function shareMetadata(url: URL) {
  const cover = parseCover(url);
  const params = coverQuery(cover);
  const title = `${cover.title} | RackSmith`;
  const origin = url.hostname === "racksmith.pranavkarra.me" ? `https://${url.host}` : url.origin;
  const canonical = `${origin}/share?${params}`;
  const image = `${origin}/api/cover.png?${params}`;
  const alt = `A RackSmith CD-R labeled ${cover.title}${cover.bpm ? ` at ${cover.bpm} BPM` : ""}`;
  const description = `Play ${cover.title}${cover.bpm ? ` at ${cover.bpm} BPM` : ""} in RackSmith. Adjust the effects in your browser and export your own mix.`;
  const tags: Record<string, string> = {
    description,
    "og:title": title,
    "twitter:title": title,
    "og:url": canonical,
    "og:image": image,
    "og:image:secure_url": image,
    "og:image:type": "image/png",
    "twitter:image": image,
    "og:image:alt": alt,
    "twitter:image:alt": alt,
    "og:description": description,
    "twitter:description": description,
  };
  return { title, canonical, tags };
}
