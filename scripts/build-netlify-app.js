const fs = require("node:fs");
const path = require("node:path");

const appName = process.argv[2];
const supportedApps = new Set(["banque", "declaration", "parties"]);
const repositoryRoot = path.resolve(__dirname, "..");

if (!supportedApps.has(appName)) {
  console.error("Usage: node scripts/build-netlify-app.js <banque|declaration|parties>");
  process.exit(1);
}

function getPublicUrl(key) {
  const value = process.env[key]?.trim();
  if (!value) return "";

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${key} must be an absolute HTTPS URL.`);
  }

  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error(`${key} must be an absolute HTTPS URL without credentials, query, or fragment.`);
  }

  return url.href.replace(/\/+$/, "");
}

function copyDirectory(source, destination, excludedFiles = new Set()) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (excludedFiles.has(entry.name)) continue;

    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, destinationPath, excludedFiles);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, destinationPath);
    }
  }
}

function createUrlConfig(urls) {
  return `window.CITADELLE_URLS = ${JSON.stringify(urls)};
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-citadelle-url]").forEach((link) => {
    const destination = window.CITADELLE_URLS[link.dataset.citadelleUrl];
    if (!destination) return;
    const target = new URL(destination);
    const localLink = new URL(link.getAttribute("href"), window.location.href);
    if (!target.hash && localLink.hash) target.hash = localLink.hash;
    link.href = target.href;
  });
});
`;
}

function main() {
  const appSource = path.join(repositoryRoot, "apps", appName);
  const publishDirectory = path.join(repositoryRoot, "dist", "netlify", appName);
  const urlKeys = {
    hub: "NEXT_PUBLIC_HUB_URL",
    banque: "NEXT_PUBLIC_BANQUE_URL",
    voyages: "NEXT_PUBLIC_VOYAGES_URL",
    declaration: "NEXT_PUBLIC_DECLARATION_URL",
    pay: "NEXT_PUBLIC_PAY_URL",
    parties: "NEXT_PUBLIC_PARTIES_URL",
  };
  const urls = Object.fromEntries(Object.entries(urlKeys).map(([name, key]) => [name, getPublicUrl(key)]));

  let partiesApiUrl = "";
  if (appName === "parties") {
    partiesApiUrl = getPublicUrl("NEXT_PUBLIC_PARTIES_API_URL");
    if (!partiesApiUrl) {
      throw new Error("NEXT_PUBLIC_PARTIES_API_URL is required to deploy the Parties site.");
    }
    if (new URL(partiesApiUrl).pathname !== "/") {
      throw new Error("NEXT_PUBLIC_PARTIES_API_URL must point to the backend site root.");
    }
  }

  fs.rmSync(publishDirectory, { recursive: true, force: true });
  copyDirectory(appSource, publishDirectory, new Set(["README.md", "netlify.toml", "package.json"]));
  copyDirectory(path.join(repositoryRoot, "apps", "shared"), path.join(publishDirectory, "shared"));
  fs.copyFileSync(path.join(repositoryRoot, "styles.css"), path.join(publishDirectory, "styles.css"));
  fs.writeFileSync(path.join(publishDirectory, "shared", "config.js"), createUrlConfig(urls), "utf8");

  if (appName === "parties") {
    fs.writeFileSync(
      path.join(publishDirectory, "_redirects"),
      `/api/* ${partiesApiUrl}/api/:splat 200\n`,
      "utf8"
    );
  }

  console.log(`Built ${appName} for Netlify at ${path.relative(repositoryRoot, publishDirectory)}.`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
