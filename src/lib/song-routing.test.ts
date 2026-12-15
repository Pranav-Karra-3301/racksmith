import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { compileRackGraph } from "../audio/graphCompiler";
import { resolveDemoOpenUIResponse, STARTER_PODCAST_PROGRAM } from "./rack-presets";
import { getRackLibrarySpec } from "./rack-schema";

const { schema } = getRackLibrarySpec();
if (!schema) throw Error("Missing Rack schema");
const parser = createParser(schema, "Rack");
function compile(program: string) {
  const parsed = parser.parse(program);
  expect(parsed.meta.incomplete).toBe(false);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.orphaned).toEqual([]);
  return compileRackGraph(parsed, parsed.stateDeclarations).source;
}

describe("score routing", () => {
  const songs = [
    "Billie Jean",
    "Copacabana",
    "Take On Me",
    "Superhero by Metro Boomin",
    "Smells Like Teen Spirit",
    "Hotel California",
    "Bohemian Rhapsody",
    "One More Time",
    "Interstellar",
  ];
  it.each(songs)(
    "preserves %s across bare names, explicit covers, custom instruments and tempos",
    (name) => {
      const main = compile(
        resolveDemoOpenUIResponse({ prompt: name, currentProgram: STARTER_PODCAST_PROGRAM }).code,
      );
      expect(main?.title.toLowerCase()).toContain(name.toLowerCase().split(" by ")[0]);
      expect(main?.performance).toBe("faithful");
      for (const prompt of [
        `recreate ${name}`,
        `${name} cover`,
        `${name} played on piano at 87 BPM`,
      ]) {
        const score = compile(resolveDemoOpenUIResponse({ prompt }).code);
        expect(score?.title).toBe(main?.title);
        expect(score?.melody.split(" ")[0]).toBe(main?.melody.split(" ")[0]);
        expect(score?.bass.split(" ")[0]).toBe(main?.bass.split(" ")[0]);
        expect(score?.bpm).toBe(prompt.includes("87") ? 87 : main?.bpm);
        expect(score?.instrument).toBe(prompt.includes("87") ? "piano" : main?.instrument);
      }
    },
  );
  it("keeps a bass-only source, meter, grids and timbre in the render signature", () => {
    const program =
      'root = Rack("Test","Test","A",[],[],g)\ng = Groove("Bass", 99, "synth", "funk", "", "D2,~,.,C2,~,.", "", 0, "6/8","rhodes","trap","K.....S.....","faithful",1,12,6)';
    const bass = compile(program);
    expect(bass).toMatchObject({
      title: "Bass",
      meter: "6/8",
      bassStyle: "trap",
      drumPattern: "K.....S.....",
      performance: "faithful",
      variation: 1,
      leadSteps: 12,
      bassSteps: 6,
      harmonyInstrument: "rhodes",
    });
    for (const [a, b] of [
      ["6/8", "3/4"],
      ["K.", "k."],
      ["rhodes", "piano"],
      ["trap", "rock"],
      ["faithful", "variation"],
      [",1,12", ",3,12"],
    ] as const) {
      expect(compile(program.replace(a, b))?.signature).not.toBe(bass?.signature);
    }
    expect(compile(program.replace("D2,~,.,C2,~,.", ""))?.drumPattern).toBe("K.....S.....");
  });
});
