import {
  autoClose,
  createParser,
  isElementNode,
  mergeStatements,
  split,
  tokenize,
} from "@openuidev/lang-core";
import { MAX_GROOVE_BPM, MIN_GROOVE_BPM } from "../audio/grooveConstants";
import { buildGrooveGrid } from "../audio/grooveGrid";
import { parseChordStructure, parseNoteToHz } from "../audio/grooveNotation";
import { signScore } from "../audio/grooveScore";
import { wantsPassage } from "../audio/passage";
import { getRackLibrarySpec, groovePropsSchema } from "./rack-schema";

export const MAX_PROGRAM_CHARS = 32 * 1024;
type Result = { ok: boolean; error?: string };
class InvalidProgram extends Error {}

function check(condition: unknown, error: string): asserts condition {
  if (!condition) throw new InvalidProgram(error);
}

function validate(run: () => void): Result {
  try {
    run();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof InvalidProgram ? err.message : "Could not read this rack program.",
    };
  }
}

/** The incremental parser intentionally skips lines and repairs missing delimiters. Never
 * commit an unfinished patch, including text that mergeStatements would silently discard. */
function statements(program: string, patch = false) {
  check(program.length <= MAX_PROGRAM_CHARS, "The rack is too large.");
  const bad = "Expected complete OpenUI statements.";
  check(!autoClose(program).wasIncomplete, bad);
  const rows = split(tokenize(program));
  check(rows.length && rows.length <= 512, bad);
  let offset = 0;
  const ids = new Set<string>();
  const ignored = (text: string) => !text.replace(/\/\/[^\n]*/g, "").trim();
  for (const row of rows) {
    check(!ids.has(row.id) && ignored(program.slice(offset, row.start)), bad);
    ids.add(row.id);
    const raw = program.slice(row.start, row.end).trim();
    const value = raw.slice(raw.indexOf("=") + 1).trim();
    const valid = row.id.startsWith("$")
      ? /^(?:true|false|-?\d+(?:\.\d+)?)$/.test(value)
      : /^(?:Rack|Module|Knob|Fader|Meter|Toggle|Note|Groove)\s*\([\s\S]*\)$/.test(value);
    check(valid || (patch && value === "null"), bad);
    offset = row.end ?? program.length;
  }
  check(ignored(program.slice(offset)), bad);
  return ids;
}

function validNoteStep(token: string, bass: boolean) {
  const parts = token.split("/");
  if (parts.length > 8) return false;
  return parts.every((part) => {
    const clean = part.replace(/[!?]$/, "");
    if (/[!?]/.test(clean)) return false;
    const glide = clean.split(">");
    if (glide.length === 2)
      return (!glide[0] || !!parseNoteToHz(glide[0])) && !!parseNoteToHz(glide[1] ?? "");
    const voices = clean.split("+");
    return voices.length <= (bass ? 1 : 4) && voices.every((n) => parseNoteToHz(n) !== null);
  });
}

function validateSource(props: unknown) {
  const parsed = groovePropsSchema.safeParse(props);
  check(parsed.success, "The Groove source is incomplete.");
  const score = parsed.data;
  check(
    [score.melody, score.bass, score.chords, score.drumPattern].some((lane) => lane?.trim()),
    "The Groove source has no score.",
  );
  check(
    Number.isInteger(score.bpm) && score.bpm >= MIN_GROOVE_BPM && score.bpm <= MAX_GROOVE_BPM,
    `Choose a tempo from ${MIN_GROOVE_BPM} to ${MAX_GROOVE_BPM} BPM.`,
  );
  check(score.swing >= 0 && score.swing <= 0.5, "Swing must be between 0 and 0.5.");
  const seed = score.variation ?? 0;
  check(Number.isInteger(seed) && seed >= 0 && seed <= 65535, "Invalid drum variation.");
  const grid = buildGrooveGrid(score);
  check(!grid.issues.length, grid.issues[0] ?? "Invalid score grid.");
  let audible =
    (score.drumsDb ?? 0) > -60 &&
    (grid.drumBars.length
      ? grid.drumBars.some((row) => /[^.]/.test(row))
      : score.drumStyle !== "none");
  for (const { symbol: chord } of grid.chordEvents) {
    if (/^(?:\.|-|n\.?c\.?|rest|none)$/i.test(chord)) continue;
    check(parseChordStructure(chord), "Unknown chord in this score.");
    if ((score.harmonyDb ?? 0) > -60) audible = true;
  }
  for (const [tokens, gain] of [
    [grid.melodyTokens, score.leadDb],
    [grid.bassTokens, score.bassDb],
  ] as const) {
    let active = false;
    for (const token of tokens) {
      if (token === "~") {
        check(active, "A sustain must follow a note.");
        continue;
      }
      active = ![".", "-", "_"].includes(token);
      if (!active) continue;
      check(
        validNoteStep(token, tokens === grid.bassTokens),
        "Invalid note or unsupported pitch in this score.",
      );
      if ((gain ?? 0) > -60) audible = true;
    }
  }
  check(audible, "The score contains no playable notes or drums.");
  return signScore(score);
}

function inspect(program: string, requireMusic: boolean) {
  const ids = statements(program);
  check(ids.has("root"), "The rack has no root.");
  const { schema } = getRackLibrarySpec();
  check(schema, "The rack schema is unavailable.");
  const result = createParser(schema, "Rack").parse(program);
  const { root, meta, stateDeclarations } = result;
  check(
    root?.typeName === "Rack" &&
      !meta.incomplete &&
      !meta.errors.length &&
      !meta.unresolved.length &&
      !meta.orphaned.length,
    "The rack has missing, invalid or unused components.",
  );
  const source = root.props.source;
  const hasSource = isElementNode(source) && source.typeName === "Groove";
  check(!requireMusic || hasSource, "This request needs a playable Groove source.");
  check(source === undefined || hasSource, "Invalid rack source.");
  const score = hasSource ? validateSource(source.props) : undefined;
  const used = new Set<string>();
  function value(raw: unknown) {
    if (
      !raw ||
      typeof raw !== "object" ||
      !("k" in raw) ||
      raw.k !== "StateRef" ||
      !("n" in raw) ||
      typeof raw.n !== "string"
    )
      return raw;
    used.add(raw.n);
    return stateDeclarations[raw.n];
  }
  const modules = root.props.modules;
  check(
    Array.isArray(modules) && (modules.length || hasSource),
    "This rack has no modules or music.",
  );
  const moduleIds = new Set<string>();
  for (const module of modules) {
    check(isElementNode(module) && module.typeName === "Module", "Invalid rack module.");
    const { id, bypassed, controls } = module.props;
    check(
      typeof id === "string" && id.trim() && !moduleIds.has(id),
      "Use a unique ID for each module.",
    );
    moduleIds.add(id);
    check(
      typeof value(bypassed) === "boolean" && Array.isArray(controls),
      "Invalid module controls.",
    );
    for (const control of controls) {
      check(isElementNode(control), "Invalid control.");
      if (control.typeName === "Meter") continue;
      const { min, max, step } = control.props;
      const v = value(control.props.value);
      if (control.typeName === "Toggle") check(typeof v === "boolean", "Invalid toggle value.");
      else
        check(
          typeof min === "number" &&
            typeof max === "number" &&
            typeof step === "number" &&
            typeof v === "number" &&
            Number.isFinite(v) &&
            Number.isFinite(min) &&
            Number.isFinite(max) &&
            Number.isFinite(step) &&
            min < max &&
            v >= min &&
            v <= max &&
            step > 0,
          "Invalid control value or range.",
        );
    }
  }
  check(
    Object.keys(stateDeclarations).every((key) => used.has(key)),
    "A control value is disconnected from the rack.",
  );
  return {
    score,
    sourceKey: score?.signature,
    sourceId: hasSource ? source.statementId : undefined,
  };
}

export function validateProgram(program: string, options: { requireMusic?: boolean } = {}): Result {
  return validate(() => inspect(program, !!options.requireMusic));
}

/** Validate a complete replacement in build mode, and the actual merged result for live patches. */
export function validateProgramPatch(
  current: string,
  patch: string,
  mode: "edit" | "arrange",
  prompt = "",
): Result {
  return validate(() => {
    const ids = statements(patch, true);
    const before = inspect(current, mode === "arrange");
    const merged = mergeStatements(current, patch);
    const after = inspect(merged, mode === "arrange");
    if (mode === "arrange") {
      check(
        before.sourceId &&
          ids.size === 1 &&
          ids.has(before.sourceId) &&
          (after.sourceKey !== before.sourceKey ||
            (before.score?.catalogBar !== undefined && wantsPassage(prompt))),
        "An arrangement must change only the existing Groove statement.",
      );
      const a = before.score,
        b = after.score;
      check(a && b && a.title === b.title, "An arrangement must keep the active piece.");
      const onlyDrums = /\b(?:only (?:the )?drums|drums only|just (?:the )?drums)\b/i.test(prompt);
      const locked = (names: string) =>
        new RegExp(`\\b(?:preserve|lock|keep|same) (?:the |my |this )?(?:${names})\\b`, "i").test(
          prompt,
        );
      if (onlyDrums || locked("melody|lead"))
        check(a.melody === b.melody && a.leadSteps === b.leadSteps, "The melody is locked.");
      if (onlyDrums || locked("bass|bassline"))
        check(a.bass === b.bass && a.bassSteps === b.bassSteps, "The bass is locked.");
      if (onlyDrums || locked("harmony|chords"))
        check(a.chords === b.chords, "The chords are locked.");
      if (locked("beat|drums|percussion"))
        check(
          a.drumPattern === b.drumPattern &&
            a.drumStyle === b.drumStyle &&
            a.variation === b.variation,
          "The drums are locked.",
        );
      if (onlyDrums) {
        const same = [
          "bpm",
          "meter",
          "instrument",
          "harmonyInstrument",
          "bassInstrument",
          "tuningCents",
          "bassStyle",
          "leadDb",
          "bassDb",
          "harmonyDb",
          "swing",
        ] as const;
        check(
          same.every((key) => a[key] === b[key]),
          "Only the drums can change.",
        );
      }
    } else {
      check(before.sourceKey === after.sourceKey, "An effects edit cannot change the music.");
      check(merged.trim() !== current.trim(), "The patch did not change this rack.");
    }
  });
}
