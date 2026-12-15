import { createParser, mergeStatements } from "@openuidev/lang-core";
import { expect, it } from "vitest";
import { DEMO_CLIPS } from "../audio/demoCatalog";
import { analyzeAudioBufferFaults } from "../audio/faultAnalyzer";
import {
  compileRackGraph,
  evaluateCompiledTransferCurveDb,
  evaluateStageTransferCurveDb,
} from "../audio/graphCompiler";
import { classifyPromptMode } from "./prompt-mode";
import {
  buildFaultPinPatch,
  CLEAN_SCRATCH_PROGRAM,
  resolveDemoOpenUIResponse,
  STARTER_PODCAST_PROGRAM,
} from "./rack-presets";
import { getRackLibrarySpec } from "./rack-schema";
import { validateProgramPatch } from "./validateProgram";

const { schema } = getRackLibrarySpec();
if (!schema) throw Error("Missing schema");
const parser = createParser(schema, "Rack");
const compile = (patch: string) => {
  const validation = validateProgramPatch(CLEAN_SCRATCH_PROGRAM, patch, "edit");
  expect(validation.ok, validation.error).toBe(true);
  const parsed = parser.parse(mergeStatements(CLEAN_SCRATCH_PROGRAM, patch));
  return compileRackGraph(parsed, parsed.stateDeclarations);
};
it("uses the mean stereo power of the actual panner", () => {
  const graph = compile(
    resolveDemoOpenUIResponse({
      prompt: "add a tremolo",
      currentProgram: CLEAN_SCRATCH_PROGRAM,
      mode: "edit",
    }).code,
  );
  const stage = graph.stages.find((s) => s.stageType === "tremolo");
  if (!stage) throw Error("tremolo missing");
  for (const stereo of [0, 50, 100]) {
    let power = 0;
    for (let n = 0; n < 2048; n++) {
      const osc = Math.sin((2 * Math.PI * n) / 2048);
      power += ((0.648 + 0.352 * osc) ** 2 + (0.648 + 0.352 * osc * (1 - stereo / 50)) ** 2) / 4096;
    }
    expect(
      evaluateStageTransferCurveDb(440, { ...stage, params: { mix: 100, depth: 80, stereo } }),
    ).toBeCloseTo(10 * Math.log10(power), 8);
  }
});
for (const clip of DEMO_CLIPS) {
  it(`agrees on frequency, direction and size in typed and clicked repairs for ${clip.shortName}`, () => {
    for (const pin of analyzeAudioBufferFaults(null, clip)) {
      const prompt = pin.patchPrompt;
      const result = resolveDemoOpenUIResponse({
        prompt,
        mode: "edit",
        currentProgram: CLEAN_SCRATCH_PROGRAM,
      });
      expect(result.code, prompt).toBe(buildFaultPinPatch(CLEAN_SCRATCH_PROGRAM, pin));
      expect(classifyPromptMode(prompt, STARTER_PODCAST_PROGRAM)).toBe("edit");
      const graph = compile(result.code);
      const stage = graph.stages.find((s) => s.stageType !== "gain");
      expect(stage?.params.freq, prompt).toBe(pin.hz);
      const actual = evaluateCompiledTransferCurveDb(pin.hz, graph);
      expect(Math.sign(actual)).toBe(Math.sign(pin.fixDeltaDb));
      expect(Math.abs(actual)).toBeGreaterThanOrEqual(Math.abs(pin.fixDeltaDb) - 0.001);
      if (pin.faultKind !== "hum") expect(Math.abs(actual - pin.fixDeltaDb)).toBeLessThan(0.11);
    }
  });
}
it("honors the sign of explicit EQ requests without translating a boost to a cut", () => {
  for (const [prompt, db, hz] of [
    ["boost 190Hz by 3dB", 3, 190],
    ["cut 2.8 kHz by 2 dB", -2, 2800],
    ["boost 4 kHz by 4 dB", 4, 4000],
  ] as const) {
    const graph = compile(
      resolveDemoOpenUIResponse({ prompt, mode: "edit", currentProgram: CLEAN_SCRATCH_PROGRAM })
        .code,
    );
    expect(evaluateCompiledTransferCurveDb(hz, graph), prompt).toBeCloseTo(db, 2);
  }
});
