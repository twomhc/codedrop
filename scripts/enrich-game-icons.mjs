import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const GAMES_PATH = path.join(ROOT, "data/games.json");

const DOMAIN_ICONS = {
  "epic-games-store": "https://www.google.com/s2/favicons?domain=store.epicgames.com&sz=128",
  "steam-free-games": "https://www.google.com/s2/favicons?domain=store.steampowered.com&sz=128",
  "chatgpt": "https://www.google.com/s2/favicons?domain=chatgpt.com&sz=128",
  "claude": "https://www.google.com/s2/favicons?domain=claude.ai&sz=128",
  "perplexity": "https://www.google.com/s2/favicons?domain=perplexity.ai&sz=128",
  "ai-coding": "https://www.google.com/s2/favicons?domain=cursor.com&sz=128",
  "youtube-premium": "https://www.google.com/s2/favicons?domain=youtube.com&sz=128",
  "ott-deals": "https://www.google.com/s2/favicons?domain=netflix.com&sz=128",
  "lost-ark": "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1599340/header.jpg",
  "battlegrounds": "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/578080/header.jpg",
  "maplestory": "https://www.google.com/s2/favicons?domain=maplestory.nexon.com&sz=128",
  "mabinogi-heroes": "https://www.google.com/s2/favicons?domain=heroes.nexon.com&sz=128",
};

const SEARCH_ALIASES = {
  "genshin-impact": "원신",
  "honkai-star-rail": "붕괴: 스타레일",
  "zenless-zone-zero": "젠레스 존 제로",
  "wuthering-waves": "명조: 워더링 웨이브",
  "nikke": "승리의 여신: 니케",
  "blue-archive": "블루 아카이브",
  "girls-frontline-2": "소녀전선2: 망명",
  "brown-dust-2": "브라운더스트2",
  "reverse-1999": "리버스: 1999",
  "cookie-run-kingdom": "쿠키런: 킹덤",
  "solo-leveling-arise": "나 혼자만 레벨업: 어라이즈",
  "afk-journey": "AFK: 새로운 여정",
  "the-war-of-genesis-mobile": "창세기전 모바일",
  "com2us-pro-baseball-v26": "컴투스프로야구V",
  "lineage-m": "리니지M",
  "odin-valhalla-rising": "오딘: 발할라 라이징",
  "dnf-mobile": "던전앤파이터 모바일",
  "seven-knights-rebirth": "세븐나이츠 리버스",
  "mabinogi-mobile": "마비노기 모바일",
  "epic-seven": "에픽세븐",
  "trickcal-revive": "트릭컬 리바이브",
  "whiteout-survival": "화이트아웃 서바이벌",
  "summoners-war": "서머너즈 워",
  "night-crows": "나이트 크로우",
  "lord-nine": "로드나인",
  "fc-mobile": "FC 모바일",
};

async function fetchItunesIcon(term, country = "kr") {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=software&country=${country}&limit=3`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const data = await res.json();
  const results = data.results || [];
  const gameItem =
    results.find((r) => r.primaryGenreId === 6014 || r.primaryGenreName === "Games" || (r.genres || []).includes("Games")) ||
    null;
  if (!gameItem) return null;
  return {
    icon: gameItem.artworkUrl512 || gameItem.artworkUrl100 || null,
    banner: (gameItem.screenshotUrls && gameItem.screenshotUrls[0]) || null,
    matchedName: gameItem.trackName,
  };
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const current = items[idx++];
      await worker(current);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, next));
}

async function main() {
  const games = JSON.parse(fs.readFileSync(GAMES_PATH, "utf8"));
  let updated = 0;

  await runPool(games, 6, async (game) => {
    try {
      if (game.image) return;

      if (DOMAIN_ICONS[game.id]) {
        game.image = DOMAIN_ICONS[game.id];
        updated += 1;
        return;
      }

      const terms = [
        SEARCH_ALIASES[game.id],
        game.short_name,
        game.name,
      ].filter(Boolean);

      for (const term of terms) {
        try {
          const hit = await fetchItunesIcon(term, "kr") || await fetchItunesIcon(term, "us");
          if (hit?.icon) {
            game.image = hit.icon;
            if (hit.banner && !game.banner) game.banner = hit.banner;
            updated += 1;
            console.log(`[OK] ${game.id} -> ${hit.matchedName}`);
            return;
          }
        } catch {
          // ignore transient errors
        }
      }
      console.log(`[MISS] ${game.id} (${game.short_name})`);
    } catch (err) {
      console.warn(`[WARN] ${game?.id || "unknown"} skipped: ${err?.message || err}`);
    }
  });

  if (updated > 0) {
    fs.writeFileSync(GAMES_PATH, JSON.stringify(games, null, 2) + "\n", "utf8");
  }
  console.log(`Done. Updated ${updated} / ${games.length} games.`);
}

main();
