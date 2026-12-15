import { expect, it } from "vitest";
import { signScore } from "./grooveScore";
import { synthesizeGrooveChannels } from "./grooveSynth";
import { grooveInstruments, hydrateInstrumentSamples } from "./sampleBank";
import { arrangeSong, findSong } from "./songCatalog";

const sampleRate = 12000;
const note = signScore({
  bpm: 120,
  title: "Test",
  instrument: "distguitar",
  drumStyle: "none",
  bassStyle: "funk",
  melody: "",
  bass: "",
  chords: ".",
  swing: 0,
  bassSteps: 4,
  leadSteps: 4,
  performance: "faithful",
  meter: "4/4",
});
function energy(data: Float32Array, start: number, end: number) {
  let sum = 0;
  for (const x of data.subarray(start * sampleRate, end * sampleRate)) sum += x * x;
  return sum;
}
it("plays ghosted electric guitar hits as short muted strokes", () => {
  const attack = (melody: string) =>
    synthesizeGrooveChannels(sampleRate, signScore({ ...note, melody }))[0];
  const ghost = attack("A2?,.,.,."),
    open = attack("A2,.,.,.");
  expect(energy(ghost, 0, 0.07)).toBeGreaterThan(0.05);
  expect(energy(ghost, 0.16, 0.42)).toBeLessThan(energy(open, 0.16, 0.42) * 0.03);
});
it("shares the acoustic sample bank and pairs the lower 12-string courses an octave apart", () => {
  const roots = [45, 57, 69, 81].map((midi) => {
    const freq = 440 * 2 ** ((midi - 69) / 12);
    const data = Float32Array.from({ length: sampleRate }, (_, i) =>
      Math.sin((2 * Math.PI * freq * i) / sampleRate),
    );
    return { data, midi, sampleRate, freq };
  });
  hydrateInstrumentSamples("pluck", roots);
  try {
    for (const lane of ["lead", "bass", "harmony"] as const) {
      const spec = signScore({
        ...note,
        instrument: "twelve",
        bassInstrument: "twelve",
        harmonyInstrument: "twelve",
        chords: lane === "harmony" ? "Am" : ".",
        melody: lane === "lead" ? "A3,.,A4,." : "",
        bass: lane === "bass" ? "A2,.,A4,." : "",
      });
      expect(grooveInstruments(spec)).toEqual(["pluck"]);
      const y = synthesizeGrooveChannels(sampleRate, spec)[0];
      expect(energy(y, 0, 0.3)).toBeGreaterThan(1);
      if (lane === "harmony") continue;
      const mag = (start: number, f: number) => {
        let s = 0,
          c = 0;
        for (let i = start + 600; i < start + 3000; i++) {
          s += (y[i] ?? 0) * Math.sin((2 * Math.PI * f * i) / sampleRate);
          c += (y[i] ?? 0) * Math.cos((2 * Math.PI * f * i) / sampleRate);
        }
        return Math.hypot(s, c);
      };
      const root = lane === "lead" ? 220 : 110;
      expect(mag(0, root * 2)).toBeGreaterThan(0.16 * mag(0, root));
      expect(mag(sampleRate, 880)).toBeLessThan(0.06 * mag(sampleRate, 440));
    }
  } finally {
    hydrateInstrumentSamples("pluck", []);
  }
});
it.each([44100, 48000])("lets a held acoustic note ring at %i Hz when offline", (rate) => {
  const y = synthesizeGrooveChannels(
    rate,
    signScore({
      ...note,
      instrument: "pluck",
      melody: "A#3,~,~,~",
    }),
  )[0];
  const segment = (start: number) =>
    y.subarray(start * rate, (start + 0.15) * rate).reduce((sum, x) => sum + x * x, 0);
  const attack = segment(0.05),
    sustain = segment(1.05);
  // A pluck should lose energy over the first second without disappearing.
  expect(sustain / attack).toBeGreaterThan(0.004);
  expect(sustain / attack).toBeLessThan(0.2);
});

it("never doubles the bottom of a chord when the sample bank only covers its lower notes", () => {
  const spec = signScore({ ...note, instrument: "piano", chords: "Cmaj7" });
  const fallback = synthesizeGrooveChannels(sampleRate, spec)[0];
  const roots = [36, 40, 44, 46].map((midi) => {
    const freq = 440 * 2 ** ((midi - 69) / 12);
    const data = Float32Array.from({ length: sampleRate }, (_, i) =>
      Math.sin((2 * Math.PI * freq * i) / sampleRate),
    );
    return { data, midi, sampleRate, freq };
  });
  hydrateInstrumentSamples("piano", roots);
  try {
    const mixed = synthesizeGrooveChannels(sampleRate, spec)[0];
    expect(mixed.every((v, i) => v === fallback[i])).toBe(true);
  } finally {
    hydrateInstrumentSamples("piano", []);
  }
});
it("lets the finger-bass attack decay without buzzing through the note", () => {
  const y = synthesizeGrooveChannels(sampleRate, signScore({ ...note, bass: "A1,~,~,~" }))[0];
  const mag = (f: number) => {
    let s = 0,
      c = 0;
    for (let i = 1200; i < 4800; i++) {
      const t = (2 * Math.PI * f * i) / sampleRate;
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - 1200)) / 3600);
      s += (y[i] ?? 0) * Math.sin(t) * window;
      c += (y[i] ?? 0) * Math.cos(t) * window;
    }
    return Math.hypot(s, c);
  };
  expect(mag(110)).toBeGreaterThan(mag(55) * 0.12);
  // The first octave of a pocket speaker may be above the fundamental and its second harmonic.
  expect(mag(220)).toBeGreaterThan(mag(55) * 0.09);
  expect(mag(550)).toBeLessThan(mag(55) * 0.012);
});
it("lets a finished multi-bar take settle while a loop keeps its final downbeat", () => {
  const song = findSong("Billie Jean");
  if (!song) throw Error("missing song");
  const spec = arrangeSong(song);
  const once = synthesizeGrooveChannels(sampleRate, spec)[0];
  const repeat = synthesizeGrooveChannels(
    sampleRate,
    signScore({ ...spec, performance: "loop" }),
  )[0];
  const end = once.length / sampleRate;
  expect(energy(once, end - 0.08, end)).toBeLessThan(energy(repeat, end - 0.08, end) * 0.2);
  expect(energy(once, 0, 2)).toBeCloseTo(energy(repeat, 0, 2), 5);
});

it("sustains the flute pitch with or without a sample bank", () => {
  const lead = signScore({ ...note, instrument: "flute", melody: "A4,~,~,~" });
  const y = synthesizeGrooveChannels(sampleRate, lead)[0];
  const mag = (f: number) => {
    let s = 0,
      c = 0;
    for (let i = sampleRate * 0.15; i < sampleRate * 0.55; i++) {
      const t = (2 * Math.PI * f * i) / sampleRate;
      s += (y[i] ?? 0) * Math.sin(t);
      c += (y[i] ?? 0) * Math.cos(t);
    }
    return Math.hypot(s, c);
  };
  expect(energy(y, 0.1, 0.6)).toBeGreaterThan(0.05);
  expect(mag(440)).toBeGreaterThan(mag(466) * 5);
  expect(mag(440)).toBeGreaterThan(mag(880) * 2);
});

it("keeps a short faithful A1 on pitch under a trap kit", () => {
  const bass = signScore({
    ...note,
    bpm: 93,
    bassStyle: "trap",
    bass: "A1,.,.,.,.,.,.,.,.,.,.,.,.,.,.,.",
    bassSteps: 16,
  });
  const y = synthesizeGrooveChannels(sampleRate, bass)[0];
  let best = 0,
    pitch = 0;
  for (let f = 51; f <= 61; f += 0.25) {
    let s = 0,
      c = 0;
    const length = Math.floor((sampleRate * 60) / (93 * 4));
    for (let i = 0; i < length; i++) {
      const t = (2 * Math.PI * f * i) / sampleRate;
      const a = (y[i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length));
      s += a * Math.sin(t);
      c += a * Math.cos(t);
    }
    if (Math.hypot(s, c) > best) {
      best = Math.hypot(s, c);
      pitch = f;
    }
  }
  expect(Math.abs(pitch - 55)).toBeLessThan(1);
});

it.each(["strings", "organ", "flute"] as const)(
  "leaves room for rests between short sampled %s notes",
  (instrument) => {
    const data = Float32Array.from({ length: sampleRate }, (_, i) =>
      Math.sin((2 * Math.PI * 440 * i) / sampleRate),
    );
    hydrateInstrumentSamples(
      instrument,
      [57, 63, 69, 75].map((midi) => ({
        data,
        midi,
        sampleRate,
        freq: 440 * 2 ** ((midi - 69) / 12),
      })),
    );
    try {
      const lead = signScore({
        ...note,
        instrument,
        bpm: 120,
        leadSteps: 16,
        melody: "A4,.,A4,.,A4,.,A4,.,A4,.,A4,.,A4,.,A4,.",
      });
      const y = synthesizeGrooveChannels(sampleRate, lead)[0];
      expect(energy(y, 0.136, 0.24)).toBeLessThan(energy(y, 0.03, 0.124) * 0.1);
      expect(energy(y, 0.19, 0.24)).toBeLessThan(energy(y, 0.03, 0.124) * 0.008);
    } finally {
      hydrateInstrumentSamples(instrument, []);
    }
  },
);

it.each(["distguitar", "brass", "strings"] as const)(
  "retains the fundamental under a sampled %s with very strong overtones",
  (instrument) => {
    const f = instrument === "distguitar" ? 110 : 220;
    const data = Float32Array.from(
      { length: sampleRate },
      (_, i) =>
        0.65 * Math.sin((2 * Math.PI * 2 * f * i) / sampleRate) +
        (instrument === "distguitar" ? 0.1 : 0) * Math.sin((2 * Math.PI * f * i) / sampleRate),
    );
    hydrateInstrumentSamples(
      instrument,
      [39, 45, 51, 57].map((midi) => ({
        data,
        midi,
        sampleRate,
        freq: 440 * 2 ** ((midi - 69) / 12),
      })),
    );
    try {
      const y = synthesizeGrooveChannels(
        sampleRate,
        signScore({ ...note, instrument, melody: f === 110 ? "A2,.,.,." : "A3,.,.,." }),
      )[0];
      const mag = (f: number) => {
        let s = 0,
          c = 0;
        for (let i = 120; i < 2520; i++) {
          const t = (2 * Math.PI * f * i) / sampleRate;
          s += (y[i] ?? 0) * Math.sin(t);
          c += (y[i] ?? 0) * Math.cos(t);
        }
        return Math.hypot(s, c);
      };
      expect(mag(f) / mag(2 * f)).toBeGreaterThan(0.16);
      expect(mag(f) / mag(2 * f)).toBeLessThan(0.8);
    } finally {
      hydrateInstrumentSamples(instrument, []);
    }
  },
);

it("lifts the bow between short string chords without clipping sustained ones", () => {
  const play = (melody: string) =>
    synthesizeGrooveChannels(sampleRate, signScore({ ...note, instrument: "strings", melody }))[0];
  const short = play("C4+E4+G4,C4+E4+G4,.,.");
  const long = play("C4+E4+G4,~,~,~");
  expect(energy(short, 0.438, 0.494)).toBeLessThan(energy(short, 0.2, 0.256) * 0.14);
  expect(energy(long, 0.438, 0.494)).toBeGreaterThan(energy(long, 0.2, 0.256) * 0.3);
});

it.each(["strings", "choir", "pad"] as const)(
  "makes a quick %s turn audible alongside held notes",
  (instrument) => {
    const y = synthesizeGrooveChannels(
      sampleRate,
      signScore({
        ...note,
        instrument,
        bpm: 150,
        leadSteps: 16,
        melody: "C4,.,.,.,.,.,.,.,C4,~,~,~,~,~,~,~",
      }),
    )[0];
    const short = energy(y, 0.025, 0.07);
    const held = energy(y, 0.925, 0.97);
    expect(short).toBeGreaterThan(held * 0.25);
    expect(energy(y, 0.105, 0.155)).toBeLessThan(short * 0.03);
  },
);

it.each([12000, 44100, 48000])("retains the low string on muted power chords at %i Hz", (rate) => {
  const y = synthesizeGrooveChannels(
    rate,
    signScore({
      ...note,
      leadSteps: 16,
      melody: "E2+B2?,.,F2+C3?,.,G2+D3?,.,A2+E3?,.,.,.,.,.,.,.,.,.",
    }),
  )[0];
  for (const [index, target] of [82.41, 87.31, 98, 110].entries()) {
    const start = Math.round((index * rate) / 4),
      frames = Math.round(0.125 * rate);
    const strength = (hz: number) => {
      let re = 0,
        im = 0;
      for (let i = 0; i < frames; i++) {
        const t = 2 * Math.PI * i;
        const v = (y[start + i] ?? 0) * (0.5 - 0.5 * Math.cos(t / (frames - 1)));
        re += v * Math.cos((t * hz) / rate);
        im += v * Math.sin((t * hz) / rate);
      }
      return Math.hypot(re, im);
    };
    const f = Array.from({ length: 49 }, (_, i) => target + (i - 24) * 0.5);
    const best = f.map((hz) => ({ hz, v: strength(hz) })).sort((a, b) => b.v - a.v)[0]?.hz ?? 0;
    expect(Math.abs(1200 * Math.log2(best / target)), String(target)).toBeLessThan(50);
  }
});

it("lets a saw lead hold a phrase while the plucked synth recedes", () => {
  const tone = (instrument: "synth" | "saw") =>
    synthesizeGrooveChannels(sampleRate, signScore({ ...note, instrument, melody: "F5,~,~,~" }))[0];
  const sustain = (voice: "synth" | "saw") => {
    const out = tone(voice);
    return energy(out, 0.77, 1.08) / energy(out, 0.03, 0.34);
  };
  expect(sustain("saw")).toBeGreaterThan(0.18);
  expect(sustain("synth")).toBeLessThan(0.1);
  const a = findSong("Take On Me"),
    b = findSong("Blinding Lights");
  if (!a || !b) throw Error("missing arrangement");
  expect(arrangeSong(a).instrument).not.toBe(arrangeSong(b).instrument);
  expect(arrangeSong(a, "on saw synth").instrument).toBe("saw");
  expect(arrangeSong(b, "on piano").instrument).toBe("piano");
});
it("brings the pitched bad guy response into the second bar", () => {
  const s = findSong("bad guy");
  if (!s) throw Error("missing arrangement");
  const bars = arrangeSong(s).melody.split(" ");
  expect(bars[0]).not.toMatch(/[A-G]/);
  expect(bars[1]).toMatch(/[A-G]/);
});

it("keeps the sampled bow through a descending slide and lands on its destination", () => {
  // A sample containing only a second harmonic distinguishes it from the built-in oscillator.
  const data = Float32Array.from({ length: sampleRate * 2 }, (_, i) =>
    Math.sin((2 * Math.PI * 880 * i) / sampleRate),
  );
  hydrateInstrumentSamples(
    "strings",
    [51, 57, 63, 69].map((midi) => ({
      data,
      midi,
      sampleRate,
      freq: 440 * 2 ** ((midi - 69) / 12),
    })),
  );
  try {
    const y = synthesizeGrooveChannels(
      sampleRate,
      signScore({
        ...note,
        instrument: "strings",
        melody: "A4>E4,~,.,.",
      }),
    )[0];
    const power = (start: number, hz: number) => {
      let re = 0,
        im = 0;
      for (let i = Math.round(start * sampleRate); i < (start + 0.055) * sampleRate; i++) {
        const t = (2 * Math.PI * hz * i) / sampleRate;
        re += (y[i] ?? 0) * Math.cos(t);
        im += (y[i] ?? 0) * Math.sin(t);
      }
      return Math.hypot(re, im);
    };
    expect(power(0.25, 880)).toBeGreaterThan(20 * power(0.25, 440));
    expect(power(0.92, 659.26)).toBeGreaterThan(12 * power(0.92, 880));
    expect(power(0.92, 659.26)).toBeGreaterThan(0.5 * power(0.25, 880));
  } finally {
    hydrateInstrumentSamples("strings", []);
  }
});
