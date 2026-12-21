# c134r3rs Aufnahmebutze

A small recording booth / radio-play studio that runs entirely in the browser.
No server, no account, no internet needed once the page is loaded.
Recordings and projects are stored **locally in your own browser** (IndexedDB / localStorage) and never uploaded.

## Functions

- Record your voice with the microphone
- Any number of tracks (up to 24) with volume, left/right position (pan, double-click = centre), mute and an effect per track: robot voice, pitch up (chipmunk), pitch down (monster), echo
- Move clips (also between tracks), trim at both ends, cut at the playhead, copy, delete
- Crossfader: every track sits on side A, side B or neither; the slider blends between A and B; "Überblenden" fades from one side to the other in 4 seconds
- Crossfade between single recordings: overlap two clips on one track (or use "Mit nächstem überblenden") and the first fades out while the second fades in; fade-in / fade-out for single clips
- Play / pause / stop (Space), export the result as a WAV or MP3 (320 kbit/s) file
- Project file with automatic saving of recordings (see below), usable offline

## Saving and loading projects

A project is one **project file** (`projekt.hoerspiel.json`) plus the recordings of the session as **WAV files** (`aufnahmen/<id>.wav`). The project file refers to the WAVs and loads them when opened.

- **Chrome / Edge:** click "💾 Projekt speichern" once and pick a folder. From then on every recording is written there as a WAV automatically, and the project file is updated after each change. Open it later with "📁 Projektordner öffnen". After a browser restart the browser asks once for permission to write to the folder again (click "Projekt speichern").
- **Firefox / Safari** (no folder access in the browser): "💾 Projekt speichern" downloads one `.hoerspiel` file (a zip with the same structure, all recordings included). Open it with "📦 Projektdatei öffnen". Writing automatically into a folder is not possible in these browsers; until you save, the work is kept in the browser only.
- "📦 Als Datei" (Chrome / Edge) packs the same into one `.hoerspiel` file, e.g. to send it to someone.
- "⬇ Als WAV exportieren" / "⬇ Als MP3 exportieren (320 kbit)" render the finished play as one stereo audio file. MP3 at 320 kbit/s is less than half the size of the WAV.

Besides that, the browser keeps a copy of all projects locally, so nothing is lost on reload.

## Use it locally (offline)

On the start page, "⬇ App herunterladen" downloads `Aufnahmebutze.html`, a single self-contained file. Double-click it to open it in the browser; no internet and no installation needed.
Microphone access from a local file works in Chrome, Edge and Firefox (the browser asks for permission). If your browser blocks it (e.g. Safari), serve the folder instead:

```
npm run build
npx serve dist
```

and open the address `serve` prints (`localhost` allows the microphone). Needs Node 18+.

## Put it on GitHub Pages (free hosting)

The repository contains a workflow (`.github/workflows/pages.yml`) that builds the app and publishes `app/dist` on every push to `main`.

1. Merge this branch into `main`.
2. Repository → **Settings → Pages → Build and deployment → Source: "GitHub Actions"**.
3. After a minute the app is online at `https://<your-name>.github.io/<repository>/`.

All paths are relative, so it works under a repository sub-path. GitHub Pages uses https, so the microphone works there.
Everyone who opens the page records into **their own** browser; nothing is shared or uploaded.

## Credits

MP3 encoding uses [LAME](https://lame.sourceforge.net/) via [lamejs](https://github.com/zhuker/lamejs) (LGPL-3.0, unmodified, `public/vendor/lame.min.js`, licence note next to it).
