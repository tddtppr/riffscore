# Contributing to Riff Score

Thanks for helping! Riff Score is deliberately small: plain HTML, CSS and JavaScript modules, no dependencies and no build step. Please keep it that way.

## Running it

You need [Node.js](https://nodejs.org/) 18 or newer, but only for the dev server and tests. There's nothing to install.

```sh
npm start   # http://localhost:8000
npm test    # node --test
```

The microphone only works on `localhost` or over `https://`. To try it on your phone, use the deployed site or a tunnel that serves HTTPS.

## How the code is organized

| File | What it does |
|---|---|
| `index.html`, `css/style.css` | The page and its styles |
| `js/app.js` | UI controller: views, recording, controls, export, library |
| `js/transport.js` | Playback bar: recording/transcription, seek, loop, following the score |
| `js/chordpicker.js` | Chord edit dialog |
| `js/analysis.js` | Audio → features (onsets, chroma, pitch) |
| `js/transcribe.js` | Features → score (beats, meter, chords, melody, key) |
| `js/score.js` | Score → notated measures (durations, ties, rests) |
| `js/render.js`, `js/follow.js` | SVG notation; highlighting, playhead and loop overlay |
| `js/musicxml.js`, `js/midi.js` | Exporters |
| `js/theory.js`, `js/guitar.js` | Note spelling, chords, keys; guitar chord shapes and diagrams |
| `js/audio.js`, `js/sampler.js` | Microphone, decoding, sampled and synth playback |
| `js/storage.js`, `js/worker.js` | IndexedDB library; background analysis |
| `sw.js`, `manifest.webmanifest` | Offline support and install metadata |
| `test/` | Tests that synthesize audio and check the results |

## Guidelines

- **Test analysis changes.** If you change `analysis.js` or `transcribe.js`, run `npm test`. Better still, add a test that synthesizes the case you're fixing.
- **Bump the cache.** When you change any app file, bump `CACHE` in `sw.js` so installed copies update. Add new files to its `SHELL` list.
- **Keep it accessible and mobile-first.** Check the UI at phone width, and keep controls usable by keyboard.
- **Bug reports:** a short audio clip that transcribes badly is the most useful thing you can attach.

## Licensing your contribution

Riff Score is licensed under the [AGPL-3.0](LICENSE). Before your first pull request is merged, please read the [Contributor License Agreement](CLA.md) and confirm it by ticking the box in the pull request template. In short:

- You keep the copyright to your work.
- Your contribution is shared with everyone under the AGPL-3.0.
- You also give the project maintainer permission to use it under other terms. That keeps options open later, for example offering hosted sharing and collaboration features, without having to track down every past contributor.
- You confirm the work is yours to contribute.
