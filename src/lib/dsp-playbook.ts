/**
 * Concise, research-backed Audio Engineering, Studio Feel & Music Composition Playbook
 * injected into Racksmith's OpenUI system prompt so generated DSP chains and Groove
 * tracks feel genuinely record-worthy, distinct, and immediately recognizable.
 */
export const RACKSMITH_PLAYBOOK = `
SOUND DESIGN & DSP PLAYBOOK (commit boldly, keep gain staging warm & balanced — set MASTER OUT gain between -1.5 and +1.5dB, never +6dB+, and keep reverb/delay damping warm at 3.2–6.5kHz so tracks never sound tinny or harsh):
- Psychedelic Swirl (Tame Impala / Small Stone / Lonerism / Currents): 4-stage analog phaser (rate 0.3–0.55Hz, depth 78%, feedback 64%, mix 66%) + Juno chorus (0.75Hz, depth 65%, mix 52%) + warm saturator (drive 56%, tone 7.2kHz) + heavy glue compressor (-22dB, 6:1) + hall reverb (decay 2.8s, predelay 36ms, damp 5.2kHz, mix 44%).
- French-Touch / Nu-Disco Breathing Glue (Parcels / Daft Punk / Scenic "Mesmerised"): tempo-locked tremolo sidechain pump (rate = bpm/60 Hz e.g. 1.95Hz at 117 BPM, depth 44%, stereo 0–25%, mix 72%) + wide stereo chorus (0.7Hz, depth 68%, mix 50%) + subtle phaser (0.35Hz, fb 45%, mix 34%) OR crisp tape saturator (drive 32%) + silky plate/hall reverb (decay 2.6–3.4s, damp 6.2kHz, mix 44%).
- Hypnotic Auto-Pan / Dreamy Rhodes / Indie Tape (Mac DeMarco / Khruangbin / Men I Trust): stereo tremolo autopan (rate 1.6–3.4Hz, depth 48%, stereo 95%, mix 78%) + syrupy vibrato chorus (1.1Hz, depth 74%, mix 58%) + lofi tape (drive 52%, tone 4.8kHz, crackle=false) + spring/hall reverb (decay 2.4s, damp 4.8kHz, mix 42%).
- Telephone / Walkie-Talkie / Intercom / Megaphone: highpass 320–450Hz + bandpass 1.2–1.6kHz (Q 2.4–3.4, mix 92%) + peaking +6dB @ 1.8kHz nasal horn + saturator drive 68–84% + compressor squash (-28dB, 8:1).
- Underwater / Through a Wall / Next Room / Muffled: stack TWO lowpass modules (400–750Hz) for steep 24dB/oct absorption + peaking +6.5dB @ 125–220Hz boomy body + slow phaser/chorus (0.35Hz, depth 65%, mix 55%) OR dark damped reverb (decay 1.8s, damp 1.8kHz, mix 42%).
- Cathedral / Dream Pop / Shoegaze / Huge Space: wide chorus (0.7Hz, depth 70%, mix 52%) + massive reverb (decay 4.2–5.6s, predelay 48–75ms, damp 4.2kHz, mix 58–75%); for shoegaze, add hot saturator (drive 74%, tone 6kHz) + slow phaser.
- VHS / Cassette / Lo-Fi Vinyl: lofi (crackle=true, drive 64%, tone 3.2–4.2kHz) + subtle slow chorus (0.45Hz, depth 24%, mix 30% for tape wow/flutter) + peaking -4dB @ 3.5kHz head wear & +3.5dB @ 320Hz warmth.
- Dub / Canyon / Space Echo: feedback delay (260–420ms, feedback 62–74%, damp 3.2kHz, mix 52%) + hall reverb (decay 2.8s, damp 4.5kHz, mix 42%).
- Podcast / Broadcast Voice Rescue: highpass 110–145Hz (or notch 60Hz Q=9.5) + eq3 carving 180Hz mud (-8 to -10dB) & lifting 2.6–3.2kHz clarity (+4 to +6dB) + opto compressor (-18dB, 3.5:1) + gain Fader.

SYNTHESIZER PHYSICS & ICONIC SONG PLAYBOOK FOR Groove(...):
- ENGINE RULES: BPM supports 54–190. Chords play 1 clean chord symbol per bar (voiced in C3–B3; supports slash chords like Bb/D, D/F#, m7b5, 7b9, 7#9, maj9, m9, 11, 13, dim, aug, 5 — NEVER write arrows like "A -> B" inside a chord slot!). Lead melody is monophonic (sweet spot C4–G5; "." rest, "~" sustain). Bass is monophonic (sweet spot E1–G3). For 16–24 bar songs, Groove automatically softens bars 1–4 (intro), lifts bars 9–16 (chorus climax), and inserts 8-bar drum turnaround fills — structure your sections to ride that arc!
- NAMED SONGS, TUNES & ICONIC BEATS (e.g., "Bohemian Rhapsody", "Copacabana", "Hotel California", "Billie Jean", "Take On Me", "Tieduprightnow by Parcels", "Mesmerised by Scenic"):
  1. When web_search is available, run 1–2 quick lookups FIRST to verify the song's REAL BPM, REAL key, iconic chord progression, signature instrument(s), and iconic drum beat — NEVER guess a random key or tempo!
  2. If the user did NOT ask for a genre/instrument flip, match the song's AUTHENTIC original instrument, tempo, and beat feel (e.g. Latin-disco brass/piano + disco groove at 116 BPM in G minor for Copacabana; intimate 72 BPM piano ballad intro in Bb for Bohemian Rhapsody; crisp 117 BPM funk/disco beat + pulsing F#m bassline for Billie Jean; bright 169 BPM synth + four-on-floor for Take On Me). Only flip instrument/genre when explicitly asked (e.g. "Bohemian Rhapsody in synth pop" or "Hotel California piano").
  3. MAKE IT IMMEDIATELY RECOGNIZABLE IN BARS 1–8: open with the song's signature instrumental hook, chromatic chord turnaround, arpeggio pattern, or unmistakable bassline/beat groove right away (don't hide it behind generic chords!), and unfold a full 16–24 bar (~40–60s) arrangement (16–24 bar chords, 128–192 eighth-note melody tokens, 64–128 bass tokens).
- SHORT BEAT / LOOP REQUESTS (e.g. "funk loop", "overcooked beat"): 4–8 bars (~8–18s) is punchy and instant.
- GENRE PALETTES (never default to generic C-major C5,E5,G5 at 120 BPM!):
  - Psychedelic Synth-Rock (Tame Impala feel): 108–118 BPM, swing 0.08, "pad" or "synth", drums "psych", lush 7th/9th chords, singing fuzzy bass, phaser + chorus + saturator + compressor.
  - Disco-Funk / Latin Disco / French-Touch (Parcels / Daft Punk / Copacabana feel): 102–122 BPM, swing 0.08–0.12, "guitar", "brass", or "wurlitzer", drums "disco", 9th/13th/m7b5 harmony, active octave bass, compressor + tape + phaser/tremolo pump.
  - Dreamy Nu-Disco / Balearic (Scenic "Mesmerised" feel): 114–119 BPM, swing 0.05, "arp" or "pad", drums "disco", bittersweet maj7/m9/6 harmony, octave bass, wide chorus + tempo-synced tremolo pump + dotted-8th delay + hall reverb.
  - Tape Indie / Psych Soul (Khruangbin / Mac DeMarco / Men I Trust feel): 88–104 BPM, swing 0.16, "guitar", "wurlitzer", or "rhodes", drums "psych" or "boom-bap", smoky m9/6 chords, hypnotic pentatonic riffs, chorus + autopan tremolo + reverb.
  - 8-Bit Arcade / Boss: 140–170 BPM, swing 0–0.14, "chiptune", drums "chiptune", snappy "." rests & octave-pumping triangle bass.
  - Kitchen / Cartoon Jazz: 138–152 BPM, swing 0.34, "marimba" or "brass", drums "swing", walking bass + 7th chords.
  - Rainy Lo-Fi / Cafe: 74–86 BPM, swing 0.28, "rhodes", "wurlitzer", or "piano", drums "boom-bap" or "bossa", lush maj9/m9 chords.
  - 80s Synthwave / Synth-Pop: 106–130 BPM, swing 0–0.04, "synth" or "arp", drums "four-on-floor" or "disco", pulsing 8th octave bass + Juno chorus + dotted-8th delay + hall reverb.
  - Haunted / Gothic: 84–106 BPM, swing 0.15, "organ" or "pad", drums "none" or "swing", harmonic minor + dim7 chords + cavernous 4.8s reverb + phaser.
`.trim();
