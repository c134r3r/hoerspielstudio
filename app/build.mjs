// Static build: writes the studio as plain HTML/CSS/JS into dist/ (for GitHub Pages),
// plus dist/aufnahmebutze.html, a single self-contained file that works offline from disk.
import { mkdirSync, rmSync, cpSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { studioPage } from "./src/studio/page.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");
const read = (...p) => readFileSync(join(root, ...p), "utf8");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
if (existsSync(join(root, "public"))) cpSync(join(root, "public"), dist, { recursive: true });
cpSync(join(root, "src/studio"), join(dist, "studio-assets"), { recursive: true });
writeFileSync(join(dist, "index.html"), studioPage());
writeFileSync(join(dist, ".nojekyll"), "");

// Standalone file: CSS, fonts, favicon and JS inlined, so it needs neither a server nor other files.
const dataUri = (file, mime) => `data:${mime};base64,${readFileSync(join(root, file)).toString("base64")}`;
const css = (read("src/studio/base.css") + "\n" + read("src/studio/studio.css")).replace(/url\(\.\.\/fonts\/([\w-]+\.woff2)\)/g, (_, f) => `url(${dataUri("public/fonts/" + f, "font/woff2")})`);
writeFileSync(join(dist, "aufnahmebutze.html"), studioPage({ css, js: read("src/studio/studio.js"), lame: read("public/vendor/lame.min.js"), icon: dataUri("public/favicon.svg", "image/svg+xml") }));
console.log("built into", dist);
