# c134r3rs Aufnahmebutze

A small recording booth / radio-play studio that runs entirely in the browser.
No server, no account, no internet needed once the page is loaded.
Recordings and projects are stored **locally in your own browser** (IndexedDB / localStorage) and never uploaded.

## Functions

- Record your voice with the microphone
- Any number of tracks (up to 24) with volume, mute and an effect per track: robot voice, pitch up (chipmunk), pitch down (monster), echo
- Move clips (also between tracks), trim at both ends, cut at the playhead, copy, delete
- Crossfader: every track sits on side A, side B or neither; the slider blends between A and B; "Überblenden" fades from one side to the other in 4 seconds
- Crossfade between single recordings: overlap two clips on one track (or use "Mit nächstem überblenden") and the first fades out while the second fades in; fade-in / fade-out for single clips
- Play / pause / stop (Space), export the result as a WAV file

## Build and run locally

Needs Node 18+ (Windows, macOS and Linux all work).

```
npm run build
npx serve dist
```

Then open the address `serve` prints. Microphone access needs `localhost` or `https`
(opening `index.html` straight from disk does not work).

## Put it on GitHub Pages (free hosting)

The repository contains a workflow (`.github/workflows/pages.yml`) that builds the app and publishes `app/dist` on every push to `main`.

1. Merge this branch into `main`.
2. Repository → **Settings → Pages → Build and deployment → Source: "GitHub Actions"**.
3. After a minute the app is online at `https://<your-name>.github.io/<repository>/`.

All paths are relative, so it works under a repository sub-path. GitHub Pages uses https, so the microphone works there.
Everyone who opens the page records into **their own** browser; nothing is shared or uploaded.
