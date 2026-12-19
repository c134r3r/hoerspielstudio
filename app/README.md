# c134r3rs Aufnahmebutze

A small recording booth / radio-play studio that runs entirely in the browser.
No server, no account, no internet needed once the page is loaded.
Recordings and projects are stored **locally in your own browser** (IndexedDB / localStorage) and never uploaded.

## Functions

- Record your voice with the microphone
- Sound library with ~100 real, open-licence sounds sorted by topic (weather, water, animals, birds, house, traffic, people, music, effects) plus a few built-in synthesised ones, searchable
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

The finished website is already in the `docs/` folder (its start page is `docs/index.html`), so you do not need to build anything online.

1. Create a repository on GitHub and upload **everything** in this folder (including `docs`).
2. Repository → **Settings → Pages → Build and deployment → Source: "Deploy from a branch"**, branch `main`, folder **/docs** → Save.
3. After a minute the app is online at `https://<your-name>.github.io/<repository>/`.

Alternative: choose **Source: GitHub Actions** — the included workflow (`.github/workflows/pages.yml`) then builds and publishes automatically on every push.

If you change something, run `npm run build` again (it refreshes `docs/`) and upload the changes.
All paths are relative, so it works under a repository sub-path. GitHub Pages uses https, so the microphone works there.
Everyone who opens the page records into **their own** browser; nothing is shared or uploaded.

## Sound credits

The recorded sounds come from Wikimedia Commons (public domain, CC0, CC BY or CC BY-SA), shortened and volume-matched.
The author and licence of every file are listed in the app under "Quellen & Lizenzen" and in `public/sounds/sounds.json`.
