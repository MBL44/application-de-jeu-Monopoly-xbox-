"use strict";

const fs = require("node:fs");
const path = require("node:path");

const repositoryRoot = path.resolve(__dirname, "..");
const pages = [
  "index.html",
  "apps/banque/index.html",
  "apps/voyages/index.html",
  "apps/declaration/index.html",
  "apps/pay/index.html",
  "apps/parties/index.html",
];

const manifest = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, "manifest.webmanifest"), "utf8"),
);

if (!manifest.name || !manifest.start_url || !Array.isArray(manifest.icons)) {
  throw new Error("Manifeste PWA incomplet.");
}

for (const icon of manifest.icons) {
  if (!fs.existsSync(path.join(repositoryRoot, icon.src))) {
    throw new Error(`Icône manquante : ${icon.src}`);
  }
}

for (const page of pages) {
  const html = fs.readFileSync(path.join(repositoryRoot, page), "utf8");
  for (const required of ['rel="manifest"', 'rel="icon"', "gamepad.js", "register-sw.js"]) {
    if (!html.includes(required)) {
      throw new Error(`Élément PWA manquant dans ${page} : ${required}`);
    }
  }
}

console.log("Manifeste PWA et pages vérifiés.");
