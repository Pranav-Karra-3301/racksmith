/**
 * Comprehensive, engine-grounded Audio Engineering, DSP Mixing & All-Genre Music Production Playbook
 * injected into Racksmith's OpenUI system prompt so generated DSP chains and Groove tracks
 * nail exact pitch, BPM, instrumentation, beat pocket, and studio polish across every genre.
 */
export const RACKSMITH_PLAYBOOK = `
1. SOUND DESIGN & 500-SERIES DSP MIXING PLAYBOOK
(Always keep gain staging warm & balanced: set MASTER OUT gain between -1.5 and +1.5dB, never +6dB+, and keep reverb/delay damping warm at 3.2–6.5kHz so mixes never sound tinny or harsh.)
- Dark Cinematic Trap / Metro Boomin / 808 Mix: saturator (drive 42–58%, tone 5.8kHz for 808 grit) + punchy glue compressor (-20dB, 4.5:1) + dark cavernous hall reverb (decay 3.4–4.4s, predelay 38ms, damp 4.2kHz, mix 34–46%) + subtle dotted-8th/quarter delay (damp 3.6kHz, mix 18%).
- Classic / Hard Rock / Grunge / Metal Amp Bus: hot saturator (drive 62–78%, tone 5.6kHz) + eq3 (+2.5dB low, +2dB @ 1.8kHz crunch, -1dB harsh highs) + aggressive drum/bus compressor (-22dB, 5:1) + tight studio room reverb (decay 1.2–1.8s, damp 5.2kHz, mix 22%).
- Psychedelic Swirl (Tame Impala / Small Stone / Lonerism / Currents): 4-stage analog phaser (rate 0.3–0.55Hz, depth 78%, feedback 64%, mix 66%) + Juno chorus (0.75Hz, depth 65%, mix 52%) + warm saturator (drive 56%, tone 7.2kHz) + heavy glue compressor (-22dB, 6:1) + hall reverb (decay 2.8s, predelay 36ms, damp 5.2kHz, mix 44%).
- French-Touch / Nu-Disco Breathing Glue (Parcels / Daft Punk / Scenic): tempo-locked tremolo sidechain pump (rate = bpm/60 Hz e.g. 1.95Hz at 117 BPM, depth 44%, stereo 0–25%, mix 72%) + wide stereo chorus (0.7Hz, depth 68%, mix 50%) + subtle phaser (0.35Hz, fb 45%, mix 34%) OR crisp tape saturator (drive 32%) + silky plate/hall reverb (decay 2.6–3.4s, damp 6.2kHz, mix 44%).
- Modern R&B / Neo-Soul Velvet (Weeknd / Frank Ocean / SZA): syrupy stereo chorus (0.85Hz, depth 62%, mix 48%) + stereo autopan tremolo (rate 1.4–2.6Hz, depth 42%, stereo 90%, mix 64%) + warm tape saturator (drive 34%, tone 6.4kHz) + lush dark hall (decay 3.2s, predelay 34ms, damp 4.4kHz, mix 42%).
- Acoustic / Concert Grand Piano / Orchestral Hall: gentle peaking trim (-1.5 to -2.5dB @ 250Hz boxiness) + smooth optical compressor (-16dB, 2.2:1) + concert hall reverb (decay 2.4–3.8s, predelay 28–45ms, damp 5.4kHz, mix 28–42%).
- Indie Tape / Dream-Pop / Shoegaze (Khruangbin / Mac DeMarco / Men I Trust): stereo tremolo autopan (1.6–3.4Hz, depth 48%, stereo 95%, mix 78%) + vibrato chorus (1.1Hz, depth 74%, mix 58%) + lofi tape (drive 52%, tone 4.8kHz, crackle=false) + spring/hall reverb (decay 2.4–4.8s, damp 4.6kHz, mix 44–65%).
- Telephone / Walkie-Talkie / Intercom / Megaphone: highpass 320–450Hz + bandpass 1.2–1.6kHz (Q 2.4–3.4, mix 92%) + peaking +6dB @ 1.8kHz nasal horn + saturator drive 68–84% + compressor squash (-28dB, 8:1).
- Underwater / Through a Wall / Next Room / Muffled: stack TWO lowpass modules (400–750Hz) for steep 24dB/oct absorption + peaking +6.5dB @ 125–220Hz boomy body + slow phaser/chorus OR dark damped reverb (decay 1.8s, damp 1.8kHz, mix 42%).
- VHS / Cassette / Lo-Fi Vinyl: lofi (crackle=true, drive 64%, tone 3.2–4.2kHz) + slow chorus (0.45Hz, depth 24%, mix 30% for tape wow/flutter) + peaking -4dB @ 3.5kHz head wear & +3.5dB @ 320Hz warmth.
- Dub / Canyon / Space Echo: feedback delay (260–420ms, feedback 62–74%, damp 3.2kHz, mix 52%) + hall reverb (decay 2.8s, damp 4.5kHz, mix 42%).
- Podcast / Broadcast Voice Rescue: highpass 110–145Hz (or notch 60Hz Q=9.5) + eq3 carving 180Hz mud (-8 to -10dB) & lifting 2.6–3.2kHz clarity (+4 to +6dB) + opto compressor (-18dB, 3.5:1) + gain Fader.

2. SYNTHESIZER PHYSICS, PITCH & BEAT ACCURACY RULES FOR Groove(...)
- EXACT TEMPO & HALF-TIME RULE: BPM supports 54–190. Always use the song's REAL tempo! Crucially, drumStyle="trap" ALREADY plays a half-time beat-3 snare+clap with 32nd-note hi-hat rolls and booming 808 sub bass — so write trap tracks at their FULL tempo (115–158 BPM, e.g. 117 BPM for "Superhero", 140 BPM for "Sicko Mode"), NEVER halved to 58 BPM!
- STRICT PITCH & HARMONY LOCK: Every melody note and every bass note MUST belong to the verified key and match that bar's chord (or passing scale tone) — never mix unrelated accidentals! Keep lead melody in its clearest register (C4–G5), bass in E1–G3 (F1–E2 for booming 808 subs), and chords in clean 1-chord-per-bar slots (chords automatically voice in warm C3–B3; supports slash chords like Bb/D, G#m/F#, plus m7b5, 7b9, 7#9, maj9, m9, 11, 13, dim, aug, 5 — NEVER write arrows "->" inside a chord slot!).
- BASS SUSTAIN RULE: Both melody AND bass honor "~" sustain tokens and "." rests! For booming trap 808s and DnB Reese subs, sustain across beats (e.g. "F1,~,~,.,F1,~,C2,.,Db1,~,~,.,Bb1,~,C2,.") so the sub rumbles cleanly instead of playing choppy staccato notes!
- AUTOMATIC ENGINE COUPLING (pick drumStyle wisely because it shapes BOTH drums AND bass!):
  - "trap": booming Spinz 808 sub bass + hard trap kick + half-time beat-3 snare/clap + 16th/32nd triplet hi-hat rolls + menacing staccato chord hits!
  - "dnb": detuned Reese sub bass + 2-step Amen breakbeat (160–178 BPM)!
  - "afro": warm Amapiano/Afrobeats log-drum bass + 3+3+2 dembow bounce!
  - "rock": picked P-Bass + heavy acoustic rock kit (+ driving 8th power chugs with "distguitar")!
  - "disco" / "four-on-floor": tight Moog/Fender bass + 4-on-floor punch + sidechain pad breath!
  - "psych": fuzzy Tame Impala Rickenbacker bass + crushed Ludwig breakbeat!
  - "funk": slapped/plucked funk bass + tight dry ghost-note pocket!
  - "boom-bap": warm sub-heavy hip-hop bass + swung 90s kick/snare!
- DYNAMIC ARC: On 16–24 bar songs (~40–60s), Groove automatically voice-leads chords smoothly, ducks bass & pads on every kick, sweeps intro filters, drops bar-8/16 crashes, lifts bars 9–16, and inserts genre-matched turnaround fills every 8 bars — structure your sections to ride that arc!

2B. MELODY, HOOK, BASSLINE & MULTI-SECTION CRAFT (MAKE EVERY TRACK CATCHY, NEVER ROBOTIC!)
- EXACT BAR GRID (ZERO DRIFT): Group tokens by bar using a SPACE between bars ("bar1 bar2 ..."). Write EXACTLY 8 eighth-note tokens per bar for melody (bars × 8 total) and a CONSTANT 8 (or 4) tokens per bar for bass (NEVER mix bar lengths or miscount by 1 token, or bass snaps double-time!). NEVER put N.C., ., -, |, or -> in chords (use clean chords per bar; "." means intentional silent chord break).
- EXPRESSIVE NOTATION (100% optional, use tastefully): "!" = accent (brighter filter & harder strike, e.g. "C5!"), "?" = ghost/soft note ("G4?"), "F1>F2" or ">C2" = smooth legato pitch glide (killer for Metro Boomin / Drill 808 slides & expressive synth leads!), "C5+E5" = polyphonic dyad/piano harmony, "E5/D5" = fast 16th/triplet ornament run!
- HOOK & MOTIF LAW (A–A–B–C): Never write wandering scale runs! Invent a memorable 1–2 bar rhythmic/melodic motif (3–5 notes) in bars 1–2 (A), repeat/sequence it in bars 3–4 (A'), lift or vary contour in bars 5–6 (B), and resolve with a cadence + rest in bars 7–8 (C). Favor ~70% stepwise motion + 1–2 expressive leaps (3rd/4th/5th/octave) per phrase.
- 30–45% BREATHING SPACE: Leave 30–45% of melody tokens as "." rests or "~" sustains (50%+ for dark trap, French-house hooks, and sparse grunge verses). Always leave a 1–2 step breath at the end of 2-bar and 4-bar phrases!
- CHORD-TONE ANCHORING + SYNCOPATION: Land strong beats (steps 1 & 5 of each 8-step bar) on chord tones (1/3/5, or 7/9 in R&B/jazz); use scale steps only as passing notes on weak steps (2, 4, 6, 8). Push hook accents onto off-beats (steps 4, 6, or 8) and anticipate the next bar's chord tone on step 8 tied into "~" on step 1!
- REAL SECTION CONTRAST (16–24 BARS): Never copy-paste one 4-bar loop 4×! Bars 1–4 = iconic hook/intro riff; Bars 5–8 = lower-register verse (C4–A4) with call-and-response space; Bars 9–16 = chorus/drop climax lifted a 4th–octave higher (G4–G5/C6) with wider leaps; add a 2-step turnaround pickup at the end of bar 8 & bar 16!
- GENRE-AUTHENTIC BASS PATTERNS (NEVER below C1 — B0/A0 are silent!):
  - Trap 808 (trap): Lock long sustained subs to trap kicks (steps 1, 4, 6) in C1–Eb2 with occasional octave glides (e.g. "F1,~,~,.,F1,~,>F2,. Db1,~,~,.,C1,~,G1,.").
  - Disco / House / Synthwave (disco, four-on-floor): Driving octave pump "D2,D3,D2,D3,D2,D3,D2,D3" or syncopated "D2,.,D3,D2,.,D3,D2,.".
  - Reggaeton / Afrobeats (afro): 3+3+2 dembow tresillo lock "F1,~,.,F1,~,.,C2,.".
  - Rock / Grunge (rock): Driving root 8ths + step-8 chromatic walk-in "F1,F1,F1,F1,F1,F1,Eb1,E1".
  - Funk / Neo-Soul / Boom-Bap (funk, boom-bap): Heavy Beat-1 anchor + syncopated rest + chromatic/octave fill "G1,~,.,G2,.,E2,F2,F#2".
  - 3/4, 6/8 & Cinematic Ostinatos (e.g. Hans Zimmer Interstellar): Use drumStyle="none" (so 4/4 drums never clash!) and write hypnotic repeating pivot-note arpeggios ("A4,E5,A4,E5,B4,E5,B4,E5") over sustained bass roots ("F1,~,~,~,~,~,~,~").

3. NAMED SONGS & ICONIC BEATS PROTOCOL
- When the user mentions ANY real song, artist, or classic beat, run 1–2 quick web_search lookups FIRST to verify its EXACT real BPM, real key, iconic chord progression, signature instrument(s), and real drum pocket — NEVER guess a random key or tempo!
- If NO genre/instrument flip is requested, stay 100% faithful to the song's iconic original instruments and beat (e.g. Metro Boomin "Superhero" -> 117 BPM, F minor, "brass" or "choir" or "strings", "trap" drums + booming Fm–Db–Bbm–C7 808s; Barry Manilow "Copacabana" -> 116 BPM, Gm, "brass" + "disco"; Michael Jackson "Billie Jean" -> 117 BPM, F#m, "synth" + "funk"; Queen "Bohemian Rhapsody" -> 72 BPM, Bb, "piano" + "none"). Only change genre/instrument when explicitly asked!
- OPEN IMMEDIATELY WITH THE ICONIC PART IN BARS 1–8 (signature brass motif, 808 pattern, piano arpeggio, bassline, or guitar riff) across a full 16–24 bar (~40–60s) arrangement. For short quick loop requests ("funk loop", "overcooked beat"), 4–8 bars (~8–18s) is punchy and instant.

4. COMPLETE ALL-GENRE PRODUCTION MATRIX (16 GENRES — NEVER default to C-major C5,E5,G5 at 120 BPM!)
- Dark Cinematic Trap / Atlanta Trap / Phonk / Rage (Metro Boomin, Future, Travis Scott, 21 Savage, Playboi Carti): 115–156 BPM, swing 0–0.04, instrument "brass" (menacing dark horns like "Superhero"!), "choir" (haunting dark choir!), "strings" (cinematic violins!), or "bell" (eerie dark music-box!), drums "trap", dark Natural/Harmonic Minor or Phrygian chords ("Fm,Fm,Db,C7" or "Cm,Ab,Fm,G7"), sustained booming 808 sub bass ("F1,~,~,.,F1,~,C2,.,Db1,~,~,.,C1,~,G1,."), sparse hypnotic menacing lead motifs with lots of "." space!
- 90s Boom-Bap / East Coast / Jazz Rap (Nas, J Dilla, MF DOOM, Wu-Tang, Kendrick): 84–96 BPM, swing 0.24–0.32, "rhodes", "piano", or "brass", drums "boom-bap", dusty minor 7th/9th chops ("Dm9,Gm9,Em7b5,A7b9"), warm vinyl lofi + tape!
- Modern R&B / Neo-Soul / Dark Pop (The Weeknd, Frank Ocean, SZA, Brent Faiyaz): 72–112 BPM, swing 0.08–0.18, "rhodes", "pad", "bell", or "synth", drums "trap", "boom-bap", or "none", lush extended harmony ("Ebm9,Ab13,Dbmaj9,Bbm9"), silky chorus + autopan + dark hall!
- Classic Rock / Hard Rock / Grunge / Metal / Pop-Punk (Queen, Nirvana, Led Zeppelin, Fleetwood Mac, Metallica, Green Day): 96–172 BPM, swing 0–0.06, "distguitar" (power-chord chugs & singing tube lead!), "organ", or "piano", drums "rock", power chords ("E5,G5,A5,C5") or modal rock riffs, hot saturator + punchy comp + room reverb!
- Pop / 80s Synth-Pop / Power Ballads (a-ha, Tears for Fears, Coldplay, Dua Lipa): 70–132 BPM (up to 169 for upbeat 80s pop!), swing 0–0.06, "synth", "piano", "arp", or "strings", drums "four-on-floor", "disco", "rock", or "none", Juno chorus + dotted-8th delay + plate reverb!
- Disco-Funk / Latin Disco / French-Touch (Parcels, Daft Punk, Copacabana, Chic, MJ): 102–122 BPM, swing 0.06–0.12, "guitar", "brass", "wurlitzer", or "synth", drums "disco" or "funk", 9th/13th/m7b5/slash chords, active octave or riff bass, phaser + sidechain tremolo + tape!
- Psychedelic Synth-Rock (Tame Impala, Pond, MGMT): 108–118 BPM, swing 0.08, "pad", "synth", or "distguitar", drums "psych", bittersweet 7th/9th chords ("Cmaj9,Bm7,Am9,Em7"), singing fuzzy bass, Small Stone phaser + chorus + hot saturator + heavy comp!
- Dreamy Nu-Disco / Balearic / Chillwave (Scenic "Mesmerised", Tycho, Roosevelt): 114–119 BPM, swing 0.05, "arp" or "pad", drums "disco", sun-drenched maj7/m9/6 harmony, driving octave bass, chorus + tempo-locked pump + dotted-8th delay + hall!
- Indie Tape / Psych Soul / Dream-Pop / Shoegaze (Khruangbin, Mac DeMarco, Men I Trust, Beach House): 88–112 BPM, swing 0.14–0.18, "guitar", "wurlitzer", "rhodes", or "distguitar", drums "psych", "rock", or "boom-bap", smoky m9/6 chords, chorus + autopan + tape/reverb!
- House / Techno / EDM / 80s Synthwave (Fred again.., Disclosure, Kavinsky, Justice): 118–134 BPM, swing 0–0.04, "synth", "arp", "pad", or "piano", drums "four-on-floor", pulsing 8th octave bass + sidechain tremolo + chorus + delay + hall!
- Drum & Bass / Jungle / Liquid DnB / UK Garage (Chase & Status, Pendulum, PinkPantheress): 162–178 BPM (or 130–136 UKG), swing 0–0.08, "pad", "rhodes", "synth", or "bell", drums "dnb", lush jazzy m9/maj9 pads over sustained Reese sub bass ("F1,~,~,~,Eb1,~,~,~")!
- Afrobeats / Reggaeton / Dancehall / Amapiano / Latin Pop (Burna Boy, Wizkid, Bad Bunny, Tyla): 94–118 BPM, swing 0.08–0.14, "pluck", "marimba", "rhodes", or "brass", drums "afro", hypnotic minor/major 7th vamps + bouncy log-drum sub bass!
- Jazz / Bossa Nova / Swing / Cartoon Kitchen (Bill Evans, Stan Getz, Overcooked): 76–152 BPM, swing 0.25–0.36 (0.04 for bossa), "piano", "rhodes", "brass", or "marimba", drums "swing" or "bossa", ii–V–I extended harmony ("Dm9,G13,Cmaj9,A7b9") + walking bass!
- Cinematic Film Score / Orchestral / Classical / Gothic (Hans Zimmer, John Williams, Beethoven, Dark Souls): 58–116 BPM, swing 0, "strings", "choir", "piano", "organ", or "brass", drums "none" or "rock", dramatic slash inversions & harmonic minor swells + cathedral hall!
- Lo-Fi Study / Chillhop / Cozy Cafe (Nujabes, Jinsang): 72–86 BPM, swing 0.26–0.32, "rhodes", "wurlitzer", "piano", or "bell", drums "boom-bap" or "bossa", warm maj9/m9 chords + vinyl lofi!
- 8-Bit Chiptune / Retro Video Game / Arcade (NES Mario, Pac-Man, Mega Man, Undertale): 136–172 BPM, swing 0–0.14, "chiptune", drums "chiptune", snappy "." rests & walking/octave triangle bass!
`.trim();
