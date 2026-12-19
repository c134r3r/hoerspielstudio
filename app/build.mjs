// Static build: writes the studio as plain HTML/CSS/JS into dist/.
import { mkdirSync, rmSync, cpSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { studioPage } from "./src/studio/page.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
if (existsSync(join(root, "public"))) cpSync(join(root, "public"), dist, { recursive: true });
cpSync(join(root, "src/studio"), join(dist, "studio-assets"), { recursive: true });

const html = studioPage();
writeFileSync(join(dist, "index.html"), html);
console.log("built into", dist);

// Ready-to-publish copy for GitHub Pages ("Deploy from a branch" → /docs), so no build step is needed online.
writeFileSync(join(dist, ".nojekyll"), "");
const docs = join(root, "docs");
rmSync(docs, { recursive: true, force: true });
cpSync(dist, docs, { recursive: true });
