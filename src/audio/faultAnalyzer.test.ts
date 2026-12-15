import { describe, expect, it } from "vitest";
import { analyzeAudioBufferFaults } from "./faultAnalyzer";

function stereo(seconds: number, sampleRate = 48000) {
  const length = Math.round(sampleRate * seconds);
  const channels = [new Float32Array(length), new Float32Array(length)] as const;
  return {
    length,
    sampleRate,
    numberOfChannels: 2,
    getChannelData: (ch: 0 | 1) => channels[ch],
  } as AudioBuffer;
}

function tone(buffer: AudioBuffer, channel: number, hz: number, gain: number, start = 0) {
  const data = buffer.getChannelData(channel);
  for (let n = Math.floor(start * buffer.sampleRate); n < data.length; n++) {
    data[n] = gain * Math.sin((2 * Math.PI * n * hz) / buffer.sampleRate);
  }
}

describe("local recording analysis", () => {
  it.each([0, 0.0001])("returns no suggested repairs for an inactive signal (%f)", (gain) => {
    const clip = stereo(2);
    tone(clip, 0, 60, gain);
    expect(analyzeAudioBufferFaults(clip, null)).toEqual([]);
  });

  it("leaves a clean tone alone", () => {
    const clip = stereo(2);
    tone(clip, 0, 440, 0.1);
    expect(analyzeAudioBufferFaults(clip, null)).toEqual([]);
  });

  it.each([44100, 48000])("detects right-channel hum after a quiet intro at %i Hz", (sr) => {
    const clip = stereo(8, sr);
    tone(clip, 1, 50, 0.07, 5);
    expect(analyzeAudioBufferFaults(clip, null).map((pin) => pin.hz)).toEqual([50]);
  });

  it("keeps opposite-phase hum audible to the detector", () => {
    const clip = stereo(2);
    tone(clip, 0, 60, 0.05);
    tone(clip, 1, 60, -0.05);
    expect(analyzeAudioBufferFaults(clip, null).map((pin) => pin.hz)).toEqual([60]);
  });

  it("does not detect an aliased band above Nyquist", () => {
    const clip = stereo(2, 8000);
    tone(clip, 0, 1500, 0.2);
    expect(analyzeAudioBufferFaults(clip, null)).toEqual([]);
  });
});
