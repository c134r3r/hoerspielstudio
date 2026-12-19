export function studioPage() {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>c134r3rs Aufnahmebutze</title>
<meta name="description" content="Ein lokal funktionierendes Hörspiel-Studio: Stimmen aufnehmen, Geräusche ergänzen, Tonspuren schneiden und verschieben.">
<meta name="theme-color" content="#f7fbf8">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="studio-assets/base.css">
<link rel="stylesheet" href="studio-assets/studio.css">
</head>
<body class="studio-body">
<header class="studio-top">
  <strong class="studio-title"><i class="recdot" aria-hidden="true"></i>c134r3rs <span>Aufnahmebutze</span></strong>
  <span class="studio-note">Stimmen aufnehmen, Geräusche ergänzen, Hörspiel gestalten</span>
  <nav aria-label="Hauptnavigation" class="studio-nav"><a href="./" id="nav-home">Meine Hörspiele</a></nav>
</header>

<main id="main">
<!-- Home: project list -->
<section id="home" class="studio-home">
  <h1>Deine Hörspiele</h1>
  <p class="studio-sub">Starte ein neues Projekt oder öffne ein gespeichertes. Alles bleibt in diesem Browser gespeichert.</p>
  <div id="project-grid" class="project-grid"></div>
  <aside class="studio-aside" aria-label="Hinweis"><strong>Läuft komplett lokal im Browser.</strong> Keine Internetverbindung nötig, keine In-App-Käufe. Zum Aufnehmen erlaubst du dem Browser den Mikrofon-Zugriff.</aside>
</section>

<!-- Editor -->
<section id="editor" class="studio-editor" hidden>
  <div class="ed-bar">
    <button class="btn ghost" id="btn-home" type="button" title="Zurück zur Projektliste">⌂ Projekte</button>
    <input id="project-name" class="project-name" aria-label="Projektname" maxlength="40">
    <div class="ed-transport">
      <button class="btn round" id="btn-play" type="button" aria-label="Abspielen">▶</button>
      <button class="btn round" id="btn-stop" type="button" aria-label="Stopp">■</button>
      <span id="time" class="time" aria-live="off">00:00.0</span>
    </div>
    <div class="ed-tools">
      <button class="btn" id="btn-rec" type="button" title="Aufnahme starten/stoppen: Taste R">● Aufnehmen (R)</button>
      <button class="btn" id="btn-split" type="button" title="Ausgewählten Clip an der Abspielposition schneiden">✂ Schneiden</button>
      <button class="btn" id="btn-dup" type="button">⧉ Kopieren</button>
      <span class="clipfade" role="group" aria-label="Überblenden zwischen Aufnahmen">
        <button class="btn" id="btn-xclip" type="button" title="Legt den nächsten Clip auf dieser Spur leicht über den gewählten: der erste wird leiser, der zweite lauter">⇆ Mit nächstem überblenden</button>
        <label class="fadelen">Dauer <input id="fade-len" type="number" min="0.1" max="8" step="0.1" value="1"> s</label>
        <button class="btn" id="btn-fin" type="button">◢ Einblenden</button>
        <button class="btn" id="btn-fout" type="button">◣ Ausblenden</button>
      </span>
      <button class="btn danger" id="btn-del" type="button">🗑 Löschen</button>
      <button class="btn" id="btn-lib" type="button">🎵 Geräusche (optional)</button>
      <button class="btn" id="btn-export" type="button">⬇ Als WAV speichern</button>
    </div>
  </div>
  <p id="status" class="status" role="status"></p>

  <div class="ed-main">
    <div class="timeline-wrap">
      <div class="timeline-scroll" id="tl-scroll">
        <div class="timeline" id="timeline">
          <div class="ruler" id="ruler"></div>
          <div id="tracks"></div>
          <div class="playhead" id="playhead"></div>
        </div>
      </div>
      <div class="zoom"><button class="btn" id="btn-addtrack" type="button">＋ Spur hinzufügen</button><label for="zoom">Zoom</label><input id="zoom" type="range" min="20" max="160" value="60"></div>
    </div>
    <aside class="library" id="library-panel" aria-label="Soundbibliothek" hidden>
      <h2>Soundbibliothek</h2>
      <input id="lib-search" class="lib-search" type="search" placeholder="Geräusch suchen, z. B. Regen, Hund, Schritte" aria-label="Geräusche durchsuchen" autocomplete="off">
      <p class="hint">▶ zum Anhören, „+“ fügt das Geräusch auf der gewählten Spur an der Abspielposition ein.</p>
      <div id="library" class="lib-groups"></div>
      <h2>Meine Aufnahmen</h2>
      <div id="recordings" class="lib-list"><p class="hint">Noch keine Aufnahmen.</p></div>
      <details id="credits" class="credits"></details>
    </aside>
  </div>
</section>
</main>
<footer class="studio-footer"><span>c134r3rs Aufnahmebutze – läuft lokal in deinem Browser, deine Aufnahmen bleiben auf deinem Gerät</span></footer>
<script src="studio-assets/studio.js" type="module"></script>
</body>
</html>
`;
}
