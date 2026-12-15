# Racksmith

Describe a sound, play a song or fix a recording. Racksmith connects each on-screen control to a Web Audio effect. You can listen to the difference, edit a part and bounce the result to WAV.

[Live demo](https://racksmith.pranavkarra.me) · Built for [Burn The Chat](https://burnthechat.com), Application Track

![Racksmith live studio interface](public/og-card.png)

## Run locally

```sh
pnpm install
pnpm dev
```

Open [localhost:5173](http://localhost:5173). Songbook, the starter racks, audio analysis and common edits run locally without an API key. The player can fetch instrument samples on demand. If a download fails, it keeps the synthesized performance.

For additional generation, set `OPENAI_API_KEY` or `THESYS_API_KEY` in a local `.env.local` file and restart Vite. Keys belong on the server. Remote requests may include your prompt, the score, rack settings and current clip label. A recording stays on your device. The app uses the same request handler in Vite and the Cloudflare Worker.

## Try a song

Open **Songs** and search by title or artist. The small waveform icon marks the opening hook. The note preview above the passage controls shows the melody and bass for your selection. Choose it to hear just that phrase or leave **Full arrangement** selected to hear how it develops. You can also type a title directly into the prompt.

| Try typing | What to listen for |
| --- | --- |
| `play the most recognizable part of Billie Jean` | The opening bass figure, played once |
| `Take On Me played on piano at 87 BPM` | The lead follows the written rhythm at the new tempo |
| `play the chorus` → `play the synth riff` → `play the whole song` | Switch passages in Take On Me while keeping the piano and tempo |
| `loop the chorus` | The current arrangement switches to its written chorus when available |
| `don't loop` | The same passage plays through once |
| `Hotel California` → `switch to acoustic guitar` | Hear the paired strings change to a single steel-string part with the same picking pattern |
| `Billie Jean solo piano` → `bring the drums back` | The drum pattern returns under the piano |
| `keep the hook and vary the drums` | The lead and bass stay in place while the percussion changes |
| `make it less repetitive` | The backing changes while the signature line remains intact |
| `Still D.R.E.` then `use standard tuning` | Switch from the recording's estimated tuning to A4 at 440 Hz |
| `Parcels disco funk` | An original style sketch with a response and a return |
| `add a stereo chorus` | A modulation effect on the current take |

**Faithful** plays the written instrumental arrangement once. **Reinterpret** changes the performance. **Loop** repeats the selected passage. For solo piano, set **Melody, bass & chords** to **Piano** and check **No drums** if the song has percussion. To change parts separately, open the **Mix** tab.

These are short instrumental arrangements. They omit vocals and may condense, rearrange or omit sections. Tempo in 6/8 counts dotted quarters. At slower tempos the duration limit can shorten an arrangement.

For a title outside the catalog, try a reference or enable generation. The offline path reports unavailable titles and missing sections. On the **Reference** tab, use a type 0 or 1 MIDI file up to 4 MiB and review track assignments, tempo and bar range. A short recording can also provide a rough 4/4 melody guide. Choose a clear single instrument, check the downbeat and correct the estimated tempo before applying it. The guide analyzes up to 30 seconds from the selected beat. It cannot separate a mixed recording into stems.

## Themes and artwork

Choose a built-in theme, try a bundled skin, import a classic Winamp archive or browse the Skin Museum. You can paste a Museum link, a direct .wsz URL or a Museum ID. Online searches and downloads need a connection. An imported file can be kept in browser storage. A temporary selection is labeled when storage is unavailable.

The **Processed** light and the Songbook controls follow your theme. The light turns hollow when you switch to **Raw Input**. The skin compiler draws the original title strip once, crops control sprites by state and uses separate colors for legible labels and waveforms. If artwork is missing, the corresponding Racksmith control remains usable. Invalid imports leave the last working skin in place. Local archives stay private. A link can reference a bundled skin or a Museum ID, and the recipient may need a connection to load it.

## Record, compare and share

- **Mic** records up to five minutes. **Load** opens a browser-supported audio file for processing. This path keeps the first five minutes. Use **Reference** to turn a melody into notes.
- Press **Space** for play or pause, **B** for raw input, **I** for the OpenUI inspector and **⌘Z** or **Ctrl+Z** to undo a rack or source change. These shortcuts leave editable controls alone.
- Use the **A/B** button on a module to hear the chain without that effect at matched loudness. Press again or hit **Esc** to return. Use **On/Off** for a persistent bypass.
- Check a fault pin against the live spectrum, then apply its suggested repair. **WAV** exports 16-bit PCM. The processed mix is stereo. Raw export preserves a mono input. Enable **WAV tails** to let delay and reverb decay after the last note.
- **Share** puts the program, score, settings and playback choices in the URL. Anyone with the link can read these. A private recording must be reattached at the other end. A score derived from a recording or MIDI can travel with the link. Shared racks open paused.

## Catalog

<!-- inventory -->

| In this build | Coverage |
| --- | --- |
| Songbook | 50 arrangements and 200 named passages |
| Timing | 4/4, 3/4, 6/8 · 40–190 BPM · up to 60 seconds of whole bars |
| Sounds | 19 instruments and 13 drum options including silence |
| Audio sources | 11 demos, including 4 from the Songbook |
| Built-in themes | 5 · Studio Dark, Burn The Chat, Winamp '98, TE Silver, Vintage Tape |
| Bundled Winamp skins | 7 · Super Mario Land GB, Microchip 2, BVAmp SE, Winamp 2.91 Classic, Fallout Pip-Boy 2000, Deus Ex Amp, Zelda Amp 3 |
| Winamp imports | Classic .wsz archives up to 8 MiB |

<details>
<summary>Browse the songs, their opening hooks and available sections</summary>

| Song | Artist | BPM | Opening | Passages |
| --- | --- | ---: | --- | --- |
| Another One Bites the Dust | Queen | 110 | Three spaced low Es and a syncopated G–A answer | Bass, Guitar, Break, Return |
| As It Was | Harry Styles | 174 | An exposed synth pickup, repeated offbeat B notes and a leap to high E | Intro, Verse, Chorus, Tag |
| Axel F | Harold Faltermeyer | 117 | Leaping F minor lead with a low dip and high octave reply | Synth, Break, Return |
| bad guy | Billie Eilish | 135 | Staggered sub-bass under the whistle-like synth response | Bass, Riff, Answer, Return |
| Bad Romance | Lady Gaga | 119 | Low chant, a leap up a fifth and a chorus that changes on the return | Chant, Verse, Chorus, Post-chorus, Return |
| Beat It | Michael Jackson | 139 | Syncopated ascending guitar line and two different cadences | Riff, Band, Break, Return |
| Billie Jean | Michael Jackson | 117 | Eight-note bass ostinato and clipped string answers | Bass hook, Verse, Answer, Lift, Return |
| Blinding Lights | The Weeknd | 171 | High syncopated synth and driving octave bass | Synth, Vocal answer, Return |
| Bohemian Rhapsody | Queen | 72 | Ballad piano figure, vocal-shaped answer and inverted chords | Piano, Ballad, Lift, Resolve |
| Clocks | Coldplay | 131 | Descending piano groups in a 3+3+2 rhythm | Piano, Band, Bridge, Return |
| Copacabana | Barry Manilow | 116 | Chromatic brass vamp, octave bass and a Latin turnaround | Vamp, Answer, Verse, Chorus, Return |
| Crazy Train | Ozzy Osbourne | 138 | Palm-muted low F-sharp under a moving eighth-note riff | Riff, Band, Verse, Return |
| Cruel Summer | Taylor Swift | 170 | A high syncopated chorus over pulsing low synth and a half-time snare | Chorus, Verse, Pre-Chorus, Return |
| Dancing Queen | ABBA | 101 | Piano response and major chords over an A pedal | Chorus, Lift, Piano, Return |
| Die With a Smile | Lady Gaga & Bruno Mars | 53 | A guitar call and a harmonized answer in a slow six-eight ballad | Chorus, Verse, Pre-Chorus, Duet, Coda |
| Enter Sandman | Metallica | 123 | Low open E and a tritone pull back to A | Intro, Build, Riff, Return |
| Espresso | Sabrina Carpenter | 104 | A late Rhodes entrance over clipped guitar sevenths and a moving bass | Chorus, Verse, Pre-Chorus, Return |
| Faded | Alan Walker | 90 | Repeated piano notes above a broken-chord left hand | Intro, Drop, Answer, Return |
| Flowers | Miley Cyrus | 118 | A skipping A minor bass figure with an octave walk down into the next phrase | Chorus, Verse, Pre-Chorus, Return, Coda |
| Get Lucky | Daft Punk | 116 | Off-beat guitar chops over Bm7–D–F#m7–E | Guitar, Verse, Break, Return |
| goosebumps | Travis Scott | 130 | A high plucked answer over hazy chords and a bending sub | Hook, Verse, Break, Return |
| Hotel California | Eagles | 75 | A ringing 12-string chord, picked answers and a descending bass line | Intro, Answer |
| Hotline Bling | Drake | 135 | Short organ chords, bossa rhythm box and a rocking low bass | Hook, Verse, Bridge, Return |
| HUMBLE. | Kendrick Lamar | 150 | Clipped piano octaves, a semitone pickup and low 808 punches | Hook, Verse, Break, Return |
| Interstellar | Hans Zimmer | 96 | Moving inner voice against an E pedal in three | Pulse, Build, Lift, Return |
| Jump | Van Halen | 130 | Big inverted synth chords over a C pedal | Synth, Band, Lift, Return |
| Levitating | Dua Lipa | 103 | Octave bass anticipations and a descending pentatonic answer | Chorus, Riff, Verse, Pre-Chorus, Outro |
| Lose Yourself | Eminem | 171 | Chopped D pedal guitar riff over a half-time backbeat | Guitar, Verse, Lift, Return |
| Mask Off | Future | 150 | Flute rising above low strings and a half-time trap kit | Flute hook, Verse, Break, Return |
| Mesmerised | Scenic | 117 | An A minor arpeggio rises to high E, then falls back through G to D | Arp, Break, Return |
| Money, Money, Money | ABBA | 120 | Triplets of repeated notes and a minor-key piano turnaround | Chorus, Response, Break, Return |
| Never Gonna Give You Up | Rick Astley | 114 | Sixth-leap chorus figure over a syncopated dance bass | Chorus, Response, Break, Return |
| Not Like Us | Kendrick Lamar | 101 | Short high string replies, handclaps and a bouncing B pedal | Hook, Verse, Break, Return |
| One More Time | Daft Punk | 123 | Chopped horn stabs over alternating G and F-sharp bass | Horns, Chant, Bridge, Return |
| Seven Nation Army | The White Stripes | 124 | Seven-note octave riff with the extra turnaround | Riff, Band, Break, Return |
| Shape of You | Ed Sheeran | 96 | Three-sixteenth spacing in the pitched mallet pattern | Mallet, Verse, Break, Return |
| Smells Like Teen Spirit | Nirvana | 117 | Muted sixteenth-note scratches between power chords | Riff, Full band, Verse, Return |
| Smoke on the Water | Deep Purple | 112 | Parallel fourths, including the flat-five detour | Guitar, Band, Chorus, Return |
| Smooth Criminal | Michael Jackson | 118 | Offbeat A bass pickup and a quick climb to C | Bass, Verse, Pre-Chorus, Chorus, Return |
| Starboy | The Weeknd | 93 | Off-beat synth bass under spacious piano chords | Bass, Verse, Break, Return |
| Stayin' Alive | Bee Gees | 104 | Syncopated F minor guitar doubled by the bass | Riff, Verse, Chorus |
| Still D.R.E. | Dr. Dre | 93 | Repeated inverted piano triads with the top voice falling to G | Piano, Beat, Break, Return |
| Superhero | Metro Boomin & Future | 117 | Sustained horns over an F pedal and a sliding 808 response | Horns, Drop, Break, Return |
| Sweet Child O' Mine | Guns N' Roses | 126 | Wide string skips in the half-step-down opening riff | Intro, Answer, Chorus |
| Sweet Dreams (Are Made of This) | Eurythmics | 125 | Octave synth bass and descending C minor responses | Bass, Lead, Lift, Return |
| Take On Me | a-ha | 169 | Syncopated high synth riff with a rising answer | Synth riff, Repeat, Verse, Chorus, Return |
| The Less I Know the Better | Tame Impala | 117 | Sliding psych bass with a high guitar reply | Bass, Verse, Lift, Return |
| Tieduprightnow | Parcels | 102 | Clipped funk guitar and a climbing bass pickup | Chops, Break, Chorus |
| Toxic | Britney Spears | 143 | A quick low C minor turn answered by two falling violin slides | Strings, Verse, Chorus, Return |
| Viva La Vida | Coldplay | 138 | Anticipated string changes with a steady orchestral pulse | Strings, Band, Lift, Return |

</details>

<!-- /inventory -->

## Development

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm preview
```

See [the verification guide](scripts/README.md) for the catalog replay, pitch checks, listening test and browser workflows. Run `bun scripts/update-readme.ts` after changing a registry.

| Component | Where to look |
| --- | --- |
| Catalog, passage selection, timing and pitch | [songCatalog](src/audio/songCatalog.ts), [scores](src/audio/songs), [grooveGrid](src/audio/grooveGrid.ts), [arrangement](src/audio/arrangement.ts) |
| Prompt routing, validation and failover | [prompt-mode](src/lib/prompt-mode.ts), [rack-request](src/lib/rack-request.ts), [validateProgram](src/lib/validateProgram.ts), [rackApi](src/server/rackApi.ts) |
| OpenUI schema, controls and DSP stages | [rack-schema](src/lib/rack-schema.ts), [openui](src/lib/openui.tsx), [graphCompiler](src/audio/graphCompiler.ts) |
| Instrument voices, sample loading and playback | [grooveSynth](src/audio/grooveSynth.ts), [sampleBank](src/audio/sampleBank.ts), [dspEngine](src/audio/dspEngine.ts) |
| Source selection, capture, undo and sharing | [useTake](src/audio/useTake.ts), [microphone](src/audio/microphone.ts), [App](src/App.tsx), [share-hash](src/lib/share-hash.ts) |
| Visualizers, skins and artwork | [SpectrumDeck](src/components/SpectrumDeck.tsx), [ModuleScope](src/components/ModuleScope.tsx), [skins](src/lib/skins.ts), [Winamp compiler](src/lib/wsz/compiler.ts) |
