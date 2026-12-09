"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { attachMultiplayer } = require("./multiplayer");

const ROOT = path.resolve(__dirname, "..");
const APP_PATHS = {
  banque: "apps/banque/index.html",
  voyages: "apps/voyages/index.html",
  declaration: "apps/declaration/index.html",
  pay: "apps/pay/index.html",
  parties: "apps/parties/index.html",
};
const selectedApp = process.argv[2];
if (selectedApp && !Object.prototype.hasOwnProperty.call(APP_PATHS, selectedApp)) {
  console.error(
    `Application inconnue : ${selectedApp}. Choisissez banque, voyages, declaration, pay ou parties.`
  );
  process.exit(1);
}

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
const port = Number(process.env.PORT) || 4173;

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400).end("Bad request");
    return;
  }

  if (pathname === "/" && selectedApp) pathname = `/${APP_PATHS[selectedApp]}`;
  const filePath = path.resolve(ROOT, `.${pathname}`);
  if (!filePath.startsWith(`${ROOT}${path.sep}`) && filePath !== ROOT) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    fs.createReadStream(filePath).pipe(response);
  });
});

attachMultiplayer(server);

const host = process.env.HOST || "127.0.0.1";
server.listen(port, host, () => {
  const displayHost = host === "0.0.0.0" ? "localhost" : host;
  console.log(
    `CITADELLE disponible sur http://${displayHost}:${port}${selectedApp ? ` (${selectedApp})` : ""}`
  );
  console.log("Appuyez sur Ctrl+C pour arrêter le serveur.");
});
