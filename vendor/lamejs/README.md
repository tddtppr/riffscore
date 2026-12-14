# lamejs (MP3 encoder)

Riff Score uses this to export audio as MP3. It is the only third-party code in the app, and it is loaded only when someone exports an MP3 (by `js/mp3worker.js`, in a background worker).

| | |
|---|---|
| What | `lame.min.js`, a JavaScript port of the [LAME](https://lame.sourceforge.io/) MP3 encoder |
| Version | lamejs 1.2.1, from npm (`npm pack lamejs@1.2.1`), file copied **unchanged** |
| Source | <https://github.com/zhuker/lamejs> (the unminified source is `lame.all.js` and `src/` there) |
| npm integrity | `sha512-s7bxvjvYthw6oPLCm5pFxvA84wUROODB8jEO2+CE1adhKgrIvVOlmMgY8zyugxGrvRaDHNJanOiS21/emty6dQ==` |
| SHA-256 of `lame.min.js` | `15d285e2587b3bdbfd18a68de6ce07cc074f7480a82c3815da2dc1c348ec6df4` |
| Authors | Alex Zhukov (lamejs); the LAME project (LAME) |
| License | GNU LGPL 3.0: see `COPYING.LESSER` and `COPYING` (the GPL it builds on), and LAME's note in `LAME-LICENSE-NOTE` |

It is not part of Riff Score's own AGPL-3.0 code: it stays under the LGPL, as a separate file that can be replaced by any compatible build (same global `lamejs.Mp3Encoder` API). Don't edit it here; if it needs changing, replace it with a newer release and update this table.
