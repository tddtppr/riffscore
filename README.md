<p align="center"><img src="icons/logo.svg" alt="Riff Score" width="320"></p>

<p align="center"><b>Record a riff. Get a rough lead sheet.</b></p>

<p align="center">
  <a href="https://riffscore.app"><b>Open the app →</b></a> ·
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="License: AGPL-3.0" align="center"></a>
</p>

Riff Score listens to something you play on piano, guitar, bass or anything else through your microphone and makes a best guess at its **tempo, time signature, key, chords and melody**. You can follow along, loop sections to practise, fix what it got wrong, and export **PDF, MusicXML, MIDI or JSON**. It's a musical notepad, not a precise transcription tool.

<p align="center">
  <img src="docs/screenshot-desktop.png" alt="Riff Score showing a lead sheet with chord diagrams, a highlighted loop and the playback bar" width="720">
</p>

## Features

- **Lead sheet from a recording:** chord symbols, melody, key and time signature.
- **Guitar chord diagrams** above every chord.
- **Built-in tuner** (chromatic, with guitar and bass strings), tucked away until you open it.
- **Play along:** backing tracks with standard progressions to solo over (pop, rock, blues, jazz, funk, latin, country) in any key, tempo and length, in 4/4, 3/4 or 5/4, with drums, bass and chords on piano, guitar or organ, plus the scales to solo with. Jazz progressions can be made **spicy**: richer chords (9ths, 13ths, altered dominants) and extra changes that walk into the next chord. Rendered in your browser and saved like a recording. Tap any beat in the chord chart to change or add a chord.
- **Blank page:** write your own changes from empty bars: choose the key, 4/4 or 3/4, groove and tempo, then tap beats to place chords; the backing track follows.
- **Add a melody:** record yourself over a backing track or blank page (with headphones) and see your melody written over its chords. The beat is already known, so only your notes are detected, and the timing is lined up automatically; play both together, edit the notes, add tabs.
- **Trim and compose:** press **▦ Bars**, tap bars, then delete, keep or insert; turn a recording into an editable composition (insert/delete bars anywhere, edit notes and chords on any beat, change the tempo).
- **Richer chords by hand:** 9ths and 13ths (9, maj9, m9, 13, maj13, m13) and slash chords such as F/A, followed by the bass line, MIDI and MusicXML.
- **Share by link:** the score (or a backing track's recipe) is compressed into the link after `#`, so nothing is uploaded and no account is needed; opening the link saves a copy in the recipient's Library.
- **Tabs:** guitar or bass tablature under the melody, with frets chosen to keep the hand in one position, on screen, in print and in MusicXML.
- **Follow along:** play your recording or the transcription, and the current notes and chord light up.
- **Loop** a few bars or the whole piece while you practise, and add **repeat signs** (×2, ×3…) that playback and exports follow.
- **Trimmed to what you played:** the score starts at your first note and ends after your last, leaving out the fumbling around Record and Stop.
- **Edit chords** with a tap, and adjust tempo, meter, key, rhythm and bar lines.
- **Fix the melody:** drag notes to change their pitch or timing, drag new notes from a palette onto the staff, and change lengths and accidentals, with undo.
- **Export** to MuseScore, Sibelius, Finale, Dorico or Guitar Pro (MusicXML), to MIDI, print to PDF, or save the audio as WAV or MP3 (128, 192 or 320 kbps; a track with your melody comes out mixed).
- **Private and offline:** everything runs in your browser, recordings stay on your device, and your takes are saved automatically in an on-device library you can **back up and restore** as one file. See the [privacy notice](https://riffscore.app/privacy.html).
- **In 13 languages:** English, German, Spanish, French, Italian, Dutch, Polish, Portuguese, Swedish, Ukrainian, Japanese, Korean and Simplified Chinese, picked from your browser's language or chosen in the menu, with note names as C D E, Do Re Mi or German H.
- **Feedback built in:** report a bug, a bad transcription (optionally with the take attached) or an idea from inside the app.
- **Public, anonymous usage numbers:** see how many people use Riff Score on the [statistics page](https://riffscore.app/stats.html). Only event counts (opened, transcribed, exported) are collected, with no IDs or cookies, and you can switch it off.
- **Lightweight:** no build step and nothing to install: plain JavaScript, plus one vendored file (lamejs, LGPL) for MP3 export. Installable on your phone as an app (PWA).

<p align="center">
  <img src="docs/screenshot-mobile.png" alt="Riff Score on a phone, looping bars 3–4" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshot-chord-picker.png" alt="Chord picker with a live guitar diagram" width="260">
</p>

## Quick start

1. Open **[the app](https://riffscore.app)** (on your phone: Share → *Add to Home Screen* to install it).
2. Pick your instrument and press **Record**. After a short countdown (3, 2, 1), start playing when it says **Play!**, then press **Stop**. Bar 1 starts on your first note. You can also *open an audio file*; for a long one you pick the section to transcribe (say a 2-minute stretch of a song). It works best with one instrument: on a finished song with a band, chords come out roughly right but the melody won't be reliable.
3. Your lead sheet appears. Press **▶** to hear your **Recording** or the **Transcription**, then:
   - tap a bar to jump there, or press **⟲ Loop** and tap (or type) bars to repeat them; **Whole piece** loops everything, and **Add repeat** writes repeat signs into the score;
   - tap a chord to change it;
   - press **✎ Edit notes** to fix the melody: drag a note up/down or sideways, drag a note length from the palette onto the staff (or tap the staff) to add one, and use ♯ ♭ ♮, dot, 🗑 and ↶ ↷. Arrow keys, Delete and Ctrl/⌘ Z work too;
   - use **Tempo**, **Time**, **Melody** and **Adjust** to fix the analysis;
   - press **Export** for PDF, MusicXML, MIDI or JSON.
4. Everything is saved to the **Library** automatically. Use **Back up library** there to keep a copy or move to another device.

### Tips for better results

- Play close to the mic in a quiet room. Watch for the *too quiet / too loud* hints while recording.
- Turn on the **metronome** if you want an exact tempo (you get a one-bar count-in). Wear headphones so the clicks stay out of the recording.
- Melody detection follows **one note at a time**, so single-note lines work best. For strummed or comped parts, untick **Melody** to get a clean chord chart with rhythm slashes.
- If the bar lines land in the wrong place, use **Adjust → Bar lines ◀ ▶**.
- Don't worry about the pauses after you tap **Record** or before you tap **Stop**: the score starts at the bar of your first note or chord and ends at the bar of your last. If it cut too much or too little, use **Keep everything** or **Adjust → Start / Last bar**.

## Troubleshooting

| Problem | Fix |
|---|---|
| No sound on iPhone | Turn off the silent switch: iOS mutes web audio when it's on. |
| “Microphone permission was denied” | Allow the microphone for this site in your browser or system settings, then reload. |
| Record button does nothing | Recording needs a secure (`https://`) page or `localhost`. |
| Metronome clicks in the transcription | Use headphones while recording with the metronome. |
| Wrong tempo (double or half) | Type the right tempo in **Tempo**, or record with the metronome. |
| Chords change in odd places | Try **Adjust → Chords every → Bar**, or tap a chord to fix it. |
| Melody looks messy | Melody works best on single-note lines. Untick **Melody** for chord-only parts. |
| Changes don't show after an update | Reload the page twice; the offline cache updates in the background. |

Still stuck, or did a transcription come out badly wrong? [Open an issue](https://github.com/tddtppr/riffscore/issues/new/choose). A short audio clip helps a lot.

## How it works

All the analysis is plain DSP in [`js/`](js). There's no machine learning and no server.

| Step | Method | File |
|------|--------|------|
| Features | Windowed-sinc resampling to 22.05 kHz, then STFT spectral flux (onsets), peak-picked chroma and bass chroma, RMS | `analysis.js` |
| Pitch | McLeod Pitch Method (NSDF via FFT autocorrelation) | `analysis.js` |
| Tempo & beats | Onset autocorrelation with a tempo prior, plus a dynamic-programming beat tracker (Ellis 2007), or a rigid grid with the metronome | `transcribe.js` |
| Meter | Per-beat accents (onset, bass and loudness rises, harmonic change) tested against 3/4 and 4/4 phases | `transcribe.js` |
| Chords | Cosine match against maj, min, 7, maj7, m7, dim, sus4 and power-chord templates, smoothed with Viterbi | `transcribe.js` |
| Melody | Pitch-track segmentation, quantized to the beat grid | `transcribe.js` |
| Key | Krumhansl–Kessler profiles | `theory.js` |
| Playback & looping | Sparse sampler (≤1 semitone pitch shift) with a synth fallback; a beat-time map aligns the recording with the score | `transport.js`, `sampler.js`, `audio.js` |
| Chord diagrams | Open-shape dictionary plus E/A-shape barre forms | `guitar.js` |
| Output | SVG notation renderer, MusicXML 4.0 writer, Standard MIDI File writer | `render.js`, `musicxml.js`, `midi.js` |

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to run it locally and how the code is organized, and the [technical manual](docs/TECHNICAL.md) for the architecture, data formats and algorithms. The in-app feedback form is relayed to GitHub issues by a small Cloudflare Worker in [`worker/`](worker) (setup in its README), which also keeps the anonymous usage totals. In short:

```sh
npm start      # dev server at http://localhost:8000 (no install needed)
npm test       # synthesizes audio and checks tempo, meter, chords, melody, exports and chord shapes
```

## Roadmap

- **More parts:** a melody can already be recorded over a backing track; next, several parts (bass line, harmony) over one another, loop recording, and multi-part MusicXML/MIDI.
- Polyphonic note detection, so chords and melody can come from the same take.
- 6/8 and other compound meters; triplets.
- Guitar tab output.
- Optional native iOS/Android wrapper with [Capacitor](https://capacitorjs.com/).

## License

Copyright © 2026 Riff Score contributors.

Riff Score is free and open source under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You can use, study, change and share it. If you distribute it, or run a changed version as an online service, you must share your complete source code under the same license.

**Name and logo.** The license covers the code, not the Riff Score name or logo. You're welcome to fork the project, but please give your version a different name and logo so people don't confuse it with this one.

The instrument samples in [`sounds/`](sounds) come from the FluidR3 GM soundfont (Frank Wen) via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/). See [`sounds/README.md`](sounds/README.md).
