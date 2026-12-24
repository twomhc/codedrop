#!/usr/bin/env node
/**
 * IndexNow instant indexing ping (Bing, Naver Search Advisor, Yandex, Seznam, ...)
 *
 * - Reads URLs from dist/sitemap.xml (run `node scripts/build.mjs` first).
 * - Finds the IndexNow verification key from dist/<32-hex>.txt (the key file is
 *   public by design: https://codedropkr.com/<key>.txt must return the key).
 * - POSTs the URL list to https://api.indexnow.org/indexnow using Node 18+ built-in
 *   fetch (no npm dependencies).
 * - Never fails a build or workflow: non-2xx responses, timeouts and network errors
 *   are logged as warnings and the process exits 0.
 *
 * Usage:
 *   node scripts/indexnow-ping.mjs [--dry-run] [--site=https://codedropkr.com]
 * Env:
 *   SITE_URL (default https://codedropkr.com), INDEXNOW_KEY, INDEXNOW_ENDPOINT
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const siteArg = args.find((a) => a.startsWith("--site="));
const SITE_URL = (siteArg ? siteArg.slice("--site=".length) : process.env.SITE_URL || "https://codedropkr.com").replace(/\/+$/, "");
const ENDPOINT = process.env.INDEXNOW_ENDPOINT || "https://api.indexnow.org/indexnow";
const MAX_URLS_PER_REQUEST = 10000;

const warn = (msg) => console.warn(`[IndexNow] WARN: ${msg}`);

function findKey() {
  const envKey = process.env.INDEXNOW_KEY?.trim();
  if (envKey) {
    return { key: envKey, keyLocation: `${SITE_URL}/${envKey}.txt`, file: null };
  }
  if (!fs.existsSync(DIST)) return null;
  for (const name of fs.readdirSync(DIST)) {
    const match = /^([a-fA-F0-9]{32})\.txt$/.exec(name);
    if (!match) continue;
    const content = fs.readFileSync(path.join(DIST, name), "utf8").trim();
    if (content === match[1]) {
      return { key: match[1], keyLocation: `${SITE_URL}/${name}`, file: path.join(DIST, name) };
    }
  }
  return null;
}

function readSitemapUrls() {
  const sitemapPath = path.join(DIST, "sitemap.xml");
  if (!fs.existsSync(sitemapPath)) return [];
  const xml = fs.readFileSync(sitemapPath, "utf8");
  const sitePrefix = `${SITE_URL}/`;
  const urls = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)]
    .map((m) => m[1].replace(/&amp;/g, "&"))
    .filter((u) => u.startsWith(sitePrefix));
  return [...new Set(urls)];
}

async function main() {
  const keyInfo = findKey();
  if (!keyInfo) {
    warn("IndexNow key file not found in dist/ (expected dist/<32-hex>.txt containing the key). Skipping ping.");
    return;
  }

  const urlList = readSitemapUrls();
  if (urlList.length === 0) {
    warn("dist/sitemap.xml not found or contains no URLs for this site. Run `node scripts/build.mjs` first. Skipping ping.");
    return;
  }

  let host;
  try {
    host = new URL(SITE_URL).host;
  } catch {
    warn(`Invalid SITE_URL: ${SITE_URL}. Skipping ping.`);
    return;
  }

  console.log(`[IndexNow] Submitting ${urlList.length} URL(s) for ${host} (key file: ${keyInfo.keyLocation})`);

  for (let i = 0; i < urlList.length; i += MAX_URLS_PER_REQUEST) {
    const chunk = urlList.slice(i, i + MAX_URLS_PER_REQUEST);
    const payload = { host, key: keyInfo.key, keyLocation: keyInfo.keyLocation, urlList: chunk };
    if (dryRun) {
      console.log("[IndexNow] DRY RUN payload:", JSON.stringify(payload, null, 2));
      continue;
    }
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      });
      let body = "";
      try {
        body = (await res.text()).slice(0, 300);
      } catch {
        // ignore body read errors
      }
      if (res.ok) {
        console.log(`[IndexNow] OK: HTTP ${res.status} ${res.statusText}${body ? ` - ${body}` : ""}`);
      } else {
        warn(`IndexNow API returned HTTP ${res.status} ${res.statusText}${body ? ` - ${body}` : ""}. Continuing without failing the build.`);
      }
    } catch (err) {
      const reason = err?.name === "TimeoutError" ? "request timed out after 20s" : err?.message || String(err);
      warn(`IndexNow request failed: ${reason}. Continuing without failing the build.`);
    }
  }
}

main()
  .then(() => {
    process.exitCode = 0;
  })
  .catch((err) => {
    warn(`Unexpected error: ${err?.message || err}. Continuing without failing the build.`);
    process.exitCode = 0;
  });
