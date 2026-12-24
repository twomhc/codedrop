import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const COUPONS_PATH = path.join(ROOT, "data/coupons.json");
const GAMES_PATH = path.join(ROOT, "data/games.json");
const TITLE_KO_CACHE_PATH = path.join(ROOT, "data/title-ko-cache.json");
const USER_AGENT = "CodeDropBot/1.0 (+https://codedropkr.com)";

const GAME_NAME_ALIASES = {
  "그레이브야드키퍼": "graveyardkeeper",
  "graveyardkeeper": "graveyardkeeper",
  "던전클로울러": "dungeonclawler",
  "던전크롤러": "dungeonclawler",
  "dungeonclawler": "dungeonclawler",
  "포춘셀러": "fortuneseller",
  "fortuneseller": "fortuneseller",
};

export function loadTitleKoCache() {
  try {
    if (fs.existsSync(TITLE_KO_CACHE_PATH)) {
      return JSON.parse(fs.readFileSync(TITLE_KO_CACHE_PATH, "utf8"));
    }
  } catch {}
  return {};
}

export function saveTitleKoCache(cache) {
  fs.writeFileSync(TITLE_KO_CACHE_PATH, JSON.stringify(cache, null, 2) + "\n", "utf8");
}

function stripTitleDecorations(str) {
  return String(str || "")
    .replace(/^(에픽\s*무료\s*배포|에픽게임즈\s*스토어|에픽게임즈|스팀\s*100%\s*무료\s*DLC|스팀\s*무료\s*배포|스팀)\s*[-–:|]?\s*/gi, "")
    .replace(/\s*(에픽게임즈\s*스토어|에픽게임즈|스팀)\s*무료\s*배포.*$/gi, "")
    .replace(/\s*(무료\s*배포|무료\s*증정|100%\s*할인|free\s*giveaway|giveaway|free)\s*$/gi, "")
    .replace(/\([^)]*\)/g, " ")
    .trim();
}

export function normalizeFreeGameKey(title, titleKoCache = null) {
  const cleaned = stripTitleDecorations(title);
  const compact = cleaned.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
  if (!compact) return "";
  if (GAME_NAME_ALIASES[compact]) return GAME_NAME_ALIASES[compact];
  const cache = titleKoCache || loadTitleKoCache();
  for (const [en, ko] of Object.entries(cache)) {
    const enKey = en.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
    const koKey = String(ko || "").toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
    if (compact === enKey || (koKey && compact === koKey)) {
      return GAME_NAME_ALIASES[enKey] || enKey;
    }
  }
  return compact;
}

function getPromoRefMs(coupon) {
  const exp = coupon?.expires_at ? Date.parse(coupon.expires_at) : NaN;
  if (!Number.isNaN(exp)) return exp;
  const ver = coupon?.verified_at ? Date.parse(coupon.verified_at) : NaN;
  if (!Number.isNaN(ver)) return ver;
  const st = coupon?.starts_at ? Date.parse(coupon.starts_at) : NaN;
  return Number.isNaN(st) ? null : st;
}

function isOfficialFreeEntry(c) {
  const id = String(c?.id || "");
  return (id.startsWith("epic-") && !id.startsWith("epic-games-store-")) || id.startsWith("steam-");
}

export function isSameFreeClaim(a, b, titleKoCache = null) {
  if (!a || !b) return false;
  if (a.game_id !== b.game_id) return false;
  if (a.offer_type !== "free_claim" || b.offer_type !== "free_claim") return false;
  const keyA = normalizeFreeGameKey(a.title_ko || a.title, titleKoCache) || normalizeFreeGameKey(a.title, titleKoCache);
  const keyB = normalizeFreeGameKey(b.title_ko || b.title, titleKoCache) || normalizeFreeGameKey(b.title, titleKoCache);
  if (!keyA || !keyB || keyA !== keyB) return false;

  const msA = getPromoRefMs(a);
  const msB = getPromoRefMs(b);
  if (msA === null || msB === null) return true;
  return Math.abs(msA - msB) <= 7 * 24 * 3600 * 1000;
}

export function dedupeCoupons(coupons) {
  const cache = loadTitleKoCache();
  const result = [];
  for (const item of coupons) {
    const idx = result.findIndex(
      (c) =>
        c.id === item.id ||
        (item.code && c.game_id === item.game_id && c.code === item.code) ||
        isSameFreeClaim(c, item, cache)
    );
    if (idx < 0) {
      result.push(item);
    } else {
      const existing = result[idx];
      const preferIncoming = isOfficialFreeEntry(item) && !isOfficialFreeEntry(existing);
      const base = preferIncoming ? { ...existing, ...item } : { ...item, ...existing };
      if (!base.title_ko) base.title_ko = item.title_ko || existing.title_ko;
      result[idx] = base;
    }
  }
  return result;
}

export function loadGames() {
  return JSON.parse(fs.readFileSync(GAMES_PATH, "utf8"));
}

export function saveGames(games) {
  fs.writeFileSync(GAMES_PATH, JSON.stringify(games, null, 2) + "\n", "utf8");
}

export function loadCoupons() {
  return JSON.parse(fs.readFileSync(COUPONS_PATH, "utf8"));
}

export function saveCoupons(coupons) {
  fs.writeFileSync(COUPONS_PATH, JSON.stringify(coupons, null, 2) + "\n", "utf8");
}

export function expireOldCoupons(coupons, nowMs = Date.now()) {
  let changed = 0;
  for (const c of coupons) {
    if (c.status !== "expired" && c.expires_at) {
      const exp = Date.parse(c.expires_at);
      if (!Number.isNaN(exp) && exp <= nowMs) {
        c.status = "expired";
        changed += 1;
      }
    }
  }
  return changed;
}

export function upsertCoupon(coupons, incoming) {
  const cache = loadTitleKoCache();
  const idx = coupons.findIndex(
    (c) =>
      c.id === incoming.id ||
      (incoming.code && c.game_id === incoming.game_id && c.code === incoming.code) ||
      isSameFreeClaim(c, incoming, cache)
  );
  if (idx >= 0) {
    const existing = coupons[idx];
    const preferIncoming = isOfficialFreeEntry(incoming) || !isOfficialFreeEntry(existing);
    if (preferIncoming) {
      coupons[idx] = {
        ...existing,
        ...incoming,
        id: isOfficialFreeEntry(incoming) ? incoming.id : existing.id,
        title_ko: incoming.title_ko || existing.title_ko,
      };
    } else {
      coupons[idx] = {
        ...incoming,
        ...existing,
        title_ko: existing.title_ko || incoming.title_ko,
      };
    }
    return "updated";
  }
  coupons.unshift(incoming);
  return "added";
}

export async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

export async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/xml, application/rss+xml, text/xml" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.text();
}

function decodeXml(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "i");
  const m = block.match(re);
  return m ? decodeXml(m[1]) : "";
}

export async function fetchYouTubeRssCandidates(channels, keywordsRegex, maxAgeHours = 48) {
  const cutoffMs = Date.now() - maxAgeHours * 3600 * 1000;
  const candidates = [];

  for (const ch of channels) {
    const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`;
    try {
      const xml = await fetchText(url);
      console.log(`[YouTube RSS ${ch.gameId}] HTTP 200 OK`);
      const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];

      for (const entry of entries.slice(0, 10)) {
        const published = extractTag(entry, "published");
        const pubMs = Date.parse(published);
        if (!Number.isNaN(pubMs) && pubMs < cutoffMs) continue;

        const title = extractTag(entry, "title");
        const desc = extractTag(entry, "media:description");
        const linkMatch = entry.match(/<link[^>]+href="([^"]+)"/i);
        const link = linkMatch ? linkMatch[1] : url;

        if (keywordsRegex.test(`${title}\n${desc}`)) {
          candidates.push({
            source: `youtube:${ch.gameId}`,
            game_id: ch.gameId,
            title,
            body: desc.slice(0, 800),
            url: link,
            published_at: published,
          });
        }
      }
    } catch (err) {
      console.warn(`[YouTube RSS ${ch.gameId}] failed: ${err.message}`);
    }
  }
  return candidates;
}

export async function fetchRssNewsCandidates(feeds, keywordsRegex, maxAgeHours = 72) {
  const cutoffMs = Date.now() - maxAgeHours * 3600 * 1000;
  const candidates = [];

  for (const feed of feeds) {
    try {
      const xml = await fetchText(feed.url);
      console.log(`[RSS ${feed.name}] HTTP 200 OK`);
      const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];

      for (const item of items.slice(0, 20)) {
        const pubDate = extractTag(item, "pubDate");
        const pubMs = Date.parse(pubDate);
        if (!Number.isNaN(pubMs) && pubMs < cutoffMs) continue;

        const title = extractTag(item, "title");
        const desc = extractTag(item, "description");
        const link = extractTag(item, "link");

        if (keywordsRegex.test(`${title}\n${desc}`)) {
          candidates.push({
            source: feed.name,
            title,
            body: desc.slice(0, 600),
            url: link,
            published_at: pubDate,
          });
        }
      }
    } catch (err) {
      console.warn(`[RSS ${feed.name}] failed: ${err.message}`);
    }
  }
  return candidates;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function callGeminiJson(prompt, { retries = 2, timeoutMs = 25000, temperature = 0.1 } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 503 || res.status === 429) {
        const errBody = await res.text().catch(() => "");
        lastErr = new Error(`Gemini HTTP ${res.status}: ${errBody.slice(0, 200)}`);
        if (attempt < retries) {
          const waitMs = 1500 * (attempt + 1);
          console.warn(`[Gemini retry ${attempt + 1}/${retries}] HTTP ${res.status}, waiting ${waitMs}ms...`);
          await sleep(waitMs);
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`Gemini HTTP ${res.status}: ${errBody.slice(0, 300)}`);
      }
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      return JSON.parse(rawText);
    } catch (err) {
      lastErr = err;
      if (attempt < retries && /503|429|timeout/i.test(String(err?.message || ""))) {
        const waitMs = 1500 * (attempt + 1);
        console.warn(`[Gemini retry ${attempt + 1}/${retries}] ${err.message}, waiting ${waitMs}ms...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function resolveTitleKo(rawTitle, cache = null) {
  const clean = stripTitleDecorations(rawTitle);
  if (!clean) return null;
  if (/[가-힣]/.test(clean)) return clean;

  const store = cache || loadTitleKoCache();
  if (store[clean]) return store[clean];

  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const parsed = await callGeminiJson(
      `다음 PC/콘솔 게임명의 한국 게이머들이 통용하는 한글 제목을 JSON {"title_ko": "..."} 형식으로만 답해. 번역하기 애매한 고유명사면 자연스러운 한글 음차(예: Graveyard Keeper -> 그레이브야드 키퍼)로 작성해.\n게임명: ${clean}`,
      { retries: 1, timeoutMs: 12000, temperature: 0.1 }
    );
    const ko = String(parsed?.title_ko || "").trim();
    if (ko && /[가-힣]/.test(ko)) {
      store[clean] = ko;
      saveTitleKoCache(store);
      return ko;
    }
  } catch (err) {
    console.warn(`[resolveTitleKo] failed for "${clean}": ${err.message}`);
  }
  return null;
}

export async function discoverAndExtractWithGemini(candidates, games, { isFlash = false } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.log("GEMINI_API_KEY not set; skipping AI code extraction & auto-discovery.");
    return { newGames: [], coupons: [] };
  }
  if (!candidates.length) return { newGames: [], coupons: [] };

  const validGames = games.map((g) => ({ id: g.id, name: g.short_name, category: g.category }));
  const prompt = `다음 공식 채널/뉴스 RSS 항목에서 실제 확인된 게임 리딤코드나 무료 배포 정보를 추출해 줘.
추측하거나 가짜 코드를 만들지 말고, 본문에 명확한 코드나 무료 배포 사실이 있을 때만 추출해.

[기존 등록 게임 목록]
${JSON.stringify(validGames)}

만약 위 목록에 없는 신규/중소/국내 모바일 게임의 유효한 쿠폰 소식이 있다면, new_games 배열에 해당 게임의 가이드 정보도 함께 생성해 줘(category는 "mobile-game", "pc-game", "free-game" 중 택1).

반환 JSON 스키마(객체):
{
  "new_games": [
    {
      "id": "kebab-case-id",
      "slug": "kebab-case-id",
      "entity_type": "game",
      "category": "mobile-game",
      "platforms": ["iOS", "Android"],
      "name": "정식 게임명",
      "short_name": "짧은 게임명",
      "seo_keywords": ["게임명 쿠폰", "게임명 리딤코드", "게임명 쿠폰번호"],
      "developer": "개발사/퍼블리셔",
      "official_url": "공식 사이트 URL",
      "redeem_url": "웹 쿠폰 URL 또는 null",
      "redeem_url_template": null,
      "summary": "한 줄 요약",
      "description": "게임 및 쿠폰 배포 소개 2문장",
      "reward_table": [{"item": "주요 재화", "typical_amount": "수량", "usage": "용도"}],
      "redeem_steps": ["1단계", "2단계", "3단계"],
      "faqs": [{"q": "자주 묻는 질문", "a": "답변"}]
    }
  ],
  "coupons": [
    {
      "game_id": "기존 또는 new_games에 추가한 id",
      "code": "리딤코드 (무료 배포 링크면 null)",
      "title": "짧은 한국어 제목",
      "reward_summary": "보상 요약 (한국어)",
      "expires_at": "ISO 8601 +09:00 형식 또는 null",
      "is_flash": ${isFlash ? "true" : "false"},
      "note": "사용 조건 한 줄 요약",
      "source_url": "원본 URL"
    }
  ]
}

항목 목록:
${JSON.stringify(candidates.slice(0, 12))}`;

  try {
    const parsed = await callGeminiJson(prompt, { retries: 2, timeoutMs: 25000, temperature: 0.1 });
    if (!parsed) return { newGames: [], coupons: [] };

    const validCategories = new Set(["mobile-game", "pc-game", "free-game"]);
    const existingIds = new Set(games.map((g) => g.id));
    const nowIso = new Date().toISOString();

    const newGames = [];
    for (const g of Array.isArray(parsed?.new_games) ? parsed.new_games : []) {
      if (
        g &&
        g.id &&
        !existingIds.has(g.id) &&
        validCategories.has(g.category) &&
        g.name &&
        g.short_name &&
        Array.isArray(g.seo_keywords) &&
        g.seo_keywords.length > 0 &&
        Array.isArray(g.redeem_steps) &&
        g.redeem_steps.length > 0 &&
        Array.isArray(g.faqs) &&
        g.faqs.length > 0
      ) {
        const sanitized = {
          id: String(g.id).toLowerCase().replace(/[^a-z0-9-]/g, ""),
          slug: String(g.slug || g.id).toLowerCase().replace(/[^a-z0-9-]/g, ""),
          entity_type: g.entity_type || "game",
          category: g.category,
          platforms: Array.isArray(g.platforms) && g.platforms.length ? g.platforms : ["iOS", "Android"],
          name: String(g.name).trim(),
          short_name: String(g.short_name).trim(),
          seo_keywords: g.seo_keywords.map((k) => String(k).trim()).filter(Boolean),
          developer: String(g.developer || "Official").trim(),
          official_url: g.official_url || "https://codedrop.pages.dev",
          redeem_url: g.redeem_url || null,
          redeem_url_template: g.redeem_url_template || null,
          summary: String(g.summary || `${g.short_name} 공식 쿠폰 및 입력 가이드입니다.`).trim(),
          description: String(g.description || `${g.name}의 최신 쿠폰 번호와 입력 방법을 안내합니다.`).trim(),
          reward_table: Array.isArray(g.reward_table) ? g.reward_table : [],
          redeem_steps: g.redeem_steps.map((s) => String(s).trim()),
          faqs: g.faqs.filter((f) => f?.q && f?.a),
          updated_at: nowIso,
        };
        existingIds.add(sanitized.id);
        newGames.push(sanitized);
      }
    }

    const combinedMap = new Map([...games, ...newGames].map((g) => [g.id, g]));
    const coupons = (Array.isArray(parsed?.coupons) ? parsed.coupons : [])
      .filter((item) => item && combinedMap.has(item.game_id) && item.title && item.reward_summary)
      .map((item) => {
        const game = combinedMap.get(item.game_id);
        const safeCode = item.code ? String(item.code).trim() : null;
        return {
          id: `${item.game_id}-${safeCode ? safeCode.toLowerCase() : Date.now()}`,
          game_id: item.game_id,
          category: game.category,
          code: safeCode,
          offer_type: safeCode ? "redeem_code" : "free_claim",
          title: String(item.title).trim(),
          reward_summary: String(item.reward_summary).trim(),
          note: item.note ? String(item.note).trim() : "",
          starts_at: nowIso,
          expires_at: item.expires_at && !Number.isNaN(Date.parse(item.expires_at)) ? item.expires_at : null,
          is_flash: Boolean(item.is_flash ?? isFlash),
          status: "active",
          source_track: isFlash ? "flash_watcher" : "regular_scan",
          source_url: item.source_url || game.official_url,
          verified_at: nowIso,
        };
      });

    return { newGames, coupons };
  } catch (err) {
    console.warn(`[Gemini extraction] failed: ${err.message}`);
    return { newGames: [], coupons: [] };
  }
}

export async function extractCouponsWithGemini(candidates, games, opts = {}) {
  const { coupons } = await discoverAndExtractWithGemini(candidates, games, opts);
  return coupons;
}

export async function syncEpicFreeGames(coupons, nowMs = Date.now()) {
  const url =
    "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=ko&country=KR&allowCountries=KR";
  const payload = await fetchJson(url);
  const elements = payload?.data?.Catalog?.searchStore?.elements || [];

  const activeEpicIds = new Set();
  const syncedTitles = [];

  for (const el of elements) {
    const groups = el?.promotions?.promotionalOffers || [];
    let activeOffer = null;

    for (const group of groups) {
      for (const offer of group.promotionalOffers || []) {
        const discountPct = offer?.discountSetting?.discountPercentage;
        const startMs = Date.parse(offer.startDate);
        const endMs = Date.parse(offer.endDate);
        if (discountPct === 0 && startMs <= nowMs && endMs > nowMs) {
          activeOffer = offer;
          break;
        }
      }
      if (activeOffer) break;
    }

    if (!activeOffer) continue;

    const slug =
      el?.catalogNs?.mappings?.[0]?.pageSlug ||
      el?.productSlug ||
      el?.urlSlug ||
      "";
    const cleanSlug = slug.replace(/\/home$/, "");
    const claimUrl = cleanSlug
      ? `https://store.epicgames.com/ko/p/${cleanSlug}`
      : "https://store.epicgames.com/ko/free-games";

    const startMs = Date.parse(activeOffer.startDate);
    const endMs = Date.parse(activeOffer.endDate);
    const isMystery24h = endMs - startMs <= 36 * 3600 * 1000;
    const rawOrigNum = el?.price?.totalPrice?.originalPrice;
    const rawOrigFmt = el?.price?.totalPrice?.fmtPrice?.originalPrice;
    const hasValidOrig =
      Number(rawOrigNum) > 0 &&
      rawOrigFmt &&
      !/^(0|₩0|0원)$/i.test(String(rawOrigFmt).trim());
    const rewardSummary = hasValidOrig
      ? `PC 본편 무료 영구 소장 (정가 ${rawOrigFmt} → ₩0)`
      : "PC 본편 무료 영구 소장 (기간 한정 ₩0)";
    const id = `epic-${(cleanSlug || el.id).replace(/[^a-z0-9-]/gi, "").toLowerCase()}-${activeOffer.endDate.slice(0, 10)}`;
    const titleKo = await resolveTitleKo(el.title);

    activeEpicIds.add(id);
    syncedTitles.push({ title: el.title, titleKo, endDate: activeOffer.endDate, claimUrl });

    upsertCoupon(coupons, {
      id,
      game_id: "epic-games-store",
      category: "free-game",
      code: null,
      offer_type: "free_claim",
      title: `에픽 무료 배포 - ${el.title}`,
      ...(titleKo ? { title_ko: titleKo } : {}),
      reward_summary: rewardSummary,
      note: isMystery24h
        ? "홀리데이 24시간 한정 무료 배포 · 마감 전 수령 필수"
        : "에픽 계정 로그인 후 '받기' → '주문하기' 완료 시 영구 소장",
      starts_at: activeOffer.startDate,
      expires_at: activeOffer.endDate,
      is_flash: isMystery24h,
      status: "active",
      claim_url: claimUrl,
      source_track: "regular_scan",
      source_url: "https://store.epicgames.com/ko/free-games",
      verified_at: new Date(nowMs).toISOString(),
    });
  }

  for (const c of coupons) {
    if (c.game_id === "epic-games-store" && c.status === "active" && !activeEpicIds.has(c.id)) {
      c.status = "expired";
    }
  }

  return syncedTitles;
}

export async function syncSteamFreeGames(coupons, nowMs = Date.now()) {
  const searchUrl =
    "https://store.steampowered.com/search/results/?query&maxprice=free&specials=1&cc=KR&l=koreana&json=1";
  const searchPayload = await fetchJson(searchUrl);
  const items = (searchPayload?.items || []).slice(0, 10);

  const activeSteamIds = new Set();
  const syncedTitles = [];

  for (const item of items) {
    const appMatch = String(item.logo || "").match(/\/steam\/apps\/(\d+)\//i);
    if (!appMatch) continue;
    const appId = appMatch[1];

    try {
      const detailUrl = `https://store.steampowered.com/api/appdetails?appids=${appId}&cc=kr&l=korean&filters=price_overview,basic`;
      const detailPayload = await fetchJson(detailUrl);
      const data = detailPayload?.[appId]?.data;
      if (!data || data?.price_overview?.discount_percent !== 100) continue;

      const isDlc = data.type === "dlc";
      const origFmt = data.price_overview.initial_formatted || "유료";
      const id = `steam-${appId}`;
      const claimUrl = `https://store.steampowered.com/app/${appId}/`;
      const titleKo = await resolveTitleKo(data.name);

      activeSteamIds.add(id);
      syncedTitles.push({ title: data.name, titleKo, type: data.type, origFmt, claimUrl });

      upsertCoupon(coupons, {
        id,
        game_id: "steam-free-games",
        category: "free-game",
        code: null,
        offer_type: "free_claim",
        title: isDlc ? `스팀 100% 무료 DLC - ${data.name}` : `스팀 무료 배포 - ${data.name}`,
        ...(titleKo ? { title_ko: titleKo } : {}),
        reward_summary: `100% 할인 영구 소장 (정가 ${origFmt} → ₩0)`,
        note: isDlc
          ? "스팀 본편 보유 시 '계정에 추가'로 무료 영구 소장"
          : "스팀 로그인 후 '계정에 추가' 클릭 시 영구 소장",
        starts_at: new Date(nowMs).toISOString(),
        expires_at: null,
        is_flash: false,
        status: "active",
        claim_url: claimUrl,
        source_track: "regular_scan",
        source_url: claimUrl,
        verified_at: new Date(nowMs).toISOString(),
      });
    } catch (err) {
      console.warn(`[Steam app ${appId}] skipped: ${err.message}`);
    }
  }

  for (const c of coupons) {
    if (c.game_id === "steam-free-games" && c.status === "active" && !activeSteamIds.has(c.id)) {
      c.status = "expired";
    }
  }

  return syncedTitles;
}
