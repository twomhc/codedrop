import {
  auditActiveCouponsAgainstRadar,
  backfillNaverLoungeIds,
  DEFAULT_RADAR_SOURCES,
  dedupeCoupons,
  discoverAndExtractWithGemini,
  enrichRssCandidatesWithArticleText,
  expireOldCoupons,
  extractCouponsFromRadarPages,
  fetchCouponRadarPages,
  fetchNaverLoungeCandidates,
  fetchNaverLoungeDiscoveryFeeds,
  fetchRssNewsCandidates,
  fetchStoveCandidates,
  loadCoupons,
  loadGameCandidates,
  loadGames,
  saveCoupons,
  saveGameCandidates,
  saveGames,
  syncEpicFreeGames,
  syncSteamFreeGames,
  upsertCoupon,
} from "./lib/coupon-sync.mjs";

const CODE_KEYWORDS = /\b(redeem|code|codes|coupon|coupons|free|100%|giveaway)\b|쿠폰|리딤|교환\s*코드|무료\s*배포/i;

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
    name: "Google News - 네이버 게임 라운지 쿠폰",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent("site:game.naver.com (쿠폰 OR 리딤코드 OR 교환코드)")}&hl=ko&gl=KR&ceid=KR:ko`,
  },
  {
    name: "Google News - 개발자노트·생방송·쇼케이스 쿠폰",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent('("개발자 노트" OR "생방송" OR "라이브" OR "쇼케이스") (쿠폰 OR 리딤코드 OR 교환코드)')}&hl=ko&gl=KR&ceid=KR:ko`,
  },
  {
    name: "Google News - 국내 게임 매체·커뮤니티 쿠폰",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent("(쿠폰 OR 교환코드 OR 리딤) (인벤 OR 루리웹 OR 디스이즈게임 OR 게임조선)")}&hl=ko&gl=KR&ceid=KR:ko`,
  },
  {
    name: "Google News (EN) - Global Redeem & Coupon Codes",
    url: `https://news.google.com/rss/search?q=${encodeURIComponent('("redeem code" OR "redeem codes" OR "coupon code") (mobile OR RPG OR gacha)')}&hl=en-US&gl=US&ceid=US:en`,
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

async function main() {
  const games = loadGames();
  const gameCandidates = loadGameCandidates();
  const coupons = loadCoupons();
  const nowMs = Date.now();
  const addedGamesLog = [];
  const addedCandidatesLog = [];
  const addedCouponsLog = [];

  const getAllKnownGames = () => [...games, ...gameCandidates];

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

  const mergeDiscovery = (sourceLabel, newGames, extractedCoupons) => {
    const acceptedGameIds = new Set();
    for (const item of extractedCoupons) {
      const action = upsertCoupon(coupons, item);
      console.log(`[${sourceLabel} Upsert] ${action}: ${item.game_id} / ${item.code || item.title}`);
      if (action === "added" || action === "updated" || action === "unchanged") {
        acceptedGameIds.add(item.game_id);
      }
      if (action === "added") {
        addedCouponsLog.push(`${item.game_id}: ${item.code || item.title}`);
      }
    }

    let gamesChanged = false;
    let candidatesChanged = false;
    const existingGameIds = new Set(games.map((g) => g.id));
    const existingCandidateIds = new Set(gameCandidates.map((g) => g.id));

    // 후보 목록(game-candidates.json)에 있던 게임이 공식 쿠폰을 처음 확보하면 정식 games.json으로 승격
    for (const gid of acceptedGameIds) {
      if (existingGameIds.has(gid)) continue;
      const candIdx = gameCandidates.findIndex((g) => g.id === gid);
      if (candIdx >= 0) {
        const [promoted] = gameCandidates.splice(candIdx, 1);
        existingCandidateIds.delete(promoted.id);
        games.push(promoted);
        existingGameIds.add(promoted.id);
        gamesChanged = true;
        candidatesChanged = true;
        addedGamesLog.push(`${promoted.id} (${promoted.name})`);
        console.log(`[Auto-Promote:${sourceLabel}] promoted candidate to games.json: ${promoted.id} (${promoted.name})`);
      }
    }

    // 신규 발견 게임: 유효 쿠폰이 확보된 경우만 정식 games.json에 추가, 쿠폰 0건이면 후보 파일로 분리
    for (const g of newGames) {
      if (existingGameIds.has(g.id)) continue;
      if (acceptedGameIds.has(g.id)) {
        const candIdx = gameCandidates.findIndex((c) => c.id === g.id);
        if (candIdx >= 0) {
          gameCandidates.splice(candIdx, 1);
          existingCandidateIds.delete(g.id);
          candidatesChanged = true;
        }
        existingGameIds.add(g.id);
        games.push(g);
        gamesChanged = true;
        addedGamesLog.push(`${g.id} (${g.name})`);
        console.log(`[Auto-Discovery:${sourceLabel}] added new game guide: ${g.id} (${g.name})`);
      } else if (!existingCandidateIds.has(g.id)) {
        existingCandidateIds.add(g.id);
        gameCandidates.push(g);
        candidatesChanged = true;
        addedCandidatesLog.push(`${g.id} (${g.name})`);
        console.log(`[Candidate:${sourceLabel}] queued 0-coupon game candidate: ${g.id} (${g.name})`);
      }
    }

    if (gamesChanged) saveGames(games);
    if (candidatesChanged) saveGameCandidates(gameCandidates);
  };

  // Pass 1: 공식 네이버 게임 라운지 공지·이벤트 직접 수집 (정식 + 후보 게임 모두 감시)
  try {
    const knownGames = getAllKnownGames();
    const loungeCandidates = await fetchNaverLoungeCandidates(knownGames, {
      maxAgeHours: 168,
      perLoungeLimit: 30,
      delayMs: 300,
      maxChars: 4000,
    });
    if (loungeCandidates.length > 0) {
      const { newGames, coupons: loungeCoupons } = await discoverAndExtractWithGemini(
        loungeCandidates,
        knownGames,
        { isFlash: false, batchSize: 15, maxCandidates: 0 }
      );
      if (loungeCoupons.length === 0) {
        console.log(`[Naver Lounge] 0 coupons extracted from ${loungeCandidates.length} candidate(s):`);
        for (const [idx, c] of loungeCandidates.entries()) {
          console.log(`  ${idx + 1}. [${c.lounge_id}] ${c.title} (${(c.articleText || "").length} chars)`);
        }
      }
      mergeDiscovery("NaverLounge", newGames, loungeCoupons);
    }
  } catch (err) {
    console.warn(`[Naver Lounge] skipped: ${err.message}`);
  }

  // Pass 1.5: 네이버 게임 라운지 통합 키워드 자동 발굴 (미등록 신작·중소 게임 포함)
  try {
    const knownGames = getAllKnownGames();
    const discoveryCandidates = await fetchNaverLoungeDiscoveryFeeds(knownGames, {
      maxAgeHours: 72,
      delayMs: 250,
      maxChars: 4000,
      maxFeeds: 20,
    });
    if (discoveryCandidates.length > 0) {
      const { newGames, coupons: discCoupons } = await discoverAndExtractWithGemini(
        discoveryCandidates,
        knownGames,
        { isFlash: false, batchSize: 10, maxCandidates: 20 }
      );
      mergeDiscovery("NaverDiscovery", newGames, discCoupons);
    }
  } catch (err) {
    console.warn(`[Naver Discovery] skipped: ${err.message}`);
  }

  // Pass 1.8: STOVE 공식 커뮤니티 수집 (stove_id 등록 정식 + 후보 게임 대상)
  try {
    const knownGames = getAllKnownGames();
    const stoveCandidates = await fetchStoveCandidates(knownGames, {
      maxAgeHours: 168,
      delayMs: 300,
      maxChars: 4000,
    });
    if (stoveCandidates.length > 0) {
      const { newGames, coupons: stoveCoupons } = await discoverAndExtractWithGemini(
        stoveCandidates,
        knownGames,
        { isFlash: false, batchSize: 10, maxCandidates: 15 }
      );
      mergeDiscovery("STOVE", newGames, stoveCoupons);
    }
  } catch (err) {
    console.warn(`[STOVE] skipped: ${err.message}`);
  }

  // Pass 2: RSS 스캔 + 상위 후보 원문 텍스트 보강 + Gemini 추출 (신규 게임 및 라운지 URL 발견 포함)
  const candidates = await fetchRssNewsCandidates(REGULAR_RSS_FEEDS, CODE_KEYWORDS, 168);
  console.log(`[Regular RSS Scan] found ${candidates.length} deduplicated candidate item(s):`);
  for (const [i, c] of candidates.slice(0, 30).entries()) {
    console.log(`  ${i + 1}. [${c.source}] ${c.title}`);
  }

  await enrichRssCandidatesWithArticleText(candidates, { maxCount: 10, timeoutMs: 5000, maxChars: 2000 });

  const { newGames, coupons: extracted } = await discoverAndExtractWithGemini(candidates, getAllKnownGames(), {
    isFlash: false,
  });
  mergeDiscovery("RSS", newGames, extracted);

  // Pass 3: 보조 쿠폰 레이더 (gametory.kr, couponquest.net — 미등록 게임 후보 발견 전용, 2차 사이트 쿠폰은 직접 등록하지 않음)
  try {
    const radarPages = await fetchCouponRadarPages(DEFAULT_RADAR_SOURCES, {
      perSiteLimit: 10,
      delayMs: 1500,
      timeoutMs: 8000,
      maxChars: 4000,
    });
    const radarResult = await extractCouponsFromRadarPages(radarPages, getAllKnownGames(), {
      isFlash: false,
      batchSize: 5,
    });
    mergeDiscovery("Radar", radarResult.newGames, []);
    if (radarResult.coupons.length > 0) {
      console.log(`[Radar] discovery-only mode: skipped ${radarResult.coupons.length} secondary-source coupon(s).`);
    }
  } catch (err) {
    console.warn(`[Radar] skipped: ${err.message}`);
  }

  const dedupedCoupons = dedupeCoupons(coupons);
  saveCoupons(dedupedCoupons);
  auditActiveCouponsAgainstRadar(dedupedCoupons, "data/radar-cache.json", nowMs);

  if (backfillNaverLoungeIds(games, dedupedCoupons)) {
    saveGames(games);
    console.log("[Naver Lounge] backfilled naver_lounge_id on games.json");
  }
  if (backfillNaverLoungeIds(gameCandidates, dedupedCoupons)) {
    saveGameCandidates(gameCandidates);
    console.log("[Naver Lounge] backfilled naver_lounge_id on game-candidates.json");
  }

  if (addedGamesLog.length > 0) {
    console.log(`[Summary] newly added/promoted games (${addedGamesLog.length}): ${addedGamesLog.join(", ")}`);
  }
  if (addedCandidatesLog.length > 0) {
    console.log(`[Summary] newly queued candidates (${addedCandidatesLog.length}): ${addedCandidatesLog.join(", ")}`);
  }
  if (addedCouponsLog.length > 0) {
    console.log(`[Summary] newly added coupons (${addedCouponsLog.length}): ${addedCouponsLog.join(" | ")}`);
  }
  console.log(
    `Done. Expired updated: ${expiredCount}, Added games: ${addedGamesLog.length}, Added candidates: ${addedCandidatesLog.length}, Added coupons: ${addedCouponsLog.length}, Total games: ${games.length}, Total candidates: ${gameCandidates.length}, Total coupons: ${dedupedCoupons.length}`
  );
}

main();
