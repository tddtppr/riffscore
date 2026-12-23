# Riff Score technical manual

This manual is for developers and AI agents who maintain Riff Score. It explains how the app is built, the data formats, the algorithms with their constants, and the project rules. For what the app does from a user's point of view, see the in-app Help (in the header's `⋯` menu) and [README.md](../README.md). For how to contribute, see [CONTRIBUTING.md](../CONTRIBUTING.md).

The source is the final word. If this document and the code disagree, trust the code and fix the document in the same commit.

---

## 1. Overview

Riff Score is a browser app with four main flows:

1. **Record or open audio.** The app transcribes it into a lead sheet: a melody on one staff, chord symbols above it, and optional guitar or bass tab. You can play it back alongside the original audio, edit notes and chords, trim or insert bars, and export it.
2. **Play along.** Pick a standard chord progression in a key. The app renders a backing track (drums, bass, chords) to WAV and shows the chords as a score.
3. **Blank page.** The same as Play along, but with no progression: you set key, meter, tempo and groove, then pick chords bar by bar.
4. **Share by link.** A score or backing-track recipe is compressed into the URL fragment (`#share=…`). Nothing is uploaded.

### Design rules (do not break these)

- **No dependencies and no build step.** Plain HTML, CSS and native ES modules. `node` is only for the dev server and tests. Don't add npm packages, bundlers or frameworks.
  - **The one exception is `vendor/`**: third-party files copied in unchanged, each with its licence, source, version and SHA-256 in a README. They are served as they are, with no package manager. At present that is only lamejs (MP3 encoding, LGPL-3.0, §12); `test/mp3.test.js` checks the hash.
- **Everything stays on the device.** Audio analysis runs in the browser. Takes live in IndexedDB. The only network calls are:
  - optional feedback;
  - anonymous counters (`/ping`);
  - lazy instrument-sample fetches from the app's own origin;
  - Cloudflare Turnstile, when the feedback form is open.
- **Mobile first.** Every feature must work on a phone at about 375 px wide, by touch.
- **Privacy promises are public** (`privacy.html`). Any change that sends, stores or logs new data must update that page first, or not be made.

### Hosting

| Piece | Where |
|---|---|
| App (static files) | GitHub Pages, from `main` of `tddtppr/riffscore`, custom domain `riffscore.app` (`CNAME` file) |
| Feedback and stats relay | Cloudflare Worker `riffscore-feedback` at `feedback.riffscore.app` (`worker/`) |
| DNS | Cloudflare. The apex must be **DNS-only** (grey cloud), pointing at GitHub Pages; proxying breaks GitHub's certificate. `www` should be a DNS-only CNAME to `tddtppr.github.io`. |

A push to `main` deploys the app within a minute or two. The Worker is deployed separately with `npx wrangler deploy` from `worker/`.

---

## 2. Repository map

```
index.html            The whole UI: views, panels, dialogs, help text, SEO meta, JSON-LD
privacy.html          Privacy policy (public promises; keep in sync with the code)
stats.html            Public usage numbers (reads the Worker's /stats)
manifest.webmanifest  PWA install metadata
sw.js                 Service worker (offline cache)
robots.txt, sitemap.xml, CNAME
css/style.css         All styles (light/dark via prefers-color-scheme)
icons/                logo.svg (adaptive), logo-ink.svg (fixed), icon.svg, PNG icons, og.png (all from tools/brand.mjs)
sounds/               Sparse FluidR3 GM samples: piano/ guitar/ bass/ voice/ (<midi>.mp3)
js/                   App modules (below)
locales/              Translations: one xx.json per language (§6.6)
locales/pages/        Translations of privacy.html and stats.html (§6.6)
worker/               Cloudflare Worker: src/index.js (feedback), src/stats.js, schema.sql, wrangler.toml
test/                 node --test suites
tools/serve.js        Zero-dependency static dev server (PORT env, default 8000)
tools/i18n.js         Lists, merges and checks translations (§6.6)
tools/brand.mjs       Draws the icon and logo SVGs (§15); brand-glyphs.json holds the logo's letter outlines
bench/                Transcription benchmark page (§16.1); not part of the app
vendor/lamejs/        lame.min.js 1.2.1, unchanged (LGPL-3.0; licence texts and README with its SHA-256)
docs/                 This manual, README screenshots, and brand-archive/ (earlier icons and logos)
LICENSE (AGPL-3.0-only), CLA.md, CONTRIBUTING.md, README.md
```

### Module map (`js/`)

| Module | Role | Main exports |
|---|---|---|
| `app.js` | UI controller (~1600 lines). Holds `state`, wires every control, and owns the modes, save logic, library, export and share. | none (entry point) |
| `config.js` | Public deployment settings | `APP_VERSION`, `REPO_URL`, `FEEDBACK_URL`, `TURNSTILE_SITEKEY`, `STATS_URL`, `CONTACT_EMAIL` |
| `audio.js` | Microphone recording, metronome and count-in, decoding, WAV encoding, score playback | `audioContext`, `startRecording`, `decodeToMono`, `encodeWav`, `playScore`, `playNote`, `cue` |
| `analysis.js` | Audio to per-frame features | `extractFeatures` |
| `worker.js` | Runs `extractFeatures` in a Web Worker | none |
| `dsp.js` | Signal helpers | `fft`, `hann`, `resample`, `median`, `percentile`, `movingAverage`, `cosine` |
| `transcribe.js` | Features to score: tempo, beats, meter, bars, melody, chords, key | `transcribe`, `DEFAULT_OPTIONS`, `trackBeats`, `decodeChords`, … |
| `theory.js` | Pitch spelling, chord qualities, names and parsing, keys, instruments | `CHORD_QUALITIES`, `QUALITY_BY_ID`, `chordName`, `parseChord`, `hasBass`, `bassPc`, `makeKey`, `detectKey`, `ALL_KEYS`, `INSTRUMENTS`, `spell`, `pcName`, `mod12` |
| `score.js` | Score to notated measures, and the playing order | `DIV`, `splitDuration`, `layoutMeasures`, `playSegments` |
| `render.js` | SVG lead sheet | `renderScore` |
| `follow.js` | Playback highlighting, playhead, auto-scroll, bar selection overlay | `ScoreFollower` |
| `transport.js` | Play/pause, seek, loop, source switch (recording or built-in sounds) | `Transport` |
| `editor.js` | Melody note editor | `NoteEditor`, `applyEdit`, `diatonicOf`, `midiAt`, `LENGTHS` |
| `chordpicker.js` | Chord dialog | `pickChord` |
| `bars.js` | Bar and chord surgery on scores and jam specs | `deleteBars`, `insertBars`, `keepBars`, `setChordAt`, `moveChord`, `withTempo`, `deleteSpecBars`, `insertSpecBars` |
| `splice.js` | Cutting bars out of the middle of a recording: the audio and the take's settings (§8.3) | `cutTimes`, `spliceChannels`, `cutSettings`, `afterCut`, `CUT_LEAD`, `CUT_FADE` |
| `progressions.js` | Progression catalogue, scales, jam spec to score, meters | `PROGRESSIONS`, `jamScore`, `keyChords`, `specProgression`, `isCompose`, `specBeats`, `specFeel`, `canSpice`, `barLengths`, `METER_FEELS`, `feelForMeter`, `soloScales` |
| `spice.js` | Re-harmonising jazz progressions ("Spice") | `spiceChords`, `SPICE_LABELS` |
| `slice.js` | Choosing a section of an opened audio file: times, waveform peaks, cutting the section | `SLICE_FROM`, `defaultSection`, `clampSection`, `fmtTime`, `parseTime`, `peaks`, `sectionChannels` |
| `i18n.js` | Translations: language choice, `t`/`tn`, translating the page | `LANGS`, `pickLang`, `loadLanguage`, `setLanguage`, `t`, `tn`, `N_`, `num`, `translatePage`, `hash` |
| `pagelang.js` | Translates `privacy.html` and `stats.html` (the pages set) | `translateThisPage` |
| `names.js` | Note names for display (letters, Do Re Mi, German H) | `NOTE_STYLES`, `setNoteStyle`, `noteLabel`, `chordLabel`, `chordsText`, `keyLabel` |
| `backing.js` | Backing-track renderer | `FEELS`, `FEEL_LABELS`, `renderBacking`, `bassLine`, `compPart`, `padPart`, `finish` |
| `sampler.js` | Lazy sample loading and playback, at the reference pitch | `VOICES`, `MELODY_VOICE`, `CHORD_VOICE`, `loadSamples`, `playSample`, `setPlaybackA4`, `hz` |
| `sound.js` | Chord voicings (incl. rootless jazz voicings), reverb, pan | `fullVoicing`, `upperVoicing`, `jazzVoicing`, `reverb`, `pan`, `sendToReverb` |
| `guitar.js` | Chord shapes (any fretted tuning) and diagrams | `guitarShape`, `findShape`, `chordShape`, `setDiagramTuning`, `diagramSvg`, `TUNING` |
| `tunings.js` | Tunings of the stringed instruments | `TUNINGS`, `FRETTED`, `CHORDAL`, `tuningOf`, `pitchRange` |
| `prefs.js` | Settings dialog preferences (localStorage) | `a4`, `tuning`, `theme`, `applyTheme`, `diagramFor`, `resetPrefs` |
| `tab.js` | Melody to tablature | `TAB_TUNINGS`, `positions`, `tabulate`, `scoreTab` |
| `musicxml.js`, `midi.js` | Exporters | `toMusicXML`, `toMidi`, `chordVoicing` |
| `mp3.js` | MP3 export: decode and resample to 44.1 kHz, encode in a worker | `MP3_RATE`, `MP3_QUALITIES`, `mp3Size`, `audioChannels`, `encodeMp3` |
| `mp3worker.js` | Classic worker: `importScripts` lamejs, encodes 16-bit PCM, reports progress | none |
| `share.js` | Share-link encode and decode | `packScore`, `unpackScore`, `shareUrl`, `readShare`, `shareId` |
| `storage.js` | IndexedDB library | `saveTake`, `getTake`, `deleteTake`, `listTakes`, `deleteLibrary` |
| `backup.js` | Library export and import (.zip) | `exportLibrary`, `importLibrary`, `zip`, `unzip` |
| `tuner.js` | Chromatic tuner | `Tuner`, `detectPitch`, `openStrings` |
| `feedback.js`, `diagnostics.js` | Feedback form, error capture | `collectDiagnostics`, `noteError` |
| `stats.js` | Anonymous counters (client side) | `ping`, `fetchStats`, `optedOut`, `setOptOut` |

Dependencies flow one way. `app.js` imports everything. The pure modules (`theory`, `score`, `transcribe`, `progressions`, `bars`, `share`, `tab`, `dsp`) have no DOM access, which is why they can be tested under Node.

---

## 3. Core data models

### 3.1 Units

- **Beats** are the main time unit in a score. Beat 0 is the downbeat of bar 1. `start` and `dur` values are in beats and may be fractional.
- **Bars** are 0-based in code (`repeats`, loop ranges, `bars.js`). The UI shows them 1-based.
- **`DIV = 4`** divisions per beat (16th notes) for notation and MusicXML. A bar is `beatsPerBar × DIV`.
- **Pitch** is a MIDI note number (60 = middle C). A **pitch class** (pc) is 0–11, with C = 0.
- **Time signatures** are always `/4`. `beatsPerBar` is 3 or 4 for transcriptions, and can be 2–7 in a shared score.

### 3.2 Score object

`transcribe()`, `jamScore()` and `unpackScore()` all return a score, and everything downstream consumes it: the renderer, player, follower and exporters.

```js
{
  tempo,            // BPM (number)
  beatsPerBar,      // 3 | 4 (2–7 allowed from links)
  beatTimes,        // seconds in the audio for each beat 0..N (length measures*M + 1); used to follow the recording
  key,              // makeKey(tonic, mode): {tonic, mode, name, fifths, ...}
  measures,         // bars shown
  autoMeasures,     // bars the automatic end would give
  audioMeasures,    // most bars the audio can hold
  startOffset, startExtraBars, startTrimmed, // start-trim bookkeeping (see §5.6)
  repeats,          // [{start, end, times}] bars, 0-based, inclusive
  trimmed,          // bars cut at the end
  chords,           // [{start, dur, root (-1 = N.C.), quality, bass?, edited?}] contiguous, covering the score
  notes,            // [{start, dur, midi}] monophonic melody (sounding pitch)
  clef,             // 'treble' | 'bass'
  transpose,        // written = sounding + transpose (guitar/bass +12)
  instrument,       // key of INSTRUMENTS
  slashes,          // true: draw rhythm slashes instead of a melody
  melodyEdited,     // notes came from settings.notes
  parts?,           // recordings with an added melody (§9.4): [{instrument, label, clef, transpose, notes}], one staff each
  jam?,             // backing tracks only: {progression, feel, lead (s of count-in), patternBars}
  shared?,          // true for shared scores and compositions
}
```

Chord objects:

- `root`: a pc, or −1 for N.C. (no chord).
- `quality`: an id from `CHORD_QUALITIES` (`''` = major).
- `bass`: an optional pc for slash chords. It is only meaningful when it differs from the root; use `hasBass(chord)` and `bassPc(chord)`, never `chord.bass` directly.
- `edited`: marks a hand-picked chord, drawn in a different colour.

### 3.3 Take (IndexedDB record)

Database `riffscore`, version 1, object store `takes`, keyPath `id`.

```js
{
  id,        // crypto.randomUUID()
  title,
  created, updated,   // ms since epoch
  audio,     // Blob: the recording, the rendered backing-track WAV, or a 1-sample WAV placeholder for shared scores/compositions
  melodyAudio, // optional Blob (16-bit WAV, 32 kHz mono): a melody recorded over a backing track (§9.3) or a recording (§9.4)
  settings,  // see 3.4
  summary,   // {tempo, key, meter: "4/4", bars} for the Library list
}
```

Every take has an `audio` blob, because the Library and backup code assume one. Shared scores store a tiny placeholder (`encodeWav(new Float32Array(1), 8000)`).

The kind of a take is decided by its `settings`:

| Settings contain | Kind | Opened by |
|---|---|---|
| `jam` | Backing track or blank page | `openJam` |
| `shared` | Shared score, or a composition (`origin: 'recording'`) | `openSharedScore` |
| neither | Recording | `loadBlob` → `analyze` |

### 3.4 Take settings (recordings)

`DEFAULT_OPTIONS` in `transcribe.js` defines them. A score is always **re-derived** from the stored audio and these settings; the score itself is never stored for recordings. The analysis is deterministic, so the same audio and settings always give the same score.

| Key | Meaning |
|---|---|
| `instrument` | `piano`, `guitar`, `bass`, `ukulele`, `mandolin`, `banjo`, `violin`, `voice` or `other`. Sets the pitch range, clef, transposition and voices. |
| `a4` | Optional: the reference pitch (Hz) the recording was played at, when it wasn't 440. Analysis and playback of the take use it (§6.7). |
| `tempo` | 0 = detect automatically; otherwise BPM. |
| `rigid` | Recorded against the metronome: use a fixed beat grid. |
| `beatsPerBar` | 0 = detect (3 or 4). |
| `barShift` | Manual downbeat shift, in beats. |
| `grid` | Melody quantisation: 2 = 8ths, 4 = 16ths. |
| `chordRes` | Chord changes per `beat`, `half` bar or `bar`. |
| `melody` | false = show slashes only. |
| `key` | `'auto'`, or a key name from `ALL_KEYS`. |
| `chordEdits` | `{ [beat]: "Am7" }`. A hand-picked chord starts at that beat and lasts until the next change. `""` removes the chord change on that beat (the chord before rings on). |
| `notes` | A hand-edited melody that replaces the detected one, or null. |
| `endBar` | 0 = automatic end; otherwise the number of bars to keep. |
| `startOffset` | Bars added (negative) or skipped (positive) relative to the automatic start. |
| `repeats` | Repeat signs `[{start, end, times}]`. |
| `anchor` | true = bar 1 starts on the first note. Takes saved before this existed load with `anchor: false`. |
| `skip` | Seconds of countdown at the start to ignore. |
| `overdub` | Optional: a melody added over the recording (experimental, §9.4). Same shape as on a backing track (§9.3). |
| `beats` | Optional: fixed beat times (s) used instead of tracking the beat. Set on a take cut from another (§8.3), so its bar lines stay exactly where they were. Changing the tempo (or Auto) removes it, and the beat is detected again. The score's `beatGrid` gives every beat, in and outside the score. |

### 3.5 Jam spec (`settings.jam`)

```js
{
  progression,   // id from PROGRESSIONS, or null for a blank page
  tonic,         // pc
  tempo, bars,
  drums, bass, chords,  // booleans: which parts to render
  countIn,       // one bar of count-in clicks before bar 1
  seed,          // RNG seed: the same spec always renders the same audio
  edits,         // { [beat]: "F/A" } hand-picked chords
  beats,         // 3 | 4 | 5 (missing = 4)
  voice,         // what plays the chords: 'auto' (the groove's own) | 'piano' | 'guitar' | 'organ'
  spice,         // 0 plain | 1 spicy | 2 extra spicy; jazz progressions only (canSpice), uses seed
  bassStyle,     // 'varied' (missing = varied) | 'steady': see varyBass
  // blank page only:
  mode,          // 'major' | 'minor'
  feel,          // groove id from FEELS (METER_FEELS lists the ones offered for each meter)
}
```

Other settings keys a jam take may carry:

- `settings.jamDraft` holds edits picked but not yet rendered into audio (§8.2).
- `settings.overdub` describes a melody added over the track (§9.3).
- A jam take also stores `DEFAULT_OPTIONS` with `melody: false`. Those values are ignored.

### 3.6 Shared score and composition (`settings.shared`)

`settings.shared` is a **packed score** (§10.1). `settings.origin = 'recording'` marks a composition made from one of your recordings ("Make an editable copy"). The original recording take stays as it was.

### 3.7 localStorage keys

These are UI preferences only, never user content:

- `riffscore.instrument`, `.metro`, `.bpm`, `.countdown`, `.diagrams`, `.tabs`, `.sound`, `.source`, `.chordchart`
- `riffscore.jam` and `riffscore.compose`: the last dialog choices.
- `riffscore.hear` (Both/Track/Melody), `riffscore.melodyInst` and `riffscore.melodyLoop`: Add melody choices.
- `riffscore.mp3`: the last MP3 quality (kbps).
- `riffscore.stats`: `'off'` means opted out of the counters.
- `riffscore.lang` and `riffscore.notes`: the chosen language and note names (unset means automatic).
- Settings dialog (`prefs.js`; unset means the default): `riffscore.a4` (reference pitch, Hz), `riffscore.tuning.<instrument>` (a tuning id from `TUNINGS`), `riffscore.theme` (`light` | `dark`), `riffscore.diagramFor` (an instrument).

One sessionStorage key: `riffscore.reopen`, the id of the take to open again after a language change reloads the page.

---

## 4. Audio capture and feature extraction

### 4.1 Recording (`audio.js`)

- `getUserMedia` runs with echo cancellation, noise suppression and auto gain all **off**, so the music is not processed.
- The recording is encoded by `MediaRecorder`, and an analyser drives the level meter.
- **Metronome:** clicks are scheduled on the `AudioContext` clock. An optional count-in lasts one bar, and its beats are shown on screen.
  - The recorded settings get `tempo = bpm`, `rigid = true` and `beatsPerBar`.
  - **Style** (`#metro-mode`, `riffscore.metroMode`): click + flash (default), click only, or flash only (`metronome.sound = false`: no clicks, so no headphones needed). `onBeat(n, accent)` fires on every beat, delayed by `outputLatency` when clicks sound so the picture matches what you hear. With flash, `#beat-bar` shows one bar as `1 + 2 + 3 + 4 +` (2–4 beats) with a line sweeping across it (`drawBeatBar`, each frame: the last beat heard plus the time since), lights the current beat or off-beat (beat 1 red), and labels the count-in, then the bar number. `metroRun` in `app.js` changes at each start and stop, so beats still queued from an earlier take are ignored.
  - **Detect** (`#tempo-detect`): records up to 12 s with no metronome (tap Done to stop sooner, at least 3 s), runs the usual feature extraction and `transcribe`, and puts the result's `tempo` and `beatsPerBar` (2–4) into the BPM and meter fields. Like any tempo estimate it can land on half or double the felt tempo; the toast says to change the number then.
  - BPM, meter and style are kept in `localStorage` (`riffscore.bpm`, `riffscore.meter`, `riffscore.metroMode`).
- **Screen stays on** while any microphone is open (recording, melody over a track, tuner, Detect) or the playback bar is playing: `stayAwake(reason, on)` in `audio.js` keeps a set of reasons (`mic`, `play`) and lets the screen sleep when none is left. It asks for a Screen Wake Lock (`navigator.wakeLock`), again on `visibilitychange` because browsers drop it when the page is hidden. On iOS it also plays a 1.5 KB silent looping video (a data URL, never attached to the page): home-screen apps before iOS 18.4 were granted the lock but slept anyway, and iOS doesn't sleep while video plays. Turning it on must happen during a tap.
- **Countdown:** without the metronome, a 0–5 s countdown (`riffscore.countdown`) beeps first. Its length is saved as `settings.skip`, so analysis ignores it.
- **iOS rule:** `audioContext()` must be created or resumed **inside a user tap**. Every entry point that will play sound calls `audioContext()` synchronously in its click handler.

### 4.2 Decoding

`decodeToMono(blob)` decodes with `AudioContext.decodeAudioData` and mixes down to mono. Any format the browser can decode works.

**Opening a file** (`file-in`). The file is decoded once. A file of `SLICE_FROM` (45 s) or less opens whole. A longer one opens the **Choose a section** dialog (`chooseSection` in `app.js`, helpers in `slice.js`): a waveform overview (`peaks`, one column every 2 px) with a start and an end to drag (a press moves the nearer end), typed times (`m:ss.s` or seconds, `parseTime`), ±1 s buttons, arrow keys on the waveform (Shift moves the start), Whole file, and a preview that plays the section with a playhead. The first pick is the first 2 minutes (`defaultSection`); `clampSection` keeps a section inside the file and at least 2 s long. The section (at most two channels, the file's sample rate, 10 ms fades) is saved as a WAV made with `encodeWav` and titled "name (0:30–2:30)"; choosing the whole file keeps the original file. Only the section is stored. The dialog warns that finished songs with a band, drums or vocals give rough chords and unreliable notes. Ogg files that the browser can't decode (older Safari) get a message suggesting WAV, MP3 or M4A.

### 4.3 Features (`analysis.js`, run in `worker.js`)

The input is resampled to **SR = 22 050 Hz** and peak-normalised. Analysis uses frames every **HOP = 512** samples (about 23.2 ms), centred on the frame time.

For each frame:

| Feature | How it is computed |
|---|---|
| `rms` | RMS over `N_PITCH = 2048` samples |
| `onset` | Log-magnitude spectral flux: `N_ONSET = 1024`, Hann window, sum of positive differences of `log1p(100·|X|)` |
| `chroma[f*12+pc]` | `N_CHROMA = 4096` FFT, Hann window. Takes spectral peaks above 1% of the frame maximum, with parabolic interpolation, between 50 and 2000 Hz. Each peak adds `sqrt(mag)` to the nearest pitch class. Silent frames (rms < 1e-4) are skipped. |
| `bass[f*12+pc]` | The same, for peaks below 260 Hz |
| `pitch`, `clarity` | McLeod Pitch Method (NSDF via FFT) over a lag range set by the instrument's `minF`/`maxF` |

`extractFeatures` returns `{hop, nFrames, duration, rms, onset, pitch, clarity, chroma, bass}` as typed arrays, which are transferred back from the worker. If the worker can't start, extraction runs on the main thread.

---

## 5. Transcription (`transcribe.js`)

`transcribe(F, settings)` is pure. It runs these steps in order.

### 5.1 Tempo

1. `onsetEnvelope`: a high-passed onset flux, scaled to unit standard deviation.
2. `estimateTempo`: autocorrelation of the envelope over **45–220 BPM**.
   - Each lag is weighted by a **log-normal prior centred on 120 BPM**.
   - Parabolic interpolation refines the peak.
3. `settings.tempo`, when set, overrides the estimate.

### 5.2 Beats (`trackBeats`)

- **Rigid** (metronome): the period is fixed. The best phase is searched in 0.25-frame steps to maximise onset strength on the grid.
- **Free:** dynamic programming after Ellis (2007).
  - `score[t] = onset[t] + max over d in [P/2, 2P] of (score[t−d] − 100·log(d/P)²)`.
  - Backtrack from the best frame in the last period.
- In both cases, beats are extended before 0 and past the end of the audio with the median period.
  - This lets bars start before the first detected beat, and lets trimming extend past it.

### 5.3 Per-beat features and meter

- For each beat the code computes: summed chroma, bass chroma, onset strength, energy, and rise in loudness and bass.
- Accent: `accent = 0.5·z(onset) + z(chroma novelty) + z(bass rise) + z(loudness rise)`, where `z` is a z-score.
- **`detectMeter`** compares how well 3- and 4-beat bars line up with the accents.
  - 3/4 must win by a **margin of 0.25** and needs **at least 9 active beats**.
  - The first active beat gets a **+0.3 prior** as a downbeat.
  - `settings.beatsPerBar` overrides the result.

### 5.4 Anchor (where bar 1 starts)

- With `anchor: true` (the default), bar 1 starts on the beat nearest the **first musical onset or sustained sound** after `skip` seconds.
- With `anchor: false`, the downbeat phase is guessed from the accents.
- `barShift` moves the downbeat by whole beats either way.

### 5.5 Bars, end and trimming

- **Automatic end:** the last musical onset, rounded up to a full bar. A sustain safety net keeps a held final chord.
  - This gives `autoMeasures`.
  - `audioMeasures` is the most bars the audio can hold.
- `endBar` > 0 replaces the automatic end; it is clamped to `[1, audioMeasures]`.

### 5.6 Start offset

- `startOffset` is clamped to `[minOrigin, maxOrigin]`. Negative values add bars before the first note; positive values skip bars.
- The score reports:
  - `startExtraBars`: how many bars could be added;
  - `startTrimmed`: how many bars are skipped.
- The Start ◀ ▶ buttons in the Adjust panel use these values.
- Trimming in Bars mode on a recording works by changing `startOffset` and `endBar` (§8.3).

**Set bar 1 and Bar lines ◀ ▶** (`app.js` `rebar(t, ref, old)`) make a moment `t` of the recording the first beat of bar 1:
1. `barShift += beat(t) mod M`, so a bar line falls on `t`;
2. with `startOffset = 0`, the beat `t` lands on gives `startOffset = round(beat / M)`, so that bar becomes bar 1 (within the clamp above);
3. a set `endBar` is recomputed so the last bar ends at the same time;
4. `carryEdits` moves chord edits, edited notes and repeats to the same **times** (via `beatToTime`/`timeToBeat` in `score.js`), so they stay on the same music.
- **Set bar 1** (Adjust, and the trim banner): `setBarOneMode(true)` shows the whole recording (`startOffset − startExtraBars`, `endBar` 9999, edits carried) without saving; a tap (`follower.beatNear`) calls `rebar` for that beat. Cancel restores the score. Any re-transcription ends the mode.
- **Bar lines ◀ ▶** are `rebar` at beat −1 / +1 of the current score, so ▶ then ◀ returns exactly where it was. Detected chords can still differ in between, since chord segments follow the bar lines.

### 5.7 Melody

1. **`extractNotes`**:
   - keeps frames with `clarity ≥ 0.8`;
   - smooths pitch with a 5-frame median;
   - starts a new note when the pitch moves by more than 0.75 semitone or at an onset peak;
   - drops notes shorter than 70 ms.
2. **`quantizeNotes`**: maps note times to beat positions through the beat times, snaps them to the grid `g` (2 or 4 per beat), and makes the line monophonic. When notes overlap, the later one wins and the earlier one is shortened.
3. If `settings.notes` is an array, it **replaces** the detected melody (`melodyEdited: true`).
4. With `melody: false`, the score shows slashes (`slashes: true`).

### 5.8 Chords

1. **Segment length** `L`:
   - `beat` gives 1;
   - `bar` gives M;
   - `half` gives M/2, or M when M is odd.
   - Each segment sums the chroma and bass of its beats. A silent segment is marked.
2. **Templates:**
   - one per root (12) × each quality in `CHORD_QUALITIES` with `detect !== false`;
   - each template is a binary 12-vector of the chord tones;
   - plus an N.C. state.
3. **Emission:**
   - `cosine(chroma − min, template) + quality.bias + 0.15·(bass[root] / max bass)`;
   - N.C. scores a constant **0.35**;
   - a silent segment can only be N.C.
4. **`decodeChords`:** Viterbi decoding with a **change penalty of 0.08**.
5. Equal neighbours are merged, and leading and trailing N.C. are stripped (the first chord extends back to beat 0).
6. **`chordEdits`** are applied last, by `applyChordEdits(detected, edits, total)` in beat order:
   - An edit at beat *b* **splits** whatever chord covers *b*, and the new chord runs until the next chord start. A slash chord's `bass` is kept.
   - Where no chord covers *b* (before the first detected chord, after the last, in a gap; leading and trailing N.C. are dropped from detection), the new chord fills up to the next chord or the end of the score.
   - `""` removes the chord change starting at *b*: the chord before it is extended over it. A **move** is `""` at the old beat plus the chord at the new one.
   - Finally, neighbours that came out as the same chord (root, quality, bass) are merged, keeping the first one's marks.

Extended and slash chords (9ths, 13ths, m7♭5, `/bass`) are never detected; they come only from edits (`detect: false`).

### 5.9 Key and clef

- **Key:** Krumhansl–Kessler profiles (`detectKey`). It takes the Pearson correlation between all 24 rotated profiles and a pitch-class histogram built from the chroma, plus weights from the melody notes and chord roots and tones.
  - `settings.key` overrides it.
  - The key sets `fifths`, which decides sharp or flat spelling everywhere.
- **Clef:** the instrument's clef. For `auto`, the median melody pitch decides: bass clef below MIDI 55.

### 5.10 Instruments (`theory.js` `INSTRUMENTS`)

| id | Pitch range (Hz) | Clef | Transpose | GM program |
|---|---|---|---|---|
| piano | 50–2000 | auto | 0 | 0 |
| guitar | 75–1400 | treble | +12 | 25 |
| bass | 38–450 | bass | +12 | 33 |
| ukulele | 135–1400 | treble | 0 | 24 (nylon guitar) |
| mandolin | 180–2700 | treble | 0 | 25 (steel guitar) |
| banjo | 120–1400 | treble | +12 | 105 |
| violin | 180–3200 | treble | 0 | 40 |
| voice | 70–1500 | auto | 0 | 52 |
| other | 50–2000 | auto | 0 | 0 |

Guitar, bass and banjo are written an octave above where they sound, as is standard. General MIDI has no ukulele or mandolin, so exports name the nearest guitar. A low tuning widens the bottom of the range to its lowest string (`pitchRange`: Drop D, a five-string bass); standard tunings leave it as in the table, so detection doesn't change. Notes are stored at **sounding** pitch; the transposition is applied only when drawing and exporting.

---

## 6. Notation and display

### 6.1 Layout (`score.js`)

`layoutMeasures(score)` turns notes into notated events for each bar:

- Notes are split at bar lines, with ties.
- Gaps become rests.
- An empty bar gets a whole-bar rest (`measureRest`).
- `splitDuration` breaks a duration into notatable pieces:
  - a piece never hides the beat;
  - no half note starts on a weak beat;
  - durations are taken from `DUR_TYPES`, including dotted values.
- Each note event keeps `i`, its index into `score.notes`, so the editor can map clicks back.

`playSegments(score)` unrolls repeats into `[{from, to, at}]` (beats). Each pass of a repeat is its own segment.

### 6.2 SVG rendering (`render.js`)

`renderScore(score, {width, measuresPerLine, diagrams, diagramScale, selected, tab, ringing})` returns an SVG string.

**Layout constants**
- Staff space `SP = 8` px; tab line spacing `TS = 9` px.
- Bars per line: at most `measuresPerLine`, or `clamp(floor(width/160), 1, 6)`. `lineSizes(n, max)` spreads the bars evenly (8 bars at 5 a line are 4 + 4), in four-bar phrases where they divide and fit.
- Each bar also has a minimum width: every chord name (and diagram, when shown) must fit before the next chord in the bar, so a bar with three quick changes is wider. If a line's bars can't fit, the score uses fewer bars per line; within a line, bars short of their minimum take width from the others. When several lines are drawn, each fills the width.

**What it draws**
- Clef, key signature (`SHARP_POS`/`FLAT_POS`) and time signature on the first line.
- Chord symbols, and optional guitar diagrams (`guitar.js`) above the staff.
- Notes, with stems, flags (no beams), accidentals and ties, or rhythm slashes.
- Repeat signs.
- An optional **tab staff** (6 or 4 lines) labelled "TAB", with fret numbers from `scoreTab`.
- One more staff per entry of `score.parts`, under the tab: its own clef (and `8` for transposing instruments), key and time signature, notes, rests, ties, bar lines and repeat signs, and its `label` in italics on the first line. One line at the left joins the staves of a system. Bars are as wide as the busiest staff needs.

**DOM hooks other modules rely on** (keep these if you change the renderer)
- `.n` (notes) and `.ch` (chords) carry `data-s` and `data-e`, their beat range, for highlighting.
- Tab fret numbers carry `.n.tab-n` and `data-i`.
- Notes on added-part staves carry `.n.pn` and `data-s`/`data-e` but **no `data-i`**: they light up in playback, and the note editor ignores them.
- An `.mbox`'s `data-bottom` is the bottom of the lowest staff (tab or added part), so the playhead and the bar selection span the whole system.
- `.mbox` rects, one per bar, carry `data-m`, `-x`, `-w`, `-top`, `-bottom` and `-line`, for the playhead, bar taps and selection.
- In slash bars, `rect.beat-hit` (one per beat) gives a tap target for editing chords on that beat.
- Chords get the classes `edited` (hand-picked) and `pending` (in an unapplied draft).
- With `ringing: true`, a bar whose first chord carries over from an earlier bar gets a grey `text.chord.ringing`, with `data-start` set to that bar's first beat. This lets a user tap a bar that looks empty and give it its own chord.

### 6.3 Following (`follow.js`)

`ScoreFollower.refresh(M)` reads the hooks above after each render. During playback, `update(beat)`:
- toggles highlighting;
- moves `.playhead` within the bar's box;
- scrolls the current line into view, using `box.bottom` so that the tab staff is included.

`setSelection(range)` draws the `.bar-sel` outline used by Bars mode. `setLoop(range)` marks the loop: a faint `.loop-sel` tint behind each bar (the notes turn red while playing, so a strong fill would hide them) and a slim `.loop-band` under each line's looped bars, placed below the lowest note there (`getBBox`) so it never runs through one.

### 6.4 Tab (`tab.js`)

- **Tunings:** `tunings.js` `TUNINGS`, one list per stringed instrument, chosen in Settings (the first is standard). Strings are in the order they sit on the instrument, so a ukulele's high G comes first (`[67,60,64,69]`); `short` marks a banjo's fifth string, which is only ever played open. The tab staff draws the last string on top.
- `positions(midi, strings, maxFret, short)` lists the playable (string, fret) pairs up to `MAX_FRET = 19`. A note out of range is folded by octaves until it fits.
- `tabulate` runs Viterbi over the positions:
  - a place cost prefers low frets;
  - a move cost penalises fret jumps and string changes.
- Tab is drawn on recordings and shared scores when "Tabs" is on and there is a melody. It is never drawn for jams. It uses the riff's instrument in its chosen tuning when the instrument has frets (`FRETTED`), otherwise the guitar's.

### 6.5 Chord diagrams (`guitar.js`)

Diagrams are drawn for the riff's instrument when it strums chords (`CHORDAL`: guitar, ukulele, mandolin, banjo), otherwise for guitar; Settings can pick one instrument for every riff. `drawScore` calls `setDiagramTuning` with that instrument's chosen tuning, and `chordShape` (used by the score, the playback bar and the chord picker) draws for it. `diagramSvg` spaces any number of strings over the same width.

**Any tuning** (`findShape`): every tuning except standard guitar gets its shapes from a search, cached per tuning and chord. For each 4-fret window up the neck it tries every string muted, open or fretted on a chord tone, and keeps the cheapest shape that sounds the chord's essential notes (all but the fifth; on four strings also without the root, then the ninth, if they don't fit) with at most four fingers (a barre counts as one). The cost prefers low positions, small stretches and open strings near the nut, punishes muted strings (inside a shape, or any on a four-string instrument) and wants the root lowest (strongly on six strings, weakly on a re-entrant ukulele). It finds the shapes players know (ukulele C 0003, F 2010, G 0232; mandolin G 0023; banjo C x2012); `test/tunings.test.js` checks a few and that every shape sounds only chord tones.

**Standard guitar:**

- Open shapes are used where they exist.
- Otherwise, movable barre shapes (E and A forms) are used.
- For extended chords, `EXTENDED` movable shapes use relative offsets, which may be negative. A candidate is skipped if any computed fret would be below 0, because −1 already means a muted string.
- The jazz types (6, 6/9, m6, m11, maj7♯11, °7, 7♭9, 7♯9, 7♯11, 7♭5, 7♯5, 13♭9, 7alt) have `EXTENDED` shapes too, mostly with the root on the A string. A test checks every shape sounds only chord tones with the root lowest.

**Jazz chord types** (`CHORD_QUALITIES` with `jazz: true`): never detected, picked by hand (their own "Jazz" row in the picker) or made by Spice. `name` is how they're written (`7♭9`, `°7`; `qualityName(id)`), and `parseChord` accepts both `b`/`#` and `♭`/`♯`. `degrees` become MusicXML `<degree>` elements (e.g. 7♭9 = dominant + 9 altered −1). A chord with `flat: true` is spelled with flats whatever the key (a D♭7 tritone substitute, not C♯7).

### 6.6 Languages (`i18n.js`, `names.js`)

The app is written in English, and English is the key, as in gettext.

- **Language choice.** `pickLang(navigator.languages, saved)` takes the saved choice (`riffscore.lang`), else the first browser language in `LANGS`. Chinese means Simplified (`zh-Hans`); Traditional tags (Hant, TW, HK, MO) are skipped for now. Menu → **Language** saves a choice (its Apply button already speaks the language picked, via `tIn`; Cancel stays in the current one); changing it saves the open take, reloads the page and opens the take again.
- **Language files.** `locales/xx.json` maps `hash(English)` (32-bit FNV-1a, base 36) to the translation, or to `{one, few, many, other}` for a count. Only the chosen file is fetched, before the app starts. When the English of a string changes, its hash changes, so the old translation stops applying and the string shows in English until it is translated again.
- **In code.** `t('Bar {bar}', {bar})` translates and fills placeholders. `tn(n, '{n} bar', '{n} bars')` picks the plural form with `Intl.PluralRules`; the key is the English plural. Strings kept in tables (labels, progression names) are marked `N_('…')`, which does nothing, so the extractor finds them, and are translated where they're shown with `t(label)`. Write whole sentences: never build a sentence from translated pieces, because word order differs between languages (see `barsMsg` in `app.js`).
- **In the page.** `translatePage(document.body)` translates text nodes and the `aria-label`, `title`, `placeholder` and `alt` attributes. An element whose text has only inline children (`b strong i em a small br code kbd sup sub`), or that has `data-i18n`, is translated as one unit: its key is its markup with the tags' attributes left out, and the translation's tags reuse the original elements in order, so ids and listeners stay. `translate="no"` skips an element (format names, the language list). An inline script in `<head>` hides the page until this is done (at most 1.5 s), so English doesn't flash first.
- **Note names** are a separate choice (`riffscore.notes`): letters, Do Re Mi (Ré in French) or German (H for B, B for B♭). The default follows the language: Do Re Mi for French, Italian and Spanish, German names for German and Polish. They change only what is shown (`chordLabel`, `noteLabel`, `keyLabel`); the score data, chord edits, share links and exports always use letters.
- **Tools.** `node tools/i18n.js list [lang]` prints the numbered English strings (with the translation, if any). Translations are written as lines `N text` (`N.one`, `N.few`… for counts) and merged with `node tools/i18n.js merge lang file`, which keeps only current strings. `check` reports missing strings, plural forms, placeholders and tags for every language; `test/i18n.test.js` fails if any language is incomplete.
- **Adding a language:** add it to `LANGS`, write `locales/xx.json` with the tools, add the file to `SHELL` in `sw.js`, and set its note-name default in `names.js` if it isn't letters. Right-to-left languages also need layout work (`dir="rtl"`).

The translations were made with the help of AI; the Language dialog says so and asks for corrections through feedback.

- **The privacy notice and statistics page** are a separate string set, so the app never downloads them: `locales/pages/xx.json`, handled with the same tools plus `--pages` (`node tools/i18n.js --pages list|merge|check`). It holds the text of `privacy.html` and `stats.html` and the `t()` calls in their inline scripts. `js/pagelang.js` picks the language the same way as the app (saved choice, then browser), also honours `?lang=xx`, and translates the page. A translated page shows a note (`#tr-note`) that the translation was made with AI and that the English version, linked as `?lang=en`, applies if they differ. Legal translations must not add anything the English doesn't say: when the notice changes, change the English first and re-translate the changed items.

---

### 6.7 Settings (`prefs.js`) and the dark theme

The Settings dialog (⋯ menu) applies each choice as it's made: instrument and its tuning, reference pitch (A4, 415–466 Hz), theme, which instrument chord diagrams are for, playback sound, a link to the Language dialog, and Reset settings (which keeps the language, statistics choice and riffs). The record card's instrument picker and the playback bar's sound picker are the same settings.

- **Tuning** drives the tuner's open strings (and a picker in the tuner panel), tabs, chord diagrams and the bottom of the listening range.
- **Reference pitch:** a new recording stores it in `settings.a4` when it isn't 440, so its analysis (`extractFeatures` `range.a4`: pitch and chroma) and playback stay right if the setting changes later. The tuner measures from the current setting.
- **Theme:** `system` (default), `light` or `dark`. The first script in each page sets `<html data-theme="dark">` before anything is drawn (for `dark`, or `system` on a dark device), and `applyTheme` keeps it in step. CSS has one set of dark rules under `:root[data-theme="dark"]`, mostly new values for the colour variables. The score sheet keeps its light colours and is shown with `filter: invert() hue-rotate(180deg)`, so the notation needs no second palette; printing is always light.

## 7. Playback

### 7.1 Transport (`transport.js`)

There is one bar for everything: play/pause, seek (in beats), a loop of bars (inclusive), the source and Space to play.

- **Source `audio`** plays the take's audio through **Web Audio**, gaplessly. The time ↔ beat mapping uses `score.beatTimes`.
  - `setAudio(blob)` decodes the recording or backing track into an `AudioBuffer` in the background. `play()` waits for it if needed.
  - Playback is a chain of **segments**: stretches `[from, to)` of the audio, each running up to the next stop point (loop end, repeat sign or end of the piece). Each segment is an `AudioBufferSourceNode` started with `start(when, offset, duration)`. The next one is scheduled for `when + duration`, the exact sample where the last one ends (`scheduleAhead`, about 1 s ahead). Loops and repeats therefore have **no gap**. Each segment fades in and out over 4 ms, so the joins don't click.
  - `currentBeat()` comes from the segment sounding now, at `currentTime − outputLatency`.
  - Seeking, or changing the loop while playing, reschedules from the current beat (`restartAt`). That re-start is not gapless, unlike loops and repeats.
  - **Companion:** `setCompanion(blob, start)` decodes a melody recorded over the track and starts it inside every segment at `offset = from − start`, so the two are sample-locked.
  - `setLevels({main, companion})` sets their gains; this is how Hear mutes one of them, and unlike media elements it also works on iOS.
  - **iOS audio session:** where supported, `navigator.audioSession.type` is `'playback'`, so iOS plays even with the ringer switch on silent.
    - iOS **refuses the microphone** in that mode ("audio session category is not compatible with audio capture"). So every microphone use goes through `openMic()` / `closeMic(stream)` in `audio.js`, which switch to `'auto'` while any microphone is open and back to `'playback'` after.
    - Never call `getUserMedia` directly.
- **Source `synth`** plays the score through `playScore` (built-in sounds). Shared scores and compositions always use this.
- **Repeats:** `nextStop` and `passes` handle jumping back at a repeat's end.
- `setScore(score)` halts playback and keeps the loop inside the new length. `swapScore(score)` replaces the score **without stopping**; it is used when chord drafts update the display.
- `riffscore.source` remembers the user's choice.

### 7.2 Score playback (`audio.js` `playScore`)

- The `sound` option is `'samples'` (sampler) or `'synth'` (oscillators, a fallback when samples fail to load). Parts: melody, chords, bass.
- Ukulele, mandolin and banjo chords are strummed as their own standard-tuning shapes (`sound.js` `fullVoicing`). Ukulele plays on nylon-guitar samples, mandolin on steel-guitar ones.
- **Reference pitch:** samples and synth play relative to `setPlaybackA4(hz)` (a recording's own `settings.a4`, or the Settings choice for backing tracks and shared scores, which have no recording to match).
- **Voices:** `MELODY_VOICE` and `CHORD_VOICE` map the instrument to a sampled voice (piano, guitar, bass, choir).
- **Samples:** one every 3 semitones; the code pitch-shifts by at most one semitone. Samples are fetched lazily from `sounds/<voice>/<midi>.mp3` and cached forever by the service worker.
- **Voicings** (`sound.js`):
  - `fullVoicing` gives a root-position spread.
  - With extended chords, the right hand drops the root and 5th.
  - Slash chords put the bass note `bassPc` in the left hand.
  - Guitar voice uses the diagram shape, plus the slash bass under it.
- **N.C.** (root < 0) plays nothing.
- **Added parts** (`score.parts`) play along with the melody (the Melody switch covers them), each with `MELODY_VOICE` of its own instrument.

---

## 8. Editing

`app.js` has several exclusive modes. Entering one leaves the others: `setEditing` (notes), `setChordEditing`, `setBarsMode`, `setJamMode` and `setSharedMode`.

### 8.1 Melody editor (`editor.js` `NoteEditor`)

- **Interactions:** select, drag (pitch and time), add from the palette (lengths `LENGTHS`), change length or accidental, delete, and undo/redo.
- Staff position ↔ pitch uses `diatonicOf` and `midiAt`, which respect the key signature and the instrument's transposition.
- **`applyEdit`** keeps the line monophonic. A note ringing into the edited note is trimmed; notes starting inside it are removed.
- **Storage:**
  - for recordings, the edited melody is saved as `settings.notes`, and "Revert" clears it;
  - for shared scores and compositions, it is written into `settings.shared`.

### 8.2 Chord editing

The chord button (`chord-edit-btn`) works for every take kind. While it is on, chords and empty beats are tap targets, and the score is redrawn with `ringing` names.

`pickChord({chord, fifths, edited, bar, where, keyChords, resetLabel, removable})` opens the dialog. It contains:
- **key-chord chips**, the diatonic chords of the key; a double tap applies one;
- root and quality;
- a **Bass** row: Root, or any of the 12 notes, for a slash chord.

It returns `{root, quality, bass?}`, `'reset'` (back to the detected or progression chord), `'remove'` (**Remove change**, offered with `removable`: on recordings, when a chord starts on that beat) or `null` (cancel).

What happens next depends on the take kind:

| Kind | Handler | Effect |
|---|---|---|
| Recording | `editRecordingChord` | Writes `settings.chordEdits[beat] = name` (or `''` for Remove change) and re-transcribes. Splits the detected chord at that beat, or fills a stretch where none was detected. **Drag** a chord name to another beat: `moveRecordingChord(from, to)` writes `''` at `from` and the chord at `to`. |
| Jam or blank page | `editJamChord` | Adds the edit to the **draft** (`settings.jamDraft`), with no audio re-render. |
| Shared score or composition | `editCompositionChord` | `bars.setChordAt(score, beat, chord)` on the packed score, then saves. |

**Draft system (jams):** rendering a backing track takes a moment, so picks are collected first.
- `draftScore()` shows the draft chords marked `pending`.
- A bar (`jam-pending`) offers **Update**, which merges the draft into `spec.edits` and calls `makeJam` to re-render, or **Discard**.
- The draft is saved with the take, so it survives a reload.

The **chord grid** (`renderChordGrid`) is a collapsible chart of the jam's bars. Each cell opens the picker. Its open/closed state is stored in `riffscore.chordchart`.

**Dragging chords** works on every kind of take. While Edit chords is on, a chord name can be dragged (pointer events on `#score`; body class `rec-chords` gives the grab cursor and `touch-action: none`) to any beat: `follower.beatNear` snaps it to one of the bar's beats, and the tip says where it will land. `moveChordTo(from, to)` then calls, by kind:
- recording: `moveRecordingChord`, above;
- backing track or blank page: `moveJamChord` puts the chord at `to` in the **draft** and, if a chord would still start at `from` (the progression's own), sets the chord before `from` there so it rings on. Update backing track renders it;
- composition or shared score: `bars.moveChord(score, from, to)`: the chord before rings on in its place (at the very start, no chord until `to`), then `setChordAt`.

The click that ends a drag is ignored (`chordDragged`). In `jamScore`, a chord that matches the one before is no change, so it runs on as one (marked `edited` if either was picked).

### 8.3 Bars mode (`bars-btn`)

Tap a bar to select it, then choose an action from the bar-actions strip: **Delete**, **Keep only**, **Insert before** or **Insert after**. A tap outside the selection stretches it to that bar (`tapBar`), so a range can span many lines with scrolling in between; a tap inside a range restarts it from that bar, and a tap on a lone selected bar clears it. Taps use `beatNear`, so anywhere in a bar's column counts (chord symbols, staff or tab).

| Take kind | Delete or keep | Insert |
|---|---|---|
| Recording | `trimRecording`. A range touching the start or end becomes a trim (`startOffset` and `endBar`), and the audio stays in sync. A range in the middle opens `#cut-dlg` (`askCut`): **Cut them from the recording** (`cutRecording`, below) or **Edit as a composition**. | Makes a composition first |
| Blank page | `deleteSpecBars`/`insertSpecBars` on the spec (edits are moved by beat; a chord cut at the start of the range carries over), then re-render | Same |
| Standard progression | No Bars button: the bar count is set in the Jam dialog | |
| Shared score or composition | `deleteBars`, `keepBars` or `insertBars` on the score (notes, chords and repeats shift; `tidy()` merges equal neighbouring chords) | Same |

**Cutting bars out of a recording** (`cutRecording`, `splice.js`). The result is a **new take**, titled "… (cut)"; the original stays as it is.
- `cutTimes`: the stretch from bar `a`'s first beat to the first beat after bar `z`, both moved `CUT_LEAD` (30 ms) earlier, so a strum that lands a little early on the next bar stays whole.
- `spliceChannels` cuts it out of the decoded audio (`audioChannels`, 44.1 kHz) with a `CUT_FADE` (12 ms) equal-power crossfade, and the result is a WAV.
- `cutSettings` gives the new take's settings:
  - `beats`: the score's `beatGrid` with the cut beats left out and later ones moved up, so the transcription doesn't track the beat again. Bar lines, bar 1 (`barShift`, `startOffset`) and the meter come out exactly as before.
  - `key` is pinned to the key shown (the shorter audio could be detected in another key), and `beatsPerBar` to the meter.
  - Chord picks, hand-edited notes and repeats after the cut move up; those inside it go, as do repeats that overlap it. A chord picked inside the cut that still rings at its end carries on from the join, unless a pick starts there. `endBar` shrinks by the bars cut.
  - An added melody (§9.4): the same moments are cut out of its audio (it starts at `effStart` in the recording), and its `start` moves if the cut was before it. Its notes follow.
- The new take is analysed as usual (`loadBlob`), so it can be cut again, trimmed, given a melody, or turned into a backing track.

**Backing track from a score** (`#to-backing-btn`, `backingFromScore`; recordings, compositions and shared scores). It turns the score's chords, tempo (40–240), meter (3/4, 4/4 or 5/4 only) and bars (up to 128) into a **blank-page** spec, with each chord as an edit on its start beat. The blank-page dialog opens pre-filled ("Backing track from your chords") to choose the feel and instruments. A new key transposes the chords; a new meter keeps each chord in its bar (`remapEdits`). `makeJam(spec, {title})` renders it as a new take, "… (backing track)", which takes Add melody like any backing track. Repeat signs aren't carried over (a toast says so).

### 8.4 Compositions

**Adjust → "Make an editable copy"** (`makeComposition`) packs the current recording's score into `settings.shared` with `origin: 'recording'`, under a new take id.

The result has no audio. You can edit notes and chords, change the tempo (`withTempo`), and use Bars mode freely. It plays with built-in sounds.

---

## 9. Backing tracks

### 9.1 Progressions (`progressions.js`)

- `PROGRESSIONS` entries look like `{id, style, name, mode, feel, tempo, bars: 'I | V | vi | IV', scales}`.
  - Roman numerals are relative to the tonic (`parseRoman` handles ♭, case for minor, and quality suffixes).
  - A flattened degree (`bII7`, `bIII`, `bVII`) carries `flat: true`, so it is spelled with a flat in every key (D♭7 in C, B♭ in G).
  - The benchmark (`bench/cases.js`) draws its songs from a fixed list of progression ids (`BENCH_IDS`), so new progressions don't change the test songs behind `baseline.json`.
  - `|` separates bars; several chords in a bar share it in whole beats (`barLengths`: equally, or the first ones take the extra beat: 2 + 1 in 3/4, 3 + 2 in 5/4). `ii7:2 V7:1 bII7:1` gives each chord its beats.
  - Any progression plays in 4/4, 3/4 or 5/4 (`spec.beats`). The groove is the progression's own in 4/4; in another meter `feelForMeter` picks that meter's swung or straight groove (`specFeel`).
- `jamScore(spec)` cycles the pattern over `spec.bars` and applies `spec.edits` per beat.
  - A chord repeated with nothing new runs on as one: unedited after unedited, or hand-picked after hand-picked. A hand-picked chord after an unedited one stays separate, so it can be marked `edited`.
  - A blank page starts as one N.C. chord.
  - **Spice** (`spice.js`, jazz progressions only): `spiceChords(list, {level, seed, beatsPerBar})` runs on the laid-out chords before the edits. Step 1 adds changes in front of each chord change: a ii–V over the last two beats of a chord of 3+ beats (ii ø7 and V7♭9 into a minor chord), or a dominant a half step above the next chord on the last beat; extra spicy also swaps a functional V (short, or after its ii) for its tritone substitute. A chord that something walks into keeps its root. No bar gets more than three chords. Step 2 colours each chord by where it goes: maj7 → maj9/6/9/maj7♯11, m7 → m9/m11, a V into minor → 7♭9/7alt, into major → 13/9/13♭9, a dominant that stays (blues) → 9/13/7♯11, substitutes → 7♯11/9. The track loops, so the last chord leads into the first. The seed (`spec.seed`) fixes the choices.
- `beatTimes` include the count-in lead (`COUNT_IN_BARS = 1`), so the score follows the WAV.
- `keyChords(key)` gives the diatonic chips for the picker. `soloScales` gives the "Solo with" panel.

### 9.2 Rendering (`backing.js` `renderBacking(score, spec)`)

- **`FEELS`** define each groove:
  - swing;
  - the comp voice;
  - comp hits `[position, length]` or `'arp'`;
  - drum positions per instrument;
  - bass style;
  - pad level and drum fills.
- 4/4 grooves: pop, rock, ballad, shuffle, slowblues, swing, funk, bossa, son, country. 3/4 grooves: waltz, jazzwaltz. 5/4 grooves (3 + 2): five (straight), jazzfive. `jazz: true` grooves (swing, jazzwaltz, jazzfive, bossa) comp with rootless voicings.
- **What plays the chords** is `compVoice(score, feel)`: `spec.voice` if set, else the groove's own. Piano and guitar use the sampler; jazz grooves (and the organ) use `jazzVoicing`, which keeps the 3rd and 7th, adds 9ths and 13ths, and picks the inversion nearest the last chord.
- **Organ** (`organVoice`) is synthesised: one `PeriodicWave` per note in the jazz drawbar setting (16', 5⅓', 8', a little 4'), played an octave down; a quickly decaying 3rd-harmonic percussion; and a rotating-speaker LFO on level and pan. It holds a ballad's chords instead of arpeggiating them, and replaces the pad. `ORGAN_LEVEL` was set by measuring the chords against the bass: organ sits about 2 dB above the piano.
- **Comping follows the chords**: a chord starting where the groove has no hit gets one of its own, and every hit lets go before the next chord.
- The bar length is `score.beatsPerBar`.
- Bass (`bassLine(score, feel, rand, style)`) plays `bassPc(chord)` at chord starts, which handles slash chords. With `style = 'varied'` (`spec.bassStyle`, the default) `varyBass` adds syncopation: a walking bass anticipates a chord change on a bar line on the "and" of the last beat (25 %, tied over), or adds a triplet skip note a half step from the next note (14 %); a 4/4 swing tune that goes round at least twice plays its first pass in two (half notes: root, then the 5th or a half step above the next change); straight grooves (`PUSHED`: pop, eighths, rootfifth, half, five) push 30 % of bar-line changes an eighth early. Shuffle, funk, bossa, son and waltz keep their patterns. `'steady'` is the plain pattern.
- No bass or comp plays over N.C.
- Drums are synthesised. Bass, chords and pad use the sampler.
- A **seeded RNG** (`spec.seed`) makes the render repeatable.
- The track is mixed offline in **stereo at 32 kHz**, with panning and a small room reverb.
- `finish()` normalises to about −15 dB with a limiter, then the result is encoded to WAV. The WAV becomes the take's `audio`.

---

### 9.3 Add a melody (record over a track)

**What it is.** On a backing track or blank page, the user records a melody while the track plays, through headphones. The melody is written into the track's score. Only the notes are detected: the chords, tempo, meter and bar lines come from the track's spec, which is why this is much more accurate than a free recording. The benchmark kind `overdub` measures it (seed 1: note F 96 %, latency found in 9 of 10 songs).

**Recording** (`audio.js` `recordOver(trackBlob, {clickBeats, spb, beatsPerBar, loop, from, until, onLevel, onCount, onTick})`)
- The track (decoded into an `AudioBuffer`) plays and the microphone is captured on the **same `AudioContext` clock**.
  - Capture uses the AudioWorklet `riffscore-capture`, which posts `{f: currentFrame, d: samples}`. `MediaRecorder` is not used, because it can't tell when it started. The fallback is a ScriptProcessor using `playbackTime`.
- If the spec has no count-in, `clickBeats = beatsPerBar` clicks are played before the track; otherwise the track's own count-in bar is used.
- `from` (default 0) is the track time that plays right after the clicks; `until`, if given, is where the track stops. Track time 0 is then at context time `trackStart = t0 + clicks − from`, so `start`, `end` and `onTick` stay in track time. (§9.4 uses them to start a recording at bar 1.)
- **Latency** `L = outputLatency + baseLatency + track.getSettings().latency`, clamped to 0–0.5 s.
- The result's **`start`** is the track time (s) at the recording's first sample: `start = firstFrame/sampleRate − trackStart − L`. So recording time τ corresponds to track time τ + start.
- `onTick(trackTime)` reports what the user hears now (`currentTime − outputLatency − trackStart`), which drives the playhead.
- Recording stops when the track ends, or on Stop. Cancel discards it. If the peak is below 0.01, the app reports that the microphone heard nothing.
- The samples are resampled to 32 kHz and stored as WAV in the take's `melodyAudio`.

**Keep going round** (the dialog's checkbox, on by default, stored in `riffscore.melodyLoop`)
- The track loops while recording: `recordOver({loop: {start: lead, end: lead + bars·beats·spb}})` sets `loop`, `loopStart` and `loopEnd` on the track's source node, so the count-in plays once.
- Recording continues until Stop, or until the song would exceed 128 bars.
- `recordOver`'s result also gives `end`: the track time heard at Stop, counted on through the loops.
- `passesPlayed(spec, end)` turns that into whole passes. A pass in which less than one bar was played doesn't count: that was the reach for Stop.
- If there was more than one pass, `repeatSpec(spec, passes)` (`bars.js`) makes the spec that many times longer:
  - A standard progression whose bars fill whole passes of its pattern cycles on by itself, and only `edits` are copied into each pass.
  - Otherwise (blank pages, or progressions cut mid-pattern), every chord change of pass 1, and every place the longer track's own pattern would start a chord, is written out as an edit in the later passes. Nothing can shift.
- Then `makeJam(spec, {keep: true, extend: true})` re-renders the longer track. The melody recording is kept as it is: the longer track's timeline equals the looped one.
- The melody is then detected over the whole length. The unit test checks that the longer track's chords match looping on every beat.

**`settings.overdub`**
```js
{ instrument,      // INSTRUMENTS key: pitch range, clef, transposition, tab tuning
  audio,           // true if melodyAudio holds the recording (false: written notes only, e.g. from a share link)
  start, latency,  // from recordOver
  shift,           // auto-alignment (s): + = the recording was late; set by alignMelody
  nudge,           // the user's Timing tweak (s): + = melody later; ±0.3 s, 10 ms steps
  grid,            // 2 (8ths)
  detected,        // notes found in the recording (beats), or written notes
  notes,           // hand-edited notes, or null (like settings.notes for recordings)
  recorded }       // ms timestamp
```
The **effective start** is `start − shift + nudge`. The track's `beatTimes` minus the effective start gives the beats on the recording's clock.

**Analysis** (`transcribe.js`)
- `alignMelody(F, grid)` scores shifts of ±250 ms in 5 ms steps. Each score is the lightly smoothed onset envelope sampled at beats (weight 1) and off-beats (0.5), times a mild pull towards 0 (`1 − 0.25·|d|/range`). If the best score isn't more than 5 % above "no shift", it returns 0, so sparse recordings keep the latency estimate.
- `transcribeMelody(F, {beatTimes, grid})` runs the usual `extractNotes` and `quantizeNotes` against the given grid. No tempo, meter or bar detection.
- The features are cached in `state.melodyF`, so Timing nudges only re-quantise. Once notes are hand-edited, Timing moves only the recording's playback, not the notes.

**Score and playback** (`app.js`)
- `withMelody(sc)` (called from `draftScore`) adds the notes, instrument, clef and transposition, and sets `slashes: false`.
- `Transport.setCompanion(melodyBlob, effectiveStart)` plays the recording sample-locked to the track (§7.1).
- **Hear** (Both, Track or Melody) sets their levels with `setLevels`; the choice is stored in `riffscore.hear`.
- In built-in-sounds mode, `playScore` plays the melody with the chords as usual.

**Rules**
- Changing the key, chords or groove keeps the recording (`melodyFits`: same tempo, bars, beats and count-in).
- Changing any of those four keeps the melody as written notes only (`audio: false`; the recording is dropped), after asking.
- **Bars mode is off** while a melody is attached, because the recording is tied to the track's bars.

### 9.4 Add a melody over a recording (experimental)

**What it is.** The same Add melody, on one of the user's own recordings (say, a chord progression strummed on guitar). The melody goes on a **staff of its own** under the recording's score, in its instrument's clef. The recording itself is **never changed**: the melody's audio is the take's `melodyAudio`, and `settings.overdub` describes it, exactly as on a backing track.

**How it differs from §9.3**
- The beat grid is the recording's **detected** `score.beatTimes` (on the recording's clock, which plays the part of the track's clock), not a known spec. So the result is only as good as the tempo and bar lines. The benchmark kind `overlay` measures it (seed 1): note F 40 % with everything automatic, because chords-only tempo detection is often wrong (8 of 10 songs); 83 % when the tempo and meter are known, as on a metronome recording (most songs 94–100 %; one is a half-beat out even then).
- `startMelodyRecording` calls `recordOver` with `clickBeats = M` at the first bar's pace (`(beatTimes[M] − beatTimes[0]) / M`), `from = beatTimes[0]` (bar 1) and `until` = the end of the last bar + 0.3 s. No "keep going round".
- `withPart(sc)` (from `analyze`, `retranscribe` and `applyMelody`) puts the notes in `sc.parts`, not `sc.notes`. Unless hand-edited (which isn't possible yet), they are **fitted again** to the current grid every time, `transcribeMelody(state.melodyF, {beatTimes: beatTimes − effectiveStart})`, so they follow changes to the tempo, meter, bar lines, start and end. Until `state.melodyF` is ready (it's analysed in the background after a take opens, `loadPartFeatures`), the saved `detected` notes are shown.
- `runExtraction` queues its jobs, since the one worker answers one request at a time (the take's analysis and the melody's can overlap).
- Bars mode stays on; a cut in the middle makes a composition. Compositions and share links keep the added part as notes (`packScore` writes `p`, §10.1); its audio stays on the device.

**UI.** The button `#rec-melody-btn` ("🎤 Add melody", tagged *experimental*) shows only on recordings without one. The dialog is the same one, with the headphones notice, an extra note about the recording staying as it is, and no loop option. The melody card is the same, titled "Your melody (experimental)", with Hear: Both / Recording / Melody and Timing; no Tabs (those belong to the recording's melody). Export → Audio (WAV) and Audio (MP3) mix recording and melody (`mixdown`); MIDI and MusicXML include the part.

**Limits for now:** one added part; its notes can't be edited. In a share link or composition it is written notes only, played with built-in sounds.
- **Share:** a jam payload gains `m: {i: instrument, n: [[midi, start, dur]]}`, which is validated with `unpackScore` against the spec's length. The recording is never shared.
- **Backup:** `library.json` entries gain `melodyFile` and `melodyType`.
- **Testing without a microphone:** headless Chromium/Brave with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<wav>` needs `--no-sandbox`; otherwise the sandbox can't read the file and the "microphone" is silent.

## 10. Share links (`share.js`)

### 10.1 Format

```
https://riffscore.app/#share=<c><payload>
  c = 'z' : payload = base64url(deflate-raw(JSON))   (CompressionStream, when available)
  c = 'j' : payload = base64url(JSON)
JSON = {v: 1, k: 'jam',   t: title, spec: <jam spec>, m?: {i, n}}   (m: an added melody, §9.3)
     | {v: 1, k: 'score', t: title, s: <packed score>}
```

A packed score is `{tp, b, kt, km, m, n: [[midi,start,dur]], ch: [[start,dur,root,quality,bass?]], r: [[start,end,times]], c, x, i, p?}`. Numbers are rounded to 3 decimal places.

`p` holds added parts (§9.4): `[{i: instrument, n: [[midi,start,dur]]}]`. `unpackScore` keeps at most 4. Each `i` must be a key of `INSTRUMENTS` (`Object.hasOwn`), and its notes are checked like `n`. The clef and transposition come from the instrument, not from the link. Parts with no valid notes are dropped, and `parts` is only set when one is left.

### 10.2 Security

- The fragment after `#` is **never sent to any server**: not GitHub, and not the Worker.
- Links can come from anyone, so `unpackScore` and `cleanSpec` (in `app.js`) **validate every field**:
  - numeric ranges;
  - list length caps (20 000 items);
  - meters limited to 2–7, tempos to 20–400, and 1–512 bars;
  - quality ids looked up with `Object.hasOwn`.
- **Never** look up user input with `obj[key]` alone. Names like `constructor` or `toString` would match prototype properties. `parseChord` uses `Object.hasOwn` on `QUALITY_ALIASES` for the same reason.
- Titles are only ever inserted as text, never as HTML.
- A damaged link shows a friendly message.

### 10.3 Opening

1. `openShareLink` reads the hash.
2. `shareId(hash)` makes an id from SHA-256: `shared-xxxx`. Opening the same link twice reuses the saved take, keeping any edits made since.
3. A jam re-renders its backing track from the spec. A score opens as a shared score.
4. `flushSave()` runs, so the take appears in the Library at once.
5. The hash is removed from the address bar.

---

## 11. Saving, Library and backup

- **Autosave:** `scheduleSave()` debounces for about 700 ms and calls `saveNow()`.
  - `flushSave()` saves any pending change **immediately**.
  - It must be called before switching takes (`loadBlob`, `openJam`, `openSharedScore`). Without it, quick switching lost recordings (a bug that has already happened once).
- A fresh recording is saved after its first analysis and pings `transcribe`. Re-opening an existing take does not save.
- **Library** lists `listTakes()`, newest `updated` first.
- **Backup** (`backup.js`) is a plain "stored" (uncompressed) zip, written and read by the module's own code:
  - `library.json` = `{format: 'riffscore-library', version: 1, exported, takes: [{...meta, audioFile, audioType}]}`;
  - `audio/<id>.<ext>`, one file per take.
- **Import** adds a take that's missing and replaces one only when the imported copy has a newer `updated`.
- **Delete all** (`deleteLibrary`) deletes the whole database.

---

## 12. Export

All exports go through one handler in `app.js`, which pings `export`:

| Format | How |
|---|---|
| PDF | `window.print()`. Print CSS hides the UI and leaves the score. |
| MusicXML | `toMusicXML(score, title, {tab})`. `divisions = DIV`, harmony elements (with `<bass>` for slash chords), ties and repeats. With tab it adds a second TAB staff (`staff-tuning`, `<technical><string><fret>`, `<backup>`). Each added part (`score.parts`) becomes a part of its own (`P2`…), with its clef and transposition, ties and repeats. |
| MIDI | `toMidi(score, title)`: format 1, PPQ 480, tempo/meta track, melody track (instrument GM program), chord track (`chordVoicing`; slash bass added at `36 + bass`), and one track per added part on channels 3, 4… |
| Audio (WAV) | The take's own audio (original format for recordings, WAV for backing tracks). For a track or recording with a recorded melody: `mixdown()` renders track and melody together (OfflineAudioContext, 44.1 kHz stereo). The melody starts at its effective start; its gain is set so its RMS (over sound, not gaps) is 0.9 × the track's, clamped to 0.25–8. Then `finish()` levels and limits the mix. `mixdown` returns `{channels, sampleRate}`; this row encodes it with `encodeWav`. Hidden for shared scores, which have no audio. |
| Audio (MP3) | Dialog `#mp3-dlg` offers 128 kbps (Standard), 192 (High) and 320 (Best), with a size estimate each (`mp3Size`, from the transport's duration). The choice is remembered in localStorage `riffscore.mp3` (default 192). The source is `mixdown()` when there is a recorded melody, otherwise `audioChannels(blob)`: decoded, at most 2 channels, resampled to 44.1 kHz (`OfflineAudioContext`). `encodeMp3` sends the channels to `mp3worker.js`, which uses lamejs (CBR, MPEG-1 Layer III, blocks of 1152 × 32 samples) and posts `{progress}` (shown in the busy text), then `{mp3}` or `{error}`. Hidden for shared scores. |

**lamejs** is vendored in `vendor/lamejs/` (§1 design rules). It is LGPL-3.0, which allows it alongside the AGPL app: it is a separate, unmodified file that users can replace, with its licence texts next to it. Upgrading it means replacing `lame.min.js`, updating the README's version and SHA-256, and running `test/mp3.test.js`.

---

## 13. Feedback, stats and the Worker

### 13.1 Client

- **Feedback form** (`feedback.js`): the types are bug, transcription or idea.
  - Optional email, optional attached take, and `collectDiagnostics()`: version, user agent, screen size, feature support, the last 10 errors (with the origin removed) and app context.
  - The user sees everything before sending.
  - Requests are protected by Turnstile.
  - If `FEEDBACK_URL` is empty, the form falls back to a pre-filled GitHub issue.
- **Stats** (`stats.js`): `ping(event)` POSTs `{e}` as `text/plain`, so no CORS preflight is needed.
  - Events: `open`, `transcribe`, `export`.
  - It is skipped if the user opted out, or if Global Privacy Control or Do Not Track is set.

### 13.2 Worker (`worker/src/index.js`, `stats.js`)

**Routes**
- `POST /feedback`:
  - checks the Turnstile token and the origin (`ALLOWED_ORIGINS`);
  - rate-limits to 5 per hour per salted IP hash (not stored);
  - enforces `DAILY_LIMIT`;
  - creates a **public GitHub issue** from the sanitised message and diagnostics;
  - stores the email in KV (1-year TTL) and audio in R2 (up to 15 MB; a 90-day lifecycle rule).
- `POST /ping`: `recordEvent`.
- `GET /stats`: 30-day public totals, cached for 300 s.
- Daily cron (`5 0 * * *`): `forgetOld`.

**Stats privacy design** (D1 schema in `worker/schema.sql`)
- `counts(day, event, n)` keeps the public daily totals.
- `salt(day, salt)` holds a random salt for each day. Older salts and `seen` rows are deleted on the first ping of a new day, and by the cron.
- `seen(day, hash, …)`: `hash = SHA-256(salt + IP + UA)`. It counts a visitor once per day and caps each event per visitor (`CAPS`: open 20, transcribe 50, export 50).
- A **visitor** is counted on their first `transcribe` of the day.
- `countries(day, country, n)` comes from Cloudflare's country code (`XX` if unknown or Tor). Countries with fewer than `MIN_COUNTRY = 3` visitors over 30 days are shown as "other".
- Raw IPs are never stored. Worker logs are off (`observability.enabled = false`).

**Secrets:** `GITHUB_TOKEN`, `TURNSTILE_SECRET` and `IP_SALT` are set only with `npx wrangler secret put` and **never** committed or pasted into chat. The bindings are in `wrangler.toml`. See `worker/README.md` for setup.

---

## 14. PWA and service worker (`sw.js`)

- **Network first** for app files (`cache: 'no-cache'` revalidation). The cached copy is used when offline, or after a 4-second timeout when a cached copy exists. A server error never replaces a working cached copy.
- **Cache first** for `/sounds/`, which never change.
- `install` pre-caches `SHELL` (including every `locales/*.json` and `locales/pages/*.json`, so a language works offline right after an update); `activate` deletes every other cache version.

**On every change to an app file**
1. Bump `CACHE` (`riffscore-vNN`).
2. Add any new file to `SHELL`.
3. For user-visible releases, also bump `APP_VERSION` in `js/config.js` and `version` in `package.json` (keep them equal).

---

## 15. SEO

- `index.html` has a canonical link, Open Graph and Twitter tags (`icons/og.png`, 1200×630) and JSON-LD `WebApplication`, plus a crawlable intro (h1/h2). It sits in the footer's collapsed **About Riff Score** section (`#about`), which search engines still index.
- `robots.txt` and `sitemap.xml` list the public pages. `privacy.html` and `stats.html` have canonical tags.
- Search Console and Bing Webmaster verification are done by the maintainer outside the repo.

**Page layout.** The header holds the logo, the view tabs (Record / Score / Library) and a `⋯` menu (`#app-menu`: Help, Send feedback, About Riff Score, Privacy, Usage statistics, Language, each with an icon). Below 640 px the same `nav.tabs` becomes a fixed bottom tab bar with icons; its height is the CSS variable `--tabbar-h` (0 on wider screens), which the body padding, the playback bar (`#transport`, sits on top of it) and toasts add to. The Help dialog closes on a tap outside its box and keeps its title (with ✕) and buttons pinned while it scrolls.

**Icon and logo.** The mark is a guitar-neck R whose leg is a strip of piano keys, and an S that is a keyboard too, edged in coral (cream and coral on ink `#1d1b19`). In the wordmark the R's leg swoops down and rises again as the stem of the i (only the i's dot is a letter outline); in the icon it runs into the S. `node tools/brand.mjs [dir]` writes `icons/icon.svg`, `logo.svg` (switches to cream in dark mode, for the README on GitHub) and `logo-ink.svg` (the fixed version the pages' headers use). It also writes the sources for the PNGs into `dir`: `icon-full.svg` (no rounded corners, for `icon-180/192/512.png`, since iOS and Android round them), `icon-maskable.svg` (mark at 62%, inside Android's safe circle) and `logo-light.svg`. It also writes `og.svg`, the 1200×630 share image (`logo-ink.svg`, the tagline and the icon on `#f6f4ef`). Render each PNG at its exact size, in a headless browser (`--screenshot --window-size=N,N`) or with macOS Quick Look (`qlmanage -t -s N`, which makes square images: render og.svg centred in a 1200×1200 canvas and crop with `sips -c 630 1200`); save them as RGB without alpha (`ffmpeg -i in.png -pix_fmt rgb24 out.png`). The words "iff" and "core" are outlines from Fraunces SemiBold (SIL Open Font License), kept in `tools/brand-glyphs.json`, so no font is loaded. After changing any of them, bump `CACHE` in `sw.js`. Earlier versions are kept in `docs/brand-archive/` (not used by the app).

---

## 16. Testing

```sh
npm test            # node --test, no dependencies
PORT=8771 npm start # dev server for manual/browser checks
```

| Suite | Covers |
|---|---|
| `transcribe.test.js` | Synthesised audio through features to score: tempo, meter, beats, chords (including split edits), melody, key, guitar shapes |
| `progressions.test.js` | `jamScore` (edits per beat, blank pages, 3/4), key chords, slash and extended chords |
| `slice.test.js` | Section times print and parse (`m:ss.s`), sections stay inside the file with a minimum length, waveform peaks, the cut section with fades |
| `spice.test.js` | Varied bass (two-feel, anticipations, no overlaps, pushes), Spice (contiguous whole-beat chords, at most three a bar, repeatable, jazz only, flat-spelled substitutes), jazz chord names/parsing/MusicXML degrees, rootless voicings, comping on quick changes, organ ballads, every progression in 3/4 and 5/4 |
| `i18n.test.js` | Language choice, `t`/`tn` with Polish plurals, note-name styles, string extraction from the page and modules, and that every language has every string with matching placeholders, tags and plural forms, for the app and for the privacy and statistics pages |
| `layout.test.js` | `lineSizes`: even lines, four-bar phrases |
| `bars.test.js` | Delete, insert and keep bars; `setChordAt`; spec bar edits |
| `share.test.js` | Round trips, validation, hostile input (prototype keys, out-of-range values) |
| `parts.test.js` | Added parts: rendering, MIDI/MusicXML, alignment on a detected grid, share-link round trip and hostile parts, bar edits moving part notes |
| `edits.test.js` | `applyChordEdits` (gap, remove, move, merge), `beatToTime`/`timeToBeat`, Set bar 1 |
| `splice.test.js` | Cutting bars from a recording: the crossfaded join, settings (grid, picks, notes, repeats, melody), and end to end on a synthesised recording with a pickup and Set bar 1, cut twice; `moveChord`; same-chord picks in `jamScore` |
| `mp3.test.js` | Runs `mp3worker.js` in a VM with an `importScripts` shim. Checks the vendored file's SHA-256 against its README, and that mono and stereo at 128/192/320 give valid MPEG-1 Layer III frames of the right rate, bitrate and size |
| `tab.test.js` | Positions, range folding, Viterbi choices |
| `stats.test.js`, `worker.test.js` | Worker logic with fake D1, KV and R2 |
| `bench.test.js` | Benchmark measures (chord/note/key scoring) and test-song generation |
| `syntax.test.js` | `node --check` on every `js/*.js`, `worker/src/*.js` and `bench/*.js`. This catches broken edits in browser-only modules that no other test imports. |

### 16.1 Transcription benchmark (`bench/`)

Open `/bench/` (locally: `http://localhost:8771/bench/`; it is also deployed, but kept out of search with `robots.txt` and a `noindex` tag). Change detection code only with numbers from this page, before and after.

**Test songs** (`bench/cases.js`) are generated from a seed: `count` songs of each kind, always the same for the same seed.

| Kind | What it is | Scored on |
|---|---|---|
| `band` | A backing track with drums and bass. 80 % standard progressions, sometimes with two hand-picked chords; 20 % blank pages (often 3/4) with a chord on every bar. | Chords, tempo, meter, key |
| `chords` | The chord part alone, sometimes with bass: like strumming or comping. | Chords, tempo, meter, key |
| `melody` | A single line (piano, guitar or choir sample), mostly steps with some leaps and rests. | Notes, tempo, meter, key |
| `lead` | A melody with soft chords mixed 6 dB lower (RMS). | Chords and notes |
| `overdub` | A melody recorded over a track (Add melody). The beat grid is known, but the audio comes in 0–150 ms late. | Notes; **Latency found** (within 25 ms) |
| `overlay` | A melody recorded over one of your recordings (§9.4): chords alone are transcribed as usual, then a melody, 0–150 ms late, is fitted to the beats found in them. Notes are compared in seconds, so a bar offset isn't held against it. | Notes, tempo, meter; **Latency found** |

Songs are rendered with the app's own `renderBacking` and samples, so they sound like Play along. Transcription runs with `DEFAULT_OPTIONS`: everything automatic, as for a fresh recording.

**Measures** (`bench/metrics.js`, pure and unit-tested). Everything is compared **in seconds**, through each score's `beatTimes`, so a wrong tempo or downbeat doesn't stop the rest from being scored.

- **Chord root, Maj/min, Exact.** The share of time the detected chord is right (sampled every 10 ms over the reference's span).
  - Root: the same root, or no chord in both.
  - Maj/min (MIREX `majmin`): the same root and the same major/minor/no-chord class. Time under sus, dim, power or m7♭5 reference chords is left out.
  - Exact: the same root, quality and bass note.
- **Chord changes found ÷ real.** Above 1 means too many changes (choppy chords); below 1 means changes are missed.
- **Note F** (mir_eval style, onsets only). A detected note matches when its onset is within **0.1 s** and the pitch is the same. **Any octave** also accepts the right note name in the wrong octave, which shows how many misses are octave errors.
- **Tempo:** right within 4 %. Double and half tempo are reported per song but count as wrong.
- **Meter, Key:** exact. **Key score** gives MIREX part marks: a fifth away 0.5, relative 0.3, parallel 0.2.

**Baseline.** `bench/baseline.json` is the committed result for seed 1, 10 songs of each kind. The page shows the change from it in percentage points.
- Runs repeat to within about 0.1 point. The browser's reverb processing is not bit-exact, so treat changes under 1 point as noise.
- Results can differ slightly between browsers (MP3 sample decoding). Compare runs from the same browser.
- After an intended improvement, run seed 1 × 10 again, download the JSON and replace `baseline.json` in the same commit. Also spot-check another seed, so the change isn't tuned to one set of songs.

**Your own recordings.** Correct a recording in the app (every chord, and the melody if it should be scored), then press **Freeze as reference** on the bench page.
- What freezing stores: `settings.truth = {v, frozen, app, chords: [[t0, t1, root, quality, bass]], notes: [[t0, t1, midi]] | null, tempo | null, beats | null, key | null}`, in seconds.
  - Notes are stored only if the melody was edited by hand.
  - Tempo, meter and key are stored only if they were set by hand.
- Why freeze at all: the reference must not change when the detection changes.
- The page then scores each frozen take two ways:
  - **yours:** your structural settings (tempo, meter, start/end), but no chord or note edits;
  - **auto:** a fresh automatic transcription.
- A Library backup zip with frozen takes can be scored too. This lets the maintainer test real recordings locally that a user chose to send.

**Automation.** `?seed=1&count=10&kinds=band,lead&auto=1` runs on load. The result is then on `window.benchResult`, which a headless browser script can read.

**Browser end-to-end checks** are not in the repo. They have been done with `puppeteer-core` driving a locally installed Chromium browser against the dev server, using fake media and the test WAVs.

Before a change is considered done:
- the page loads with **no page errors**;
- the affected flow works at desktop and phone width.

Add a unit test for any pure logic you change.

---

## 17. Conventions and checklist

- **Style:** ES modules, 2-space indentation, single quotes, semicolons. Small pure functions where possible.
- **Comments** explain *why*, not *what*.
- **Explain UI in help text.** Every user-facing feature has an item in the Help dialog in `index.html`. Update it with the feature. Help is grouped into topics (`<details name="help" class="help-sec">`), one open at a time; add the item to the topic it belongs to, or add a topic.
- **Escaping:** use `textContent` for anything from a user or a link. If `innerHTML` is needed, escape with the local `esc` helpers.
- **iOS audio:** call `audioContext()` synchronously in the tap handler before any `await`.
- **Licence:** AGPL-3.0-only. New contributors accept `CLA.md`.
  - The copyright line is "Riff Score contributors".
  - Don't put personal names or emails in public files.
- **Commits:** clear messages. Run `npm test` before pushing to `main`, which deploys at once.

**Change checklist**
1. Code and tests (`npm test` is green).
2. Help text in `index.html` (and the README feature list if the feature is major).
3. New UI text: wrap it in `t()`/`tn()` (or `N_()` in tables), then translate it for every language (`node tools/i18n.js list xx`, `merge`, `check`; §6.6). Text in `privacy.html` or `stats.html` goes in the pages set (`--pages`).
4. `sw.js`: bump `CACHE`, add new files to `SHELL`.
5. `APP_VERSION` and `package.json` version, for releases.
6. `privacy.html`, if anything about data changes.
7. This manual, if behaviour, formats or constants change.

---

## 18. Known limitations and ideas

**Limitations**
- **Add melody:** one melody per track for now. It assumes headphones, since nothing removes the track from the microphone signal.
- **Add melody over a recording** (experimental): one part, not editable; shares and compositions carry it as notes only. It relies on the recording's detected beat, which is often wrong for chords alone without the metronome.
- **Monophonic melody only:** chords played on the same instrument as the melody can confuse pitch tracking.
- Chord detection covers triads and the common 7ths. 9ths, 13ths, m7♭5 and slash chords must be picked by hand.
- **Meter:** only 3/4 and 4/4 are detected, and there is no mid-song meter or tempo change. Rubato playing without a metronome can drift.
- **Cutting bars from a recording** makes a new take; bars can't be inserted into a recording (that needs a composition, which has no audio). Backing tracks are 3/4, 4/4 or 5/4 (no 6/8 or 12/8 yet), and those made from a score don't play repeats.
- **Share links grow with the score.** Very long melodies give long URLs; some chat apps truncate URLs of more than a few thousand characters.

**Ideas** (deferred, not started)
- A public shared library without accounts (keys stored on the device, with stars and tags).
- A band backing track for compositions.
- A GitHub Action to triage feedback issues.
