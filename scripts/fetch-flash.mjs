import {
  dedupeCoupons,
  expireOldCoupons,
  extractCouponsWithGemini,
  fetchYouTubeRssCandidates,
  loadCoupons,
  loadGames,
  saveCoupons,
  syncEpicFreeGames,
  upsertCoupon,
} from "./lib/coupon-sync.mjs";

const OFFICIAL_YOUTUBE_CHANNELS = [
  { gameId: "genshin-impact", channelId: "UCcum1rCJ5GJeQ_xv0xrohqg" },
  { gameId: "honkai-star-rail", channelId: "UCH33CJMcI0XZUpIhWRHiUuw" },
  { gameId: "zenless-zone-zero", channelId: "UCmry1hfaRHI_iTfxUMhC8mA" },
  { gameId: "wuthering-waves", channelId: "UCKuq0c-RXYaulECSuu5hFug" },
];

const FLASH_KEYWORDS = /\b(livestream|special program|redeem|code|codes|preview)\b|특별\s*방송|프리뷰|리딤|교환\s*코드|쿠폰/i;

async function main() {
  const games = loadGames();
  const coupons = loadCoupons();
  const nowMs = Date.now();

  const expiredCount = expireOldCoupons(coupons, nowMs);

  // 에픽 24시간 미스터리 게임 교체 시 즉각 반영
  try {
    const epicItems = await syncEpicFreeGames(coupons, nowMs);
    console.log(`[Flash Epic Check] active: ${epicItems.length}`);
  } catch (err) {
    console.warn(`[Flash Epic Check] skipped: ${err.message}`);
  }

  // 공식 유튜브 채널 RSS 최근 48시간 내 특별방송/리딤코드 영상 감지
  const candidates = await fetchYouTubeRssCandidates(OFFICIAL_YOUTUBE_CHANNELS, FLASH_KEYWORDS, 48);
  console.log(`[Flash YouTube Watcher] found ${candidates.length} candidate video(s).`);

  const extracted = await extractCouponsWithGemini(candidates, games, { isFlash: true });
  for (const item of extracted) {
    const action = upsertCoupon(coupons, item);
    console.log(`[Flash AI Extract] ${action}: ${item.game_id} / ${item.code || item.title}`);
  }

  const dedupedCoupons = dedupeCoupons(coupons);
  saveCoupons(dedupedCoupons);
  console.log(`Flash watcher complete. Expired updated: ${expiredCount}, Total coupons: ${dedupedCoupons.length}`);
}

main();
