const fs = require("node:fs");
const path = require("node:path");

const repositoryRoot = path.resolve(__dirname, "..");
const publicDirectory = path.join(repositoryRoot, "public");
const applications = ["banque", "voyages", "declaration", "pay", "parties"];
const excludedFiles = new Set(["README.md", "netlify.toml", "package.json"]);

function copyDirectory(source, destination) {
  fs.mkdirSync(destination, { recursive: true });

  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (excludedFiles.has(entry.name)) continue;

    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, destinationPath);
    }
  }
}

function main() {
  const appsDirectory = path.join(publicDirectory, "apps");
  fs.rmSync(appsDirectory, { recursive: true, force: true });
  fs.mkdirSync(publicDirectory, { recursive: true });

  for (const app of applications) {
    copyDirectory(
      path.join(repositoryRoot, "apps", app),
      path.join(appsDirectory, app),
    );
  }

  copyDirectory(
    path.join(repositoryRoot, "apps", "shared"),
    path.join(appsDirectory, "shared"),
  );
  fs.copyFileSync(
    path.join(repositoryRoot, "styles.css"),
    path.join(publicDirectory, "styles.css"),
  );
  fs.copyFileSync(
    path.join(repositoryRoot, "index.html"),
    path.join(publicDirectory, "index.html"),
  );
  fs.copyFileSync(
    path.join(repositoryRoot, "manifest.webmanifest"),
    path.join(publicDirectory, "manifest.webmanifest"),
  );
  fs.copyFileSync(
    path.join(repositoryRoot, "sw.js"),
    path.join(publicDirectory, "sw.js"),
  );
  copyDirectory(
    path.join(repositoryRoot, "assets"),
    path.join(publicDirectory, "assets"),
  );
  fs.writeFileSync(
    path.join(appsDirectory, "shared", "config.js"),
    `window.CITADELLE_URLS = ${JSON.stringify({
      hub: "/index.html#hub",
      banque: "/apps/banque/index.html",
      voyages: "/apps/voyages/index.html",
      declaration: "/apps/declaration/index.html",
      pay: "/apps/pay/index.html",
      parties: "/apps/parties/index.html",
    })};\n`,
    "utf8",
  );
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
