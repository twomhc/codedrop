import {
  discoverAndExtractWithGemini,
  expireOldCoupons,
  fetchRssNewsCandidates,
  loadCoupons,
  loadGames,
  saveCoupons,
  saveGames,
  syncEpicFreeGames,
  syncSteamFreeGames,
  upsertCoupon,
} from "./lib/coupon-sync.mjs";

const REGULAR_RSS_FEEDS = [
  {
    name: "Google News - 게임 리딤코드·쿠폰",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent("게임 리딤코드 OR 쿠폰번호")}&hl=ko&gl=KR&ceid=KR:ko`,
  },
  {
    name: "Google News - 신작·모바일 게임 쿠폰",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent("모바일 게임 쿠폰 OR 신작 쿠폰")}&hl=ko&gl=KR&ceid=KR:ko`,
  },
  {
    name: "Google News - 무료 배포",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent("에픽게임즈 OR 스팀 무료 배포")}&hl=ko&gl=KR&ceid=KR:ko`,
  },
  {
    name: "Steam Official News RSS",
    url: "https://store.steampowered.com/feeds/news.xml",
  },
];

const CODE_KEYWORDS = /\b(redeem|code|codes|free|100%|giveaway)\b|쿠폰|리딤|교환\s*코드|무료\s*배포/i;

async function main() {
  const games = loadGames();
  const coupons = loadCoupons();
  const nowMs = Date.now();

  const expiredCount = expireOldCoupons(coupons, nowMs);

  try {
    const epicItems = await syncEpicFreeGames(coupons, nowMs);
    console.log(`[Epic Free Games] synced ${epicItems.length} active promotion(s):`);
    for (const item of epicItems) {
      console.log(`  - ${item.title} (until ${item.endDate}) -> ${item.claimUrl}`);
    }
  } catch (err) {
    console.error(`[Epic Free Games] fetch failed: ${err.message}`);
  }

  try {
    const steamItems = await syncSteamFreeGames(coupons, nowMs);
    console.log(`[Steam Free Games] synced ${steamItems.length} active 100% off item(s):`);
    for (const item of steamItems) {
      console.log(`  - ${item.title} (${item.type}, ${item.origFmt}) -> ${item.claimUrl}`);
    }
  } catch (err) {
    console.error(`[Steam Free Games] fetch failed: ${err.message}`);
  }

  const candidates = await fetchRssNewsCandidates(REGULAR_RSS_FEEDS, CODE_KEYWORDS, 72);
  console.log(`[Regular RSS Scan] found ${candidates.length} candidate item(s).`);

  const { newGames, coupons: extracted } = await discoverAndExtractWithGemini(candidates, games, {
    isFlash: false,
  });

  if (newGames.length > 0) {
    games.push(...newGames);
    saveGames(games);
    for (const g of newGames) {
      console.log(`[Auto-Discovery] added new game guide: ${g.id} (${g.name})`);
    }
  }

  for (const item of extracted) {
    const action = upsertCoupon(coupons, item);
    console.log(`[AI Extract] ${action}: ${item.game_id} / ${item.code || item.title}`);
  }

  saveCoupons(coupons);
  console.log(`Done. Expired updated: ${expiredCount}, Total games: ${games.length}, Total coupons: ${coupons.length}`);
}

main();
