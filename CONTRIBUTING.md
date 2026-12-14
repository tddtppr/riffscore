# Contributing to Riff Score

Thanks for helping! Riff Score is deliberately small: plain HTML, CSS and JavaScript modules, no dependencies and no build step. Please keep it that way. The one exception is `vendor/`: third-party files copied in unchanged, with their licence, version and SHA-256 (at present only lamejs, for MP3 export). Please ask in an issue before adding to it.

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
| `index.html`, `css/style.css` | The page (views, dialogs, help text) and its styles |
| `js/app.js` | UI controller: views, recording, modes, editing, saving, library, export, share |
| `js/transport.js`, `js/follow.js` | Playback bar (seek, loop, source); highlighting, playhead and selection |
| `js/analysis.js`, `js/worker.js`, `js/dsp.js` | Audio → features (onsets, chroma, pitch), off the main thread |
| `js/transcribe.js` | Features → score (tempo, beats, meter, chords, melody, key) |
| `js/score.js`, `js/render.js` | Score → notated measures; SVG lead sheet |
| `js/editor.js`, `js/chordpicker.js`, `js/bars.js` | Note editor; chord dialog; delete/insert/keep bars |
| `js/progressions.js`, `js/backing.js` | Chord progressions and blank pages; backing-track renderer |
| `js/theory.js`, `js/guitar.js`, `js/tab.js` | Spelling, chords, keys; chord diagrams; melody → tablature |
| `js/audio.js`, `js/sampler.js`, `js/sound.js` | Microphone, decoding, playback, samples, voicings |
| `js/musicxml.js`, `js/midi.js`, `js/mp3.js`, `js/mp3worker.js` | Exporters (MP3 uses the vendored lamejs in `vendor/`) |
| `js/share.js` | Share links (score/recipe compressed into the URL fragment) |
| `js/storage.js`, `js/backup.js` | IndexedDB library; zip backup |
| `js/tuner.js`, `js/feedback.js`, `js/diagnostics.js`, `js/stats.js`, `js/config.js` | Tuner; feedback form; error capture; anonymous counters; settings |
| `worker/` | Cloudflare Worker: feedback relay and public stats |
| `sw.js`, `manifest.webmanifest` | Offline support and install metadata |
| `test/` | `node --test` suites (several synthesize audio and check the results) |

The [technical manual](docs/TECHNICAL.md) explains the architecture, data formats and algorithms in detail. Please keep it up to date when you change behaviour.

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
