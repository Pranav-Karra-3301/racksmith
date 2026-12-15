export type DemoClipId =
  | "podcast-mic"
  | "bohemian-rhapsody"
  | "billie-jean"
  | "hotel-california"
  | "copacabana"
  | "nu-disco-psych"
  | "raw-synth-arp"
  | "arcade-platformer"
  | "arcade-maze"
  | "funk-rhodes"
  | "bedroom-acoustic";

export interface DemoClipMeta {
  id: DemoClipId;
  name: string;
  shortName: string;
  issueTag: string;
  description: string;
  durationSec: number;
  audioUrl?: string;
  highlightFreqs: Array<{ hz: number; label: string; severity: "warn" | "info" }>;
}

export const DEMO_CLIPS: DemoClipMeta[] = [
  {
    id: "podcast-mic",
    name: "Podcast Mic · Hum + Mud",
    shortName: "Podcast Mic",
    issueTag: "60Hz HUM · 180Hz MUD · 6.5kHz ESS",
    description:
      "Real spoken podcast host recorded on a noisy desk mic with 60Hz AC mains hum, boxy 180Hz room mud, and harsh 6.5kHz sibilance.",
    durationSec: 11.15,
    audioUrl: "/audio/podcast-mic-raw.mp3",
    highlightFreqs: [
      { hz: 60, label: "60Hz HUM", severity: "warn" },
      { hz: 180, label: "180Hz MUD", severity: "warn" },
      { hz: 6500, label: "6.5kHz ESS", severity: "info" },
    ],
  },
  {
    id: "bohemian-rhapsody",
    name: "Bohemian Rhapsody · Bb Piano Ballad",
    shortName: "Bohemian Rhapsody",
    issueTag: "72 BPM · Bb BALLAD · 53s",
    description:
      "16-bar concert grand piano ballad in Bb major with rolling intro arpeggios, Bb7/Ab & Bb/D slash bass inversions, and a rising emotional climax.",
    durationSec: 53.33,
    highlightFreqs: [
      { hz: 260, label: "72 BPM · PIANO", severity: "info" },
      { hz: 3200, label: "HAMMER SHINE", severity: "warn" },
    ],
  },
  {
    id: "billie-jean",
    name: "Billie Jean · F#m Bass & Synth Pocket",
    shortName: "Billie Jean",
    issueTag: "117 BPM · F#m FUNK · 41s",
    description:
      "20-bar 117 BPM F# minor funk pocket anchored by the iconic pumping bassline, tight kick–snare groove, and glassy G#m/F# synth string stabs.",
    durationSec: 41.03,
    highlightFreqs: [
      { hz: 92, label: "117 BPM · FUNK", severity: "info" },
      { hz: 2800, label: "SYNTH STABS", severity: "warn" },
    ],
  },
  {
    id: "hotel-california",
    name: "Hotel California · Bm Guitar Arpeggio",
    shortName: "Hotel California",
    issueTag: "75 BPM · Bm BALLAD · 51s",
    description:
      "A 12-string B minor arpeggio with changing picking patterns and a descending bass line. An upper-register phrase answers in the second half.",
    durationSec: 51.2,
    highlightFreqs: [
      { hz: 247, label: "75 BPM · BALLAD", severity: "info" },
      { hz: 3600, label: "ARPEGGIO AIR", severity: "warn" },
    ],
  },
  {
    id: "copacabana",
    name: "Copacabana · Gm Latin-Disco Brass",
    shortName: "Copacabana",
    issueTag: "116 BPM · Gm DISCO · 41s",
    description:
      "20-bar 116 BPM Latin-disco brass showcase opening with the chromatic Gm9–Gbm9–Fm9 shuttle, octave disco bass, and a brass chorus.",
    durationSec: 41.38,
    highlightFreqs: [
      { hz: 196, label: "116 BPM · BRASS", severity: "info" },
      { hz: 2400, label: "LATIN BRASS", severity: "warn" },
    ],
  },
  {
    id: "nu-disco-psych",
    name: "Sunlit Nu-Disco · Psych Synth & Guitar",
    shortName: "Sunlit Nu-Disco",
    issueTag: "117 BPM · NU-DISCO",
    description:
      "Dreamy 117 BPM Balearic nu-disco & indie-psych groove with Juno stereo pads, shimmering 16th arps, Nile Rodgers guitar chops, and French-touch disco drums.",
    durationSec: 8.21,
    highlightFreqs: [
      { hz: 220, label: "WARM PAD", severity: "info" },
      { hz: 3600, label: "GUITAR SHINE", severity: "warn" },
    ],
  },
  {
    id: "raw-synth-arp",
    name: "Raw Synth Arp · Harsh & Piercing",
    shortName: "Raw Synth Arp",
    issueTag: "4.8kHz BITE · DYNAMIC PEAKS",
    description:
      "Punchy D-minor analog arpeggio with spiky transient highs. Try it with live phaser, chorus, reverb, or AM radio patching.",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 1350, label: "1.35kHz AM", severity: "info" },
      { hz: 4800, label: "4.8kHz BITE", severity: "warn" },
    ],
  },
  {
    id: "arcade-platformer",
    name: "8-Bit Platformer · NES Overworld",
    shortName: "8-Bit Platformer",
    issueTag: "152 BPM · NES 2A03",
    description:
      "Bouncy 8-bit NES pulse-wave overworld anthem with 25%/50% duty lead, rapid 30Hz chord arpeggios, staccato triangle bass, and LFSR noise percussion.",
    durationSec: 6.32,
    highlightFreqs: [
      { hz: 1400, label: "PULSE LEAD", severity: "info" },
      { hz: 5200, label: "8-BIT EDGE", severity: "warn" },
    ],
  },
  {
    id: "arcade-maze",
    name: "Retro Maze Chase · Arcade Synth",
    shortName: "Retro Maze Chase",
    issueTag: "136 BPM · ARCADE",
    description:
      "Quirky 1980s arcade maze chase theme with rapid octave-jump square-wave hooks, chromatic turnaround, waka-blip synth accents, and bouncy bass.",
    durationSec: 7.06,
    highlightFreqs: [
      { hz: 980, label: "ARCADE LEAD", severity: "info" },
      { hz: 4200, label: "SYNTH CHIRP", severity: "warn" },
    ],
  },
  {
    id: "funk-rhodes",
    name: "Funk Clav & Rhodes · E-Dorian Groove",
    shortName: "Funk Rhodes",
    issueTag: "116 BPM · FUNK",
    description:
      "Warm 1970s Rhodes tines, snappy Clavinet syncopation, slap-funk bass, and crisp drums. Try it with chorus, reverb, tape, or AM radio.",
    durationSec: 8.28,
    highlightFreqs: [
      { hz: 240, label: "FUNK BODY", severity: "info" },
      { hz: 3200, label: "CLAV BITE", severity: "warn" },
    ],
  },
  {
    id: "bedroom-acoustic",
    name: "Bedroom Acoustic · Thin & Brittle",
    shortName: "Bedroom Acoustic",
    issueTag: "THIN BODY · 3.4kHz BRITTLE",
    description:
      "Strummed acoustic guitar lacking low-end chest warmth with metallic 3.4kHz string brittleness.",
    durationSec: 8.0,
    highlightFreqs: [
      { hz: 180, label: "THIN BODY", severity: "info" },
      { hz: 3400, label: "3.4kHz BRITTLE", severity: "warn" },
    ],
  },
];
