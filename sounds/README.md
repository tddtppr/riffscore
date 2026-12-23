# Instrument samples

These are a sparse subset of the **FluidR3 GM** soundfont by Frank Wen, rendered to MP3 by the
[midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) project (Benjamin Gleitzman).
Riff Score keeps one sample every 3 semitones, and the playback code pitch-shifts the rest.

Licensed under [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/us/).

| Folder | General MIDI instrument | Notes (MIDI) |
|--------|------------------------|--------------|
| `piano/` | Acoustic Grand Piano | 21–108 |
| `guitar/` | Acoustic Guitar (steel) | 39–87 |
| `bass/` | Electric Bass (finger) | 27–66 |
| `voice/` | Choir Aahs | 48–84 |
| `violin/` | Violin | 54–96 |
| `banjo/` | Banjo | 48–84 |
| `nylon/` | Acoustic Guitar (nylon), also used for ukulele | 48–87 |

General MIDI has no ukulele or mandolin: ukulele plays on `nylon/` and mandolin on `guitar/`.

Each file is named by its MIDI note number (60 = middle C).
