import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const GAMES_PATH = path.join(ROOT, "data/games.json");
const USER_AGENT = "Mozilla/5.0 (compatible; CodeDropBot/1.0; +https://codedropkr.com)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeTitle(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[:\-·•!?()\[\]{}'"`.,/\\~]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function coreTitle(str) {
  return normalizeTitle(String(str || "").split(/[:\-·(]/)[0]);
}

function isConfidentLoungeMatch(game, lounge) {
  if (!lounge || lounge.officialLounge !== true) return false;
  const loungeNorm = normalizeTitle(lounge.loungeName);
  const loungeCore = coreTitle(lounge.loungeName);
  if (!loungeNorm) return false;

  const fullNames = [game.short_name, game.name].filter(Boolean).map(normalizeTitle);
  const coreNames = [game.short_name, game.name].filter(Boolean).map(coreTitle);

  for (const gFull of fullNames) {
    if (gFull.length >= 2 && (loungeNorm === gFull || loungeCore === gFull)) return true;
  }

  // Allow safe substring match only when full normalized name is >= 5 chars and not a franchise prefix
  const prefixBlocklist = new Set(["쿠키런", "메이플스토리", "서머너즈워", "이클립스", "리니지"]);
  for (const gFull of fullNames) {
    if (
      gFull.length >= 5 &&
      !prefixBlocklist.has(gFull) &&
      (loungeNorm.includes(gFull) || gFull.includes(loungeNorm))
    ) {
      return true;
    }
  }
  return false;
}

async function searchOfficialLounges(keyword) {
  const url = `https://comm-api.game.naver.com/nng_main/v1/search/${encodeURIComponent(keyword)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.content?.lounge?.loungeList) ? data.content.lounge.loungeList : [];
}

async function main() {
  const games = JSON.parse(fs.readFileSync(GAMES_PATH, "utf8"));
  const skipCategories = new Set(["free-game", "ai-subscription", "ai-tool", "subscription"]);
  let mappedCount = 0;

  for (const g of games) {
    if (g.naver_lounge_id || skipCategories.has(g.category)) continue;

    const queries = [
      ...new Set(
        [g.short_name, g.name?.split(/[:\-·(]/)[0]?.trim()].filter((q) => q && q.length >= 2)
      ),
    ];
    let matched = null;

    for (const q of queries) {
      try {
        const list = await searchOfficialLounges(q);
        const hit = list.find((l) => isConfidentLoungeMatch(g, l));
        if (hit) {
          matched = hit;
          break;
        }
      } catch (err) {
        console.warn(`[Error] ${g.id} (${q}): ${err.message}`);
      }
      await sleep(150);
    }

    if (matched) {
      g.naver_lounge_id = matched.loungeId;
      const loungeHome = `https://game.naver.com/lounge/${matched.loungeId}/home`;
      if (!g.official_url || /gametory\.kr|blog\.naver\.com|couponquest/i.test(g.official_url)) {
        g.official_url = loungeHome;
      }
      if (!g.image && matched.logoImageSquareUrl) {
        g.image = matched.logoImageSquareUrl;
      }
      mappedCount += 1;
      console.log(`[MAPPED] ${g.id} (${g.short_name}) -> ${matched.loungeId} (${matched.loungeName})`);
    } else {
      console.log(`[SKIP] ${g.id} (${g.short_name})`);
    }
    await sleep(120);
  }

  fs.writeFileSync(GAMES_PATH, JSON.stringify(games, null, 2) + "\n", "utf8");
  const totalWithLounge = games.filter((g) => Boolean(g.naver_lounge_id)).length;
  console.log(`\nDone. Newly mapped: ${mappedCount}, Total with naver_lounge_id: ${totalWithLounge} / ${games.length}`);
}

main();
