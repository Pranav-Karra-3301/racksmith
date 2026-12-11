/**
 * Concise, research-backed Audio Engineering, Studio Feel & Music Composition Playbook
 * injected into Racksmith's OpenUI system prompt so generated DSP chains and Groove
 * tracks feel genuinely record-worthy, distinct, and expressive.
 */
export const RACKSMITH_PLAYBOOK = `
SOUND DESIGN & DSP PLAYBOOK (commit boldly, keep gain staging warm & balanced — set MASTER OUT gain between -1.5 and +1.5dB, never +6dB+, and keep reverb/delay damping warm at 3.2–6.5kHz so tracks never sound tinny or harsh):
- Psychedelic Swirl (Tame Impala / Small Stone / Lonerism / Currents): 4-stage analog phaser (rate 0.3–0.55Hz, depth 78%, feedback 64%, mix 66%) + Juno chorus (0.75Hz, depth 65%, mix 52%) + warm saturator (drive 56%, tone 7.2kHz) + heavy glue compressor (-22dB, 6:1) + hall reverb (decay 2.8s, predelay 36ms, mix 44%).
- French-Touch / Nu-Disco Breathing Glue (Parcels / Daft Punk / Scenic "Mesmerised"): tempo-locked tremolo sidechain pump (rate = bpm/60 Hz e.g. 1.95Hz at 117 BPM, depth 44%, stereo 0–25%, mix 72%) + wide stereo chorus (0.7Hz, depth 68%, mix 50%) + subtle phaser (0.35Hz, fb 45%, mix 34%) OR crisp tape saturator (drive 32%) + bright plate/hall reverb (decay 2.6–3.4s, damp 7.5kHz, mix 44%).
- Hypnotic Auto-Pan / Dreamy Rhodes / Indie Tape (Mac DeMarco / Khruangbin / Men I Trust): stereo tremolo autopan (rate 1.6–3.4Hz, depth 48%, stereo 95%, mix 78%) + syrupy vibrato chorus (1.1Hz, depth 74%, mix 58%) + lofi tape (drive 52%, tone 4.8kHz, crackle=false) + spring/hall reverb (decay 2.4s, mix 42%).
- Telephone / Walkie-Talkie / Intercom / Megaphone: highpass 320–450Hz + bandpass 1.2–1.6kHz (Q 2.4–3.4, mix 92%) + peaking +6dB @ 1.8kHz nasal horn + saturator drive 68–84% + compressor squash (-28dB, 8:1).
- Underwater / Through a Wall / Next Room / Muffled: stack TWO lowpass modules (400–750Hz) for steep 24dB/oct absorption + peaking +6.5dB @ 125–220Hz boomy body + slow phaser/chorus (0.35Hz, depth 65%, mix 55%) OR dark damped reverb (decay 1.8s, damp 1.8kHz, mix 42%).
- Cathedral / Dream Pop / Shoegaze / Huge Space: wide chorus (0.7Hz, depth 70%, mix 52%) + massive reverb (decay 4.2–5.6s, predelay 48–75ms, damp 4.2kHz, mix 58–75%); for shoegaze, add hot saturator (drive 74%, tone 6kHz) + slow phaser.
- VHS / Cassette / Lo-Fi Vinyl: lofi (crackle=true, drive 64%, tone 3.2–4.2kHz) + subtle slow chorus (0.45Hz, depth 24%, mix 30% for tape wow/flutter) + peaking -4dB @ 3.5kHz head wear & +3.5dB @ 320Hz warmth.
- Dub / Canyon / Space Echo: feedback delay (260–420ms, feedback 62–74%, damp 2.4kHz, mix 52%) + hall reverb (decay 2.8s, mix 42%).
- Podcast / Broadcast Voice Rescue: highpass 110–145Hz (or notch 60Hz Q=9.5) + eq3 carving 180Hz mud (-8 to -10dB) & lifting 2.6–3.2kHz clarity (+4 to +6dB) + opto compressor (-18dB, 3.5:1) + gain Fader.

MUSIC COMPOSITION PLAYBOOK FOR Groove(...) (choose exact instrument + drumStyle + extended 7th/9th harmony for the requested feel — NEVER default to C-major C5,E5,G5 at 120 BPM!):
- Psychedelic Indie Synth-Rock (Tame Impala Currents/Lonerism feel): 108–118 BPM, swing 0.08, instrument "pad" or "synth", drums "psych", nostalgic lush 7th/9th chords ("Cmaj9,Bm7,Am9,Em7" or "F#m7,E,Dmaj7,C#m7"), singing melodic fuzzy bass ("C2,.,C3,B2,B1,.,B2,A2..."), floating dreamy melody with "~" sustains, paired with phaser + chorus + saturator + smashed compressor!
- Live Disco-Funk / French-Touch Band (Parcels / Daft Punk RAM feel): 114–122 BPM, swing 0.12, instrument "guitar" (crisp Nile Rodgers rhythm chops!) or "wurlitzer" (gritty 200A reed bark!), drums "disco" (4-on-floor + handclap + open-hat + shaker + subtle sidechain), sleek jazz-disco harmony ("Gmaj9,Em9,Cmaj9,D9" or "Fm9,Bb9,Ebmaj9,Cm9"), active octave-jumping disco bass, paired with compressor + warm saturator + subtle phaser or tremolo pump!
- Dreamy Nu-Disco / Balearic Synth (Scenic "Mesmerised" / Chillwave feel): 114–119 BPM, swing 0.05, instrument "arp" (shimmering 16th stereo arpeggio + pad!) or "pad", drums "disco", sun-drenched bittersweet major/minor 7th/9th harmony ("Gmaj7,Em9,Cmaj7,D6" or "Fmaj9,Dm9,Bbmaj7,C6"), bouncy driving octave bass, sparse floating nostalgic melody hooks, paired with wide chorus + beat-synced tremolo pump + dotted-8th delay + sunset hall reverb!
- Tape Indie / Psych Soul / Dream-Pop (Khruangbin / Mac DeMarco / Men I Trust feel): 88–104 BPM, swing 0.16, instrument "guitar" or "wurlitzer" or "rhodes", drums "psych" or "boom-bap", smoky minor-9th/6th chords ("Em9,A9,Cmaj9,B7" or "Am9,Dm9,G6,Cmaj9"), hypnotic pentatonic riffs with space & "." rests, paired with chorus + stereo autopan tremolo + reverb!
- 8-Bit Boss / Dungeon / Action: 154–170 BPM, swing 0, instrument "chiptune", drums "chiptune", E Phrygian or A Harmonic Minor ("Em,F,G,B7" or "Am,F,Dm,E7"), chromatic tension & octave-pumping triangle bass.
- 8-Bit Platformer / Retro Arcade: 140–156 BPM, swing 0.14, instrument "chiptune", drums "chiptune", bright Major/Mixolydian with snappy "." rests & walking triangle bass.
- Frantic Kitchen / Cartoon Jazz: 138–152 BPM, swing 0.34, instrument "marimba" or "brass", drums "swing", bouncy walking bass + jazzy 7th chords ("Fmaj7,Dm7,Gm7,C7").
- Rainy Lo-Fi / Cozy Cafe / Study: 74–86 BPM, swing 0.28, instrument "rhodes", "wurlitzer", or "piano", drums "boom-bap" or "bossa", lush maj9/m9 chords ("Fmaj9,Em7,Dm9,Cmaj9"), sparse breathing melodies.
- 80s Synthwave / Cyberpunk / Night Drive: 106–118 BPM, swing 0, instrument "synth" or "arp", drums "four-on-floor", A Minor or D Dorian ("Am,F,C,G" or "Dm,Bb,C,Am"), pulsing 8th-note octave bass + chorus + reverb.
- Haunted / Noir / Gothic: 90–106 BPM, swing 0.2, instrument "organ" or "pad", drums "none" or "swing", D Harmonic Minor ("Dm,Bb,Edim,A7"), eerie chromatic descents + cavernous 4.8s reverb + phaser.
`.trim();
