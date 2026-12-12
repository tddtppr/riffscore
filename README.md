# Riff Score

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE) · **[Open the app →](http://riffscore.pasky.dev)**

**Record a riff. Get a rough lead sheet.**

Riff Score listens to something you play on piano, guitar, bass or anything else through your microphone and makes a best guess at its **tempo, time signature, key, chords and melody**. You can then save it as **MusicXML, MIDI, PDF or JSON** for later. It's a musical notepad, not a precise transcription tool.

- **Zero dependencies, no build step.** Plain HTML, CSS and JavaScript modules, about 100 KB of code.
- **Private.** Everything runs in your browser and recordings never leave your device.
- **Sampled playback.** About 1.5 MB of open-source instrument samples are fetched only when you press Play, then cached for offline use.
- **Installable.** It's a Progressive Web App, so you can add it to your phone's home screen and use it offline.

## Using it

1. Pick your instrument. If you want a locked tempo, turn on the metronome (it gives you a one-bar count-in).
2. Press **Record**, play, and press **Stop**. You can also open an existing audio file.
3. Each chord symbol gets a guitar chord diagram above it: open shapes where common, otherwise movable E- or A-shape barre chords. You can switch the diagrams off. Fix anything the analysis got wrong: tempo, time signature, key, rhythm grid (8ths or 16ths), how often chords can change, and where the bar lines fall. Tap a chord symbol to rename it.
4. Press **Play transcription** to compare it with your recording. You can hear it on sampled instruments (piano, steel guitar, finger bass or choir, to match your instrument) or a simple synth, and turn the melody and chords on or off. Then export:
   - **MusicXML** opens in MuseScore, Finale, Sibelius, Dorico, Guitar Pro and others.
   - **MIDI** has a melody track and a chord track.
   - **PDF / Print** prints a clean lead sheet (use "Save as PDF" in the print dialog).
   - **JSON** is the raw transcription data.
   While anything plays (your recording or the transcription), the score follows along: the current notes and chord light up, a playhead moves through the bar, and a pinned panel shows the time, bar and beat, and the current chord with its guitar diagram. Tap any bar to play from there.
5. **Save** keeps the take (audio and settings) in your on-device library.

### Tips for better results

- Record close to the mic in a quiet room. Headphones help when the metronome is on.
- Melody detection is **monophonic**, so single-note lines work best. For strummed or comped parts, untick **Transcribe melody** to get a clean chord chart with rhythm slashes.
- If the bar lines land in the wrong place, nudge them with the ◀ ▶ buttons.

## How it works

All the analysis is plain DSP in [`js/`](js). There's no machine learning and no server.

| Step | Method | File |
|------|--------|------|
| Features | Windowed-sinc resampling to 22.05 kHz, then STFT spectral flux (onsets), peak-picked chroma and bass chroma, RMS | `analysis.js` |
| Pitch | McLeod Pitch Method (NSDF via FFT autocorrelation) | `analysis.js` |
| Tempo & beats | Onset autocorrelation with a tempo prior, plus a dynamic-programming beat tracker (Ellis 2007), or a rigid grid when you record with the metronome | `transcribe.js` |
| Meter | Per-beat accents (onset, bass and loudness rises, harmonic change) tested against 3/4 and 4/4 phases | `transcribe.js` |
| Chords | Cosine match against maj, min, 7, maj7, m7, dim, sus4 and power-chord templates, smoothed with Viterbi | `transcribe.js` |
| Melody | Pitch-track segmentation, quantized to the beat grid | `transcribe.js` |
| Key | Krumhansl–Kessler profiles | `theory.js` |
| Playback | Sparse sampler (≤1 semitone pitch shift) with a synth fallback | `sampler.js`, `audio.js` |
| Score following | Beat-time map from the beat tracker drives highlighting during recording playback | `transcribe.js`, `follow.js` |
| Chord diagrams | Open-shape dictionary plus E/A-shape barre forms | `guitar.js` |
| Output | SVG notation renderer, MusicXML 4.0 writer, Standard MIDI File writer | `render.js`, `musicxml.js`, `midi.js` |

## Development

You only need Node.js 18+ for the dev server and tests. The app itself needs nothing.

```sh
npm start      # http://localhost:8000
npm test       # synthesizes audio and checks tempo, meter, chords, melody and exports
```

The microphone only works on `localhost` or over HTTPS.

## Deploying (GitHub Pages)

Go to repository **Settings → Pages**, choose **Deploy from a branch**, then pick `main` and `/ (root)`. The app will be served at `https://<user>.github.io/riffscore/`.

When you change any app file, bump `CACHE` in `sw.js` so installed copies pick up the update.

## Roadmap ideas

- Wrap as a native iOS/Android app with [Capacitor](https://capacitorjs.com/)
- Polyphonic note detection, so chords and melody can come from the same take
- 6/8 and other compound meters, triplets
- Guitar chord diagrams and tab output

## License

Riff Score is free and open source under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You can use, study, change and share it. If you distribute it, or run a changed version as an online service, you must share your source code under the same license.

The code is AGPL-3.0. The instrument samples in [`sounds/`](sounds) come from the FluidR3 GM soundfont (Frank Wen) via [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/us/). See [`sounds/README.md`](sounds/README.md).
