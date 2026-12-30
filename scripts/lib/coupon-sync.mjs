import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const COUPONS_PATH = path.join(ROOT, "data/coupons.json");
const GAMES_PATH = path.join(ROOT, "data/games.json");
const GAME_CANDIDATES_PATH = path.join(ROOT, "data/game-candidates.json");
const TITLE_KO_CACHE_PATH = path.join(ROOT, "data/title-ko-cache.json");
const RADAR_CACHE_PATH = path.join(ROOT, "data/radar-cache.json");
const USER_AGENT = "CodeDropBot/1.0 (+https://codedropkr.com)";

const GAME_NAME_ALIASES = {
  "그레이브야드키퍼": "graveyardkeeper",
  "graveyardkeeper": "graveyardkeeper",
  "던전클로울러": "dungeonclawler",
  "던전크롤러": "dungeonclawler",
  "dungeonclawler": "dungeonclawler",
  "dungeoncrawler": "dungeonclawler",
  "포춘셀러": "fortuneseller",
  "fortuneseller": "fortuneseller",
};

const FREE_CLAIM_NOISE_KEYS = new Set([
  "24시간",
  "48시간",
  "한정",
  "무료",
  "무료배포",
  "배포",
  "pc",
  "dlc",
  "epic",
  "epicgames",
  "epicgamesstore",
  "steam",
  "free",
  "giveaway",
]);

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

function stripTitleDecorations(str, { stripParens = true } = {}) {
  let s = String(str || "");
  if (stripParens) {
    s = s
      .replace(/\([^)]*\)/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/【[^】]*】/g, " ");
  }
  s = s.replace(/['"‘’“”「」『』]/g, " ").replace(/\s+/g, " ").trim();

  const leadingRe =
    /^(에픽\s*무료\s*배포|에픽게임즈\s*스토어|에픽게임즈|에픽\s*무료|에픽|스팀\s*100%\s*무료\s*DLC|스팀\s*무료\s*배포|스팀\s*무료|스팀|epic\s*games\s*store|epic\s*games|steam\s*100%\s*free\s*dlc|steam\s*free|steam)\s*[-–:|]?\s*/i;
  while (leadingRe.test(s)) {
    s = s.replace(leadingRe, "").trim();
  }

  s = s
    .replace(
      /\s*[-–:|]?\s*(에픽게임즈\s*스토어|에픽게임즈|에픽|스팀|epic\s*games\s*store|epic\s*games|steam)?\s*(24\s*시간|48\s*시간|기간|연말|홀리데이)?\s*(한정)?\s*(100%\s*)?(무료\s*배포|무료\s*증정|무료\s*나눔|무료\s*DLC|100%\s*할인|free\s*giveaway|giveaway|free\s*to\s*keep|100%\s*off)\b.*$/i,
      ""
    )
    .replace(/\s*(24\s*시간|48\s*시간)\s*(한정)?\s*$/i, "")
    .replace(/\s+free\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  return s;
}

function canonicalizeKey(compact, cache) {
  if (!compact || FREE_CLAIM_NOISE_KEYS.has(compact)) return "";
  if (GAME_NAME_ALIASES[compact]) return GAME_NAME_ALIASES[compact];
  for (const [en, ko] of Object.entries(cache)) {
    const enKey = en.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
    const koKey = String(ko || "").toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
    if (compact === enKey || (koKey && compact === koKey)) {
      return GAME_NAME_ALIASES[enKey] || enKey;
    }
  }
  return compact;
}

export function normalizeFreeGameKey(title, titleKoCache = null) {
  const cleaned = stripTitleDecorations(title);
  const compact = cleaned.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
  if (!compact) return "";
  const cache = titleKoCache || loadTitleKoCache();
  return canonicalizeKey(compact, cache);
}

function getFreeClaimPlatform(c) {
  if (!c) return "";
  const id = String(c.id || "");
  const gid = String(c.game_id || "");
  const text = `${c.title || ""} ${c.note || ""} ${c.claim_url || ""} ${c.source_url || ""}`;
  if (
    gid === "epic-games-store" ||
    id.startsWith("epic-") ||
    /에픽|epic\s*games|store\.epicgames\.com/i.test(text)
  ) {
    return "epic";
  }
  if (
    gid === "steam-free-games" ||
    id.startsWith("steam-") ||
    /스팀|steam|store\.steampowered\.com/i.test(text)
  ) {
    return "steam";
  }
  return gid;
}

function getFreeGameKeys(coupon, titleKoCache = null) {
  const cache = titleKoCache || loadTitleKoCache();
  const keys = new Set();

  const addRaw = (raw) => {
    if (!raw) return;
    const outer = normalizeFreeGameKey(raw, cache);
    if (outer) keys.add(outer);

    for (const m of String(raw).matchAll(/\(([^)]+)\)/g)) {
      const inner = normalizeFreeGameKey(m[1], cache);
      if (inner) keys.add(inner);
    }
  };

  addRaw(coupon?.title);
  addRaw(coupon?.title_ko);

  const gid = String(coupon?.game_id || "");
  if (gid && gid !== "epic-games-store" && gid !== "steam-free-games") {
    addRaw(gid.replace(/-/g, " "));
  }

  const epicSlugMatch = String(coupon?.claim_url || "").match(
    /store\.epicgames\.com\/[^/]+\/p\/([a-z0-9-]+)/i
  );
  if (epicSlugMatch) {
    const slug = epicSlugMatch[1].replace(/-[0-9a-f]{6}$/i, "").replace(/-/g, " ");
    addRaw(slug);
  }

  // Bidirectional cache expansion (en <-> ko)
  for (const k of [...keys]) {
    if (GAME_NAME_ALIASES[k]) keys.add(GAME_NAME_ALIASES[k]);
    for (const [en, ko] of Object.entries(cache)) {
      const enKey = en.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
      const koKey = String(ko || "").toLowerCase().replace(/[^a-z0-9가-힣]/g, "");
      if (k === enKey || (koKey && k === koKey)) {
        if (enKey) keys.add(GAME_NAME_ALIASES[enKey] || enKey);
        if (koKey) keys.add(GAME_NAME_ALIASES[koKey] || koKey);
      }
    }
  }

  return keys;
}

function getPromoRefMs(coupon) {
  const exp = coupon?.expires_at ? Date.parse(coupon.expires_at) : NaN;
  if (!Number.isNaN(exp)) return exp;
  const ver = coupon?.verified_at ? Date.parse(coupon.verified_at) : NaN;
  if (!Number.isNaN(ver)) return ver;
  const st = coupon?.starts_at ? Date.parse(coupon.starts_at) : NaN;
  return Number.isNaN(st) ? null : st;
}

export function isOfficialFreeEntry(c) {
  const id = String(c?.id || "");
  return (
    (id.startsWith("epic-") && !id.startsWith("epic-games-store-")) ||
    /^steam-\d+$/.test(id)
  );
}

export function isSameFreeClaim(a, b, titleKoCache = null) {
  if (!a || !b) return false;
  if (a.offer_type !== "free_claim" || b.offer_type !== "free_claim") return false;

  const isFreeGameA = a.category === "free-game" || isOfficialFreeEntry(a);
  const isFreeGameB = b.category === "free-game" || isOfficialFreeEntry(b);
  if (isFreeGameA && isFreeGameB) {
    const platA = getFreeClaimPlatform(a);
    const platB = getFreeClaimPlatform(b);
    if (platA !== platB) return false;
  } else if (a.game_id !== b.game_id) {
    return false;
  }

  const keysA = getFreeGameKeys(a, titleKoCache);
  const keysB = getFreeGameKeys(b, titleKoCache);
  if (!keysA.size || !keysB.size) return false;

  let matched = false;
  for (const k of keysA) {
    if (keysB.has(k)) {
      matched = true;
      break;
    }
  }
  if (!matched) return false;

  const oneOfficialOneAi = isOfficialFreeEntry(a) !== isOfficialFreeEntry(b);
  const msA = getPromoRefMs(a);
  const msB = getPromoRefMs(b);
  if (msA === null || msB === null) return true;
  const maxDiffMs = (oneOfficialOneAi ? 30 : 7) * 24 * 3600 * 1000;
  return Math.abs(msA - msB) <= maxDiffMs;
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
      const existingOfficial = isOfficialFreeEntry(existing);
      const incomingOfficial = isOfficialFreeEntry(item);
      if (existingOfficial && !incomingOfficial) {
        if (!existing.title_ko && item.title_ko) {
          result[idx] = { ...existing, title_ko: item.title_ko };
        }
      } else if (incomingOfficial && !existingOfficial) {
        result[idx] = {
          ...item,
          title_ko: item.title_ko || existing.title_ko,
        };
      } else {
        const base = { ...item, ...existing };
        if (!base.title_ko) base.title_ko = item.title_ko || existing.title_ko;
        result[idx] = base;
      }
    }
  }
  return result;
}

export function loadGames() {
  return JSON.parse(fs.readFileSync(GAMES_PATH, "utf8"));
}

export function saveGames(games) {
  const nextJson = JSON.stringify(games, null, 2) + "\n";
  if (fs.existsSync(GAMES_PATH)) {
    const prevJson = fs.readFileSync(GAMES_PATH, "utf8");
    if (prevJson === nextJson) return false;
  }
  fs.writeFileSync(GAMES_PATH, nextJson, "utf8");
  return true;
}

export function loadGameCandidates() {
  try {
    if (fs.existsSync(GAME_CANDIDATES_PATH)) {
      return JSON.parse(fs.readFileSync(GAME_CANDIDATES_PATH, "utf8"));
    }
  } catch {}
  return [];
}

export function saveGameCandidates(candidates) {
  const nextJson = JSON.stringify(candidates, null, 2) + "\n";
  if (fs.existsSync(GAME_CANDIDATES_PATH)) {
    const prevJson = fs.readFileSync(GAME_CANDIDATES_PATH, "utf8");
    if (prevJson === nextJson) return false;
  }
  fs.writeFileSync(GAME_CANDIDATES_PATH, nextJson, "utf8");
  return true;
}

export function loadCoupons() {
  return JSON.parse(fs.readFileSync(COUPONS_PATH, "utf8"));
}

export function saveCoupons(coupons) {
  const nextJson = JSON.stringify(coupons, null, 2) + "\n";
  if (fs.existsSync(COUPONS_PATH)) {
    const prevJson = fs.readFileSync(COUPONS_PATH, "utf8");
    if (prevJson === nextJson) return false;
  }
  fs.writeFileSync(COUPONS_PATH, nextJson, "utf8");
  return true;
}

const OFFICIAL_SOURCE_DOMAINS = [
  "game.naver.com",
  "store.epicgames.com",
  "store.steampowered.com",
  "hoyoverse.com",
  "hoyolab.com",
  "kurogames.com",
  "onstove.com",
  "netmarble.com",
  "nexon.com",
  "ncsoft.com",
  "plaync.com",
  "kakaogames.com",
  "pearlabyss.com",
  "com2us.com",
  "smilegate.com",
  "krafton.com",
  "devsisters.com",
  "bluepoch.com",
  "shiftup.co.kr",
  "neowiz.com",
  "webzen.co.kr",
  "gravity.co.kr",
  "line.games",
  "wemade.com",
  "hybeim.com",
  "haoplays.com",
  "yostar.co.kr",
  "yostar.net",
  "yo-star.com",
  "blizzard.com",
  "riotgames.com",
  "ea.com",
  "ubisoft.com",
  "capcom.com",
  "bandainamcoent.co.jp",
  "square-enix.com",
  "mihoyo.com",
  "nikke-kr.com",
  "nikke-en.com",
  "cookierun.com",
  "chatgpt.com",
  "openai.com",
  "anthropic.com",
  "claude.ai",
  "perplexity.ai",
  "cursor.com",
  "github.com",
  "youtube.com",
  "netflix.com",
  "disneyplus.com",
];

export function isOfficialSourceUrl(url) {
  const raw = String(url || "").trim();
  if (!/^https:\/\//i.test(raw)) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return OFFICIAL_SOURCE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

const SUBSTANTIVE_COUPON_FIELDS = [
  "id",
  "game_id",
  "category",
  "code",
  "offer_type",
  "title",
  "title_ko",
  "reward_summary",
  "note",
  "expires_at",
  "is_flash",
  "is_permanent",
  "status",
  "claim_url",
  "source_url",
  "image",
];

function normFieldVal(v) {
  if (v === undefined || v === null || v === "") return null;
  return v;
}

function hasSubstantiveCouponChange(existing, next) {
  for (const key of SUBSTANTIVE_COUPON_FIELDS) {
    if (normFieldVal(existing?.[key]) !== normFieldVal(next?.[key])) {
      return true;
    }
  }
  return false;
}

export function expireOldCoupons(coupons, nowMs = Date.now(), { maxUnverifiedDays = 21 } = {}) {
  let changed = 0;
  const maxAgeMs = maxUnverifiedDays * 24 * 3600 * 1000;
  for (const c of coupons) {
    if (c.status === "expired") continue;
    if (c.expires_at) {
      const exp = Date.parse(c.expires_at);
      if (!Number.isNaN(exp) && exp <= nowMs) {
        c.status = "expired";
        changed += 1;
      }
      continue;
    }
    if (!isOfficialFreeEntry(c)) {
      const refMs = Date.parse(c.verified_at || c.starts_at || "");
      if (!Number.isNaN(refMs) && nowMs - refMs > maxAgeMs) {
        c.status = "expired";
        changed += 1;
      }
    }
  }
  return changed;
}

export function upsertCoupon(coupons, incoming) {
  if (incoming && incoming.offer_type === "redeem_code" && isUrlLikeCode(incoming.code)) {
    return "rejected_url_code";
  }
  if (
    incoming &&
    incoming.status !== "expired" &&
    !isOfficialFreeEntry(incoming) &&
    !sanitizeExternalUrl(incoming.source_url)
  ) {
    return "rejected_missing_source";
  }
  const cache = loadTitleKoCache();
  const matchingIndices = [];
  for (let i = 0; i < coupons.length; i += 1) {
    const c = coupons[i];
    if (
      c.id === incoming.id ||
      (incoming.code && c.game_id === incoming.game_id && c.code === incoming.code) ||
      isSameFreeClaim(c, incoming, cache)
    ) {
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length > 0) {
    const incomingOfficial = isOfficialFreeEntry(incoming);
    const officialIdx = matchingIndices.find((i) => isOfficialFreeEntry(coupons[i]));

    // 이미 공식 Epic/Steam 무료배포 항목(진행 중·만료 포함)이 존재하면 AI RSS 항목은 추가/덮어쓰기 금지
    if (!incomingOfficial && officialIdx !== undefined) {
      const existing = coupons[officialIdx];
      if (!existing.title_ko) {
        const inferredKo =
          incoming.title_ko ||
          (/[가-힣]/.test(stripTitleDecorations(incoming.title))
            ? stripTitleDecorations(incoming.title)
            : null);
        if (inferredKo) {
          coupons[officialIdx] = { ...existing, title_ko: inferredKo };
        }
      }
      return "skipped_official_exists";
    }

    const primaryIdx = officialIdx !== undefined ? officialIdx : matchingIndices[0];
    const existing = coupons[primaryIdx];
    const existingOfficialSource = isOfficialFreeEntry(existing) || isOfficialSourceUrl(existing.source_url);
    const incomingOfficialSource = incomingOfficial || isOfficialSourceUrl(incoming.source_url);

    // [P0-2c] 이미 만료된 코드는 '미래 기한이 명시된 공식 출처'일 때만 부활 허용
    if (existing.status === "expired" && incoming.status !== "expired") {
      const incExpMs = incoming.expires_at ? Date.parse(incoming.expires_at) : NaN;
      const hasFutureOfficialExpiry =
        incomingOfficialSource && !Number.isNaN(incExpMs) && incExpMs > Date.now();
      if (!hasFutureOfficialExpiry) {
        return "skipped_expired";
      }
    }

    const preferIncoming = incomingOfficial || !isOfficialFreeEntry(existing);
    let candidate = preferIncoming
      ? {
          ...existing,
          ...incoming,
          id: incomingOfficial ? incoming.id : existing.id,
          title_ko: incoming.title_ko || existing.title_ko,
        }
      : {
          ...incoming,
          ...existing,
          title_ko: existing.title_ko || incoming.title_ko,
        };

    // [P0-2a] 기존 expires_at이 있을 때 null/빈 값으로 덮어쓰지 않음
    if (existing.expires_at && !incoming.expires_at) {
      candidate.expires_at = existing.expires_at;
    }
    // [P0-2b] 기존 출처가 공식일 때 비공식 출처로 덮어쓰지 않음 (기한도 보호)
    if (existingOfficialSource && !incomingOfficialSource) {
      candidate.source_url = existing.source_url;
      if (existing.expires_at) {
        candidate.expires_at = existing.expires_at;
      }
    }

    // [P0-3] 실질 변경이 없으면 verified_at / starts_at 유지하고 skip (무의미한 봇 커밋 차단)
    if (!hasSubstantiveCouponChange(existing, candidate)) {
      if (matchingIndices.length > 1) {
        for (let k = matchingIndices.length - 1; k >= 0; k -= 1) {
          const idxToDrop = matchingIndices[k];
          if (idxToDrop !== primaryIdx && !isOfficialFreeEntry(coupons[idxToDrop])) {
            coupons.splice(idxToDrop, 1);
          }
        }
      }
      return "unchanged";
    }

    // 실질 변경이 있더라도 기존 starts_at이 있으면 보존
    if (existing.starts_at) {
      candidate.starts_at = existing.starts_at;
    }
    coupons[primaryIdx] = candidate;

    // 공식 항목이 들어왔을 때 기존 비공식 중복이 여러 개 있으면 함께 정리
    if (matchingIndices.length > 1) {
      for (let k = matchingIndices.length - 1; k >= 0; k -= 1) {
        const idxToDrop = matchingIndices[k];
        if (idxToDrop !== primaryIdx && !isOfficialFreeEntry(coupons[idxToDrop])) {
          coupons.splice(idxToDrop, 1);
        }
      }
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

function normalizeCandidateUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    u.hash = "";
    const pathname = u.pathname.replace(/\/+$/, "");
    return `${u.origin.toLowerCase()}${pathname}${u.search}`;
  } catch {
    return s.toLowerCase().replace(/\/+$/, "");
  }
}

function normalizeCandidateTitle(rawTitle) {
  return String(rawTitle || "")
    .toLowerCase()
    .replace(/\s*[-–|]\s*[^-–|]{2,30}$/, "")
    .replace(/[^a-z0-9가-힣]/g, "");
}

export function sanitizeExternalUrl(url) {
  const raw = String(url || "").trim();
  if (!/^https:\/\//i.test(raw)) return null;
  if (/^https:\/\/(www\.)?(codedropkr\.com|codedrop\.pages\.dev)(\/|$)/i.test(raw)) return null;
  return raw;
}

export function extractNaverLoungeId(url) {
  const match = String(url || "").match(/game\.naver\.com\/lounge\/([a-z0-9_-]+)/i);
  return match ? match[1] : null;
}

function parseNaverDateToMs(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return NaN;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+09:00`);
}

const NAVER_COUPON_PRIMARY_RE = /(쿠폰|코드|리딤|redeem|coupon)/gi;
const NAVER_COUPON_SECONDARY_RE = /(입력|기한|만료|보상|우편|선물)/gi;

function mergeTextIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const [s, e] = sorted[i];
    const last = merged[merged.length - 1];
    if (s <= last[1]) {
      if (e > last[1]) last[1] = e;
    } else {
      merged.push([s, e]);
    }
  }
  return merged;
}

function intervalsTotalLength(intervals, sepLen = 5) {
  if (!intervals.length) return 0;
  let sum = 0;
  for (const [s, e] of intervals) sum += e - s;
  return sum + (intervals.length - 1) * sepLen;
}

export function extractNaverSmartEditorText(rawContents, maxChars = 4000) {
  const str = String(rawContents || "").trim();
  if (!str) return "";

  let fullText = "";
  if (str.startsWith("{")) {
    try {
      const doc = JSON.parse(str);
      const chunks = [];
      const walk = (node) => {
        if (!node || typeof node !== "object") return;
        const isTextNode = node["@ctype"] === "textNode" || node.type === "text";
        if (isTextNode && typeof node.value === "string" && node.value.trim()) {
          chunks.push(node.value.trim());
        }
        for (const v of Object.values(node)) {
          if (Array.isArray(v)) v.forEach(walk);
          else if (v && typeof v === "object") walk(v);
        }
      };
      walk(doc);
      fullText = chunks.join(" ").replace(/\s+/g, " ").trim();
    } catch {}
  }
  if (!fullText) {
    fullText = decodeXml(str.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  }

  if (fullText.length <= maxChars) return fullText;

  const len = fullText.length;
  const headInterval = [0, Math.min(600, len)];
  const tailInterval = [Math.max(0, len - 1500), len];
  let selected = mergeTextIntervals([headInterval, tailInterval]);

  const collectKeywordWindows = (regex) => {
    const wins = [];
    for (const m of fullText.matchAll(regex)) {
      const s = Math.max(0, m.index - 400);
      const e = Math.min(len, m.index + m[0].length + 400);
      wins.push([s, e]);
    }
    return wins;
  };

  const keywordWindows = [
    ...collectKeywordWindows(NAVER_COUPON_PRIMARY_RE),
    ...collectKeywordWindows(NAVER_COUPON_SECONDARY_RE),
  ];

  for (const win of keywordWindows) {
    const candidate = mergeTextIntervals([...selected, win]);
    if (intervalsTotalLength(candidate) <= maxChars) {
      selected = candidate;
    }
  }

  return selected.map(([s, e]) => fullText.slice(s, e).trim()).join(" ... ");
}

export async function fetchNaverLoungeCandidates(
  games,
  { maxAgeHours = 168, perLoungeLimit = 30, delayMs = 300, maxChars = 4000 } = {}
) {
  const targets = [];
  const seenLoungeIds = new Set();
  for (const g of games || []) {
    const loungeId =
      g.naver_lounge_id ||
      extractNaverLoungeId(g.official_url) ||
      extractNaverLoungeId(g.redeem_url);
    if (!loungeId || seenLoungeIds.has(loungeId)) continue;
    seenLoungeIds.add(loungeId);
    targets.push({ gameId: g.id, name: g.short_name || g.name, loungeId });
  }

  if (!targets.length) {
    console.log("[Naver Lounge] 0 games with naver_lounge_id; skipping.");
    return [];
  }

  const nowMs = Date.now();
  const maxAgeMs = maxAgeHours * 3600 * 1000;
  const officialBoardRe = /공지|이벤트|쿠폰|업데이트|개발자|GM|소식|안내|점검|혜택/i;
  const candidates = [];

  for (let i = 0; i < targets.length; i += 1) {
    const t = targets[i];
    if (i > 0) await sleep(delayMs);
    const url = `https://comm-api.game.naver.com/nng_main/v1/community/lounge/${encodeURIComponent(
      t.loungeId
    )}/feed?limit=${perLoungeLimit}&offset=0&order=NEW`;
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        console.warn(`[Naver Lounge ${t.loungeId}] HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      const feeds = Array.isArray(data?.content?.feeds) ? data.content.feeds : [];
      let matched = 0;
      for (const item of feeds) {
        const feed = item?.feed;
        const board = item?.board;
        if (!feed?.feedId || !feed?.title) continue;
        const isOfficial =
          officialBoardRe.test(board?.boardName || "") ||
          item?.user?.userRole === "MANAGER" ||
          feed.pinned === true;
        if (!isOfficial) continue;

        const createdMs = parseNaverDateToMs(feed.createdDate);
        if (!Number.isNaN(createdMs) && nowMs - createdMs > maxAgeMs) continue;

        const cleanTitle = decodeXml(feed.title).replace(/\s+/g, " ").trim();
        const text = extractNaverSmartEditorText(feed.contents, maxChars);
        if (!text) continue;

        candidates.push({
          source: `Naver Lounge (${t.name})`,
          game_id: t.gameId,
          lounge_id: t.loungeId,
          board: board?.boardName || "공지",
          title: cleanTitle,
          link: `https://game.naver.com/lounge/${t.loungeId}/board/detail/${feed.feedId}`,
          pubDate: Number.isNaN(createdMs) ? new Date().toISOString() : new Date(createdMs).toISOString(),
          snippet: text.slice(0, 600),
          articleText: text,
        });
        matched += 1;
      }
      console.log(`[Naver Lounge ${t.loungeId}] feeds=${feeds.length}, officialMatched=${matched}`);
    } catch (err) {
      console.warn(`[Naver Lounge ${t.loungeId}] failed: ${err.message}`);
    }
  }

  return candidates;
}

export async function fetchNaverLoungeDiscoveryFeeds(
  games,
  {
    keywords = ["쿠폰", "리딤코드", "교환코드", "기념 보상"],
    maxAgeHours = 72,
    delayMs = 250,
    maxChars = 4000,
    maxFeeds = 20,
  } = {}
) {
  const knownLoungeIds = new Set(
    (games || [])
      .map((g) => g.naver_lounge_id || extractNaverLoungeId(g.official_url))
      .filter(Boolean)
  );
  const nowMs = Date.now();
  const maxAgeMs = maxAgeHours * 3600 * 1000;
  const officialBoardRe = /공지|이벤트|쿠폰|업데이트|개발자|GM|소식|안내|혜택/i;

  const discoveredFeeds = [];
  const seenFeedIds = new Set();

  for (let k = 0; k < keywords.length; k += 1) {
    if (k > 0) await sleep(delayMs);
    const kw = keywords[k];
    const url = `https://comm-api.game.naver.com/nng_main/v1/search/${encodeURIComponent(kw)}`;
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const feedList = Array.isArray(data?.content?.feed?.feedList) ? data.content.feed.feedList : [];
      for (const f of feedList) {
        if (!f?.feedId || !f?.lounge?.loungeId || seenFeedIds.has(f.feedId)) continue;
        const isOfficial =
          officialBoardRe.test(f?.board?.boardName || "") ||
          (f?.user?.userRoleCode && f.user.userRoleCode !== "common_user");
        if (!isOfficial) continue;

        const createdMs = parseNaverDateToMs(f.createdDate);
        if (!Number.isNaN(createdMs) && nowMs - createdMs > maxAgeMs) continue;

        seenFeedIds.add(f.feedId);
        discoveredFeeds.push({
          feedId: f.feedId,
          loungeId: f.lounge.loungeId,
          loungeName: f.lounge.loungeName || f.lounge.loungeId,
          isNewLounge: !knownLoungeIds.has(f.lounge.loungeId),
          board: f?.board?.boardName || "공지",
          title: decodeXml(f.title || "").replace(/\s+/g, " ").trim(),
          createdMs,
        });
      }
    } catch (err) {
      console.warn(`[Naver Discovery ${kw}] failed: ${err.message}`);
    }
  }

  discoveredFeeds.sort((a, b) => Number(b.isNewLounge) - Number(a.isNewLounge));
  const targetFeeds = discoveredFeeds.slice(0, maxFeeds);
  const loungeCache = new Map();
  const candidates = [];

  for (const df of targetFeeds) {
    if (!loungeCache.has(df.loungeId)) {
      await sleep(delayMs);
      try {
        const lUrl = `https://comm-api.game.naver.com/nng_main/v1/community/lounge/${encodeURIComponent(
          df.loungeId
        )}/feed?limit=20&offset=0&order=NEW`;
        const lRes = await fetch(lUrl, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        });
        if (lRes.ok) {
          const lData = await lRes.json();
          loungeCache.set(df.loungeId, Array.isArray(lData?.content?.feeds) ? lData.content.feeds : []);
        } else {
          loungeCache.set(df.loungeId, []);
        }
      } catch {
        loungeCache.set(df.loungeId, []);
      }
    }

    const lFeeds = loungeCache.get(df.loungeId) || [];
    const matchedFeed = lFeeds.find((x) => x?.feed?.feedId === df.feedId);
    const text = matchedFeed ? extractNaverSmartEditorText(matchedFeed.feed?.contents, maxChars) : "";
    if (!text) continue;

    candidates.push({
      source: `Naver Discovery (${df.loungeName})`,
      lounge_id: df.loungeId,
      board: df.board,
      title: `[${df.loungeName}] ${df.title}`,
      link: `https://game.naver.com/lounge/${df.loungeId}/board/detail/${df.feedId}`,
      pubDate: Number.isNaN(df.createdMs) ? new Date().toISOString() : new Date(df.createdMs).toISOString(),
      snippet: text.slice(0, 600),
      articleText: text,
    });
  }

  console.log(
    `[Naver Discovery] scanned ${discoveredFeeds.length} official feed(s), extracted ${candidates.length} candidate(s).`
  );
  return candidates;
}

export async function fetchStoveCandidates(
  games,
  { maxAgeHours = 168, delayMs = 300, maxChars = 4000 } = {}
) {
  const targets = (games || []).filter((g) => Boolean(g.stove_id));
  if (!targets.length) {
    console.log("[STOVE] 0 games with stove_id; skipping.");
    return [];
  }

  const feeds = targets.map((g) => ({
    name: `STOVE (${g.short_name || g.name})`,
    game_id: g.id,
    stove_id: g.stove_id,
    url: `https://news.google.com/rss/search?q=${encodeURIComponent(
      `site:page.onstove.com/${g.stove_id}/kr (쿠폰 OR 리딤 OR 교환코드 OR 특별 OR 이벤트)`
    )}&hl=ko&gl=KR&ceid=KR:ko`,
  }));

  const candidates = await fetchRssNewsCandidates(
    feeds,
    /\b(redeem|code|coupon)\b|쿠폰|리딤|교환\s*코드|기념|보상/i,
    maxAgeHours
  );

  for (let i = 0; i < candidates.length; i += 1) {
    if (i > 0) await sleep(delayMs);
    const c = candidates[i];
    try {
      const res = await fetch(c.link, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const html = await res.text();
        const extracted = extractNaverSmartEditorText(html, maxChars);
        if (extracted) c.articleText = extracted;
      }
    } catch {
      // keep snippet
    }
  }

  console.log(`[STOVE] targets=${targets.length}, candidates=${candidates.length}`);
  return candidates;
}

export function auditActiveCouponsAgainstRadar(coupons, radarCachePath, nowMs = Date.now()) {
  let radarCache = {};
  try {
    if (fs.existsSync(radarCachePath)) {
      radarCache = JSON.parse(fs.readFileSync(radarCachePath, "utf8"));
    }
  } catch {
    radarCache = {};
  }

  const active = coupons.filter((c) => c.status !== "expired");
  const suspiciousCodes = [];
  const staleNoExpiry = [];
  const blogSources = [];
  const staleDaysMs = 14 * 24 * 3600 * 1000;

  for (const c of active) {
    if (/blog\.naver\.com/i.test(c.source_url || "")) {
      blogSources.push(c.game_id);
    }
    if (c.offer_type === "redeem_code" && c.code) {
      const codeStr = String(c.code);
      if (/\s|[?!]|[가-힣]/.test(codeStr) || codeStr.length < 4 || codeStr.length > 32) {
        suspiciousCodes.push(`${c.game_id}:${codeStr}`);
      }
    }
    if (!c.expires_at && !c.is_permanent) {
      const refMs = Date.parse(c.verified_at || c.starts_at || 0);
      if (!Number.isNaN(refMs) && nowMs - refMs > staleDaysMs) {
        staleNoExpiry.push(`${c.game_id}:${c.code || c.id}`);
      }
    }
  }

  const radarCount = Object.keys(radarCache).length;
  console.log(
    `[Quality Audit] active=${active.length}, radar_sources=${radarCount}, blog_sources=${blogSources.length}, suspicious_codes=${suspiciousCodes.length}, stale_no_expiry=${staleNoExpiry.length}`
  );
  if (suspiciousCodes.length > 0) {
    console.log(`[Quality Audit] suspicious codes: ${suspiciousCodes.slice(0, 15).join(", ")}`);
  }
  if (staleNoExpiry.length > 0) {
    console.log(`[Quality Audit] stale no-expiry (>14d): ${staleNoExpiry.slice(0, 15).join(", ")}`);
  }
  return { suspiciousCodes, staleNoExpiry, radarCount };
}

export function backfillNaverLoungeIds(games, coupons) {
  let updated = false;
  const byId = new Map((games || []).map((g) => [g.id, g]));
  for (const g of games || []) {
    if (g.naver_lounge_id) continue;
    const found = extractNaverLoungeId(g.official_url) || extractNaverLoungeId(g.redeem_url);
    if (found) {
      g.naver_lounge_id = found;
      updated = true;
    }
  }
  for (const c of coupons || []) {
    const loungeId = extractNaverLoungeId(c.source_url);
    if (!loungeId) continue;
    const g = byId.get(c.game_id);
    if (g && !g.naver_lounge_id) {
      g.naver_lounge_id = loungeId;
      updated = true;
    }
  }
  return updated;
}

export async function fetchRssNewsCandidates(feeds, keywordsRegex, maxAgeHours = 168) {
  const cutoffMs = Date.now() - maxAgeHours * 3600 * 1000;
  const candidates = [];
  const seenUrls = new Set();
  const seenTitles = new Set();

  for (const feed of feeds) {
    try {
      const xml = await fetchText(feed.url);
      console.log(`[RSS ${feed.name}] HTTP 200 OK`);

      const rssItems = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
      const atomEntries = rssItems.length ? [] : xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
      const blocks = rssItems.length ? rssItems : atomEntries;
      const isAtom = !rssItems.length && atomEntries.length > 0;
      const filterRe = feed.keywords || keywordsRegex;
      const maxItems = feed.limit || 25;

      for (const block of blocks.slice(0, maxItems)) {
        const pubDate = isAtom
          ? extractTag(block, "published") || extractTag(block, "updated")
          : extractTag(block, "pubDate") || extractTag(block, "dc:date");
        const pubMs = Date.parse(pubDate);
        if (!Number.isNaN(pubMs) && pubMs < cutoffMs) continue;

        const title = extractTag(block, "title");
        const desc = isAtom
          ? extractTag(block, "content") || extractTag(block, "summary")
          : extractTag(block, "description") || extractTag(block, "content:encoded");

        let link = "";
        if (isAtom) {
          const linkMatch =
            block.match(/<link[^>]+rel="alternate"[^>]+href="([^"]+)"/i) ||
            block.match(/<link[^>]+href="([^"]+)"/i);
          link = linkMatch ? decodeXml(linkMatch[1]) : extractTag(block, "link");
        } else {
          link = extractTag(block, "link");
        }

        if (!title) continue;
        if (filterRe && !filterRe.test(`${title}\n${desc}`)) continue;

        const normUrl = normalizeCandidateUrl(link);
        const normTitle = normalizeCandidateTitle(title);
        if ((normUrl && seenUrls.has(normUrl)) || (normTitle && seenTitles.has(normTitle))) {
          continue;
        }
        if (normUrl) seenUrls.add(normUrl);
        if (normTitle) seenTitles.add(normTitle);

        candidates.push({
          source: feed.name,
          title,
          body: desc.slice(0, 600),
          url: link,
          published_at: pubDate,
          _pubMs: Number.isNaN(pubMs) ? 0 : pubMs,
        });
      }
    } catch (err) {
      console.warn(`[RSS ${feed.name}] failed: ${err.message}`);
    }
  }

  candidates.sort((a, b) => (b._pubMs || 0) - (a._pubMs || 0));
  return candidates.map(({ _pubMs, ...rest }) => rest);
}

function htmlToPlainText(html, maxChars = 2000) {
  return String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

export async function enrichRssCandidatesWithArticleText(
  candidates,
  { maxCount = 10, timeoutMs = 5000, maxChars = 2000 } = {}
) {
  if (!Array.isArray(candidates) || !candidates.length) return candidates;

  // 직접 URL이 있는 후보를 우선 선택하고, 부족하면 상위 후보까지 최대 maxCount건 시도
  const direct = candidates.filter((c) => c?.url && !/^https?:\/\/news\.google\.com\//i.test(c.url));
  const others = candidates.filter((c) => c?.url && /^https?:\/\/news\.google\.com\//i.test(c.url));
  const targets = [...direct, ...others].slice(0, maxCount);

  let enrichedCount = 0;
  for (const cand of targets) {
    try {
      const res = await fetch(cand.url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      const finalUrl = res.url || cand.url;
      if (/^https?:\/\/(news|consent)\.google\.com\//i.test(finalUrl)) continue;
      const contentType = String(res.headers.get("content-type") || "");
      if (!/text\/html|application\/xhtml|text\/plain/i.test(contentType)) continue;

      const html = await res.text();
      const plain = htmlToPlainText(html, maxChars);
      if (plain.length >= 120 && plain.length > String(cand.body || "").length) {
        cand.body = plain;
        cand.url = finalUrl;
        enrichedCount += 1;
      }
    } catch {
      // 타임아웃·차단·네트워크 실패 시 조용히 스킵
    }
  }

  console.log(`[RSS Enrich] enriched ${enrichedCount}/${targets.length} candidate(s) with article text.`);
  return candidates;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function loadRadarCache() {
  try {
    if (fs.existsSync(RADAR_CACHE_PATH)) {
      return JSON.parse(fs.readFileSync(RADAR_CACHE_PATH, "utf8"));
    }
  } catch {}
  return {};
}

export function saveRadarCache(cache) {
  fs.writeFileSync(RADAR_CACHE_PATH, JSON.stringify(cache, null, 2) + "\n", "utf8");
}

function parseSitemapUrlBlocks(xml) {
  const blocks = String(xml || "").match(/<url\b[\s\S]*?<\/url>/gi) || [];
  const entries = [];
  for (const block of blocks) {
    const loc = extractTag(block, "loc");
    if (!loc) continue;
    const lastmod = extractTag(block, "lastmod");
    const lastmodMs = lastmod ? Date.parse(lastmod) : NaN;
    entries.push({
      loc: loc.trim(),
      lastmod: lastmod || "",
      lastmodMs: Number.isNaN(lastmodMs) ? 0 : lastmodMs,
    });
  }
  return entries;
}

function parseSitemapIndexLocs(xml) {
  const blocks = String(xml || "").match(/<sitemap\b[\s\S]*?<\/sitemap>/gi) || [];
  return blocks.map((b) => extractTag(b, "loc")).filter(Boolean);
}

function extractOfficialLinksFromHtml(html, radarHost) {
  const links = [];
  const seen = new Set();
  const ignoreHostRe =
    /(google|gstatic|googleapis|googletagmanager|googlesyndication|doubleclick|facebook|twitter|x\.com|instagram|youtube|youtu\.be|tiktok|discord|kakao|cloudfront|cloudflare|jsdelivr|unpkg|w3\.org|schema\.org)/i;

  for (const m of String(html || "").matchAll(/<a\b[^>]+href=["'](https?:\/\/[^"'\s<>]+)["']/gi)) {
    const raw = m[1].replace(/&amp;/g, "&").trim();
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase();
      if (host === radarHost || host.endsWith(`.${radarHost}`)) continue;
      if (ignoreHostRe.test(host)) continue;
      const radarSlug = radarHost.split(".")[0];
      if (radarSlug && u.pathname.toLowerCase().includes(radarSlug)) continue;
      const normalized = `${u.origin}${u.pathname}${u.search}`;
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      links.push(normalized);
      if (links.length >= 5) break;
    } catch {}
  }
  return links;
}

async function fetchHtmlWithTimeout(url, timeoutMs = 8000) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export const DEFAULT_RADAR_SOURCES = [
  {
    name: "gametory.kr",
    host: "gametory.kr",
    sitemapUrl: "https://gametory.kr/sitemap.xml",
    fallbackListUrl: "https://gametory.kr/coupon/",
    isAllowedUrl: (url) => {
      try {
        const u = new URL(url);
        if (!/(^|\.)gametory\.kr$/i.test(u.hostname)) return false;
        const p = u.pathname;
        if (/^\/(admin|api|cdn-cgi)(\/|$)/i.test(p)) return false;
        return /^\/coupon\/[^/]+/i.test(p);
      } catch {
        return false;
      }
    },
  },
  {
    name: "couponquest.net",
    host: "couponquest.net",
    sitemapUrl: "https://couponquest.net/sitemap.xml",
    fallbackListUrl: null,
    isAllowedUrl: (url) => {
      try {
        const u = new URL(url);
        if (!/(^|\.)couponquest\.net$/i.test(u.hostname)) return false;
        const p = u.pathname;
        if (/^\/admin(\/|$)/i.test(p)) return false;
        if (/^\/coupons\/submit(\/|$)/i.test(p)) return false;
        if (/^\/games\/[^/]+\/coupons\/submit(\/|$)/i.test(p)) return false;
        return /^\/games\/[^/]+/i.test(p);
      } catch {
        return false;
      }
    },
  },
];

export async function fetchCouponRadarPages(
  sources = DEFAULT_RADAR_SOURCES,
  { perSiteLimit = 10, delayMs = 1500, timeoutMs = 8000, maxChars = 4000, cacheTtlHours = 12 } = {}
) {
  const cache = loadRadarCache();
  const pages = [];
  const nowMs = Date.now();
  const ttlMs = cacheTtlHours * 3600 * 1000;
  let cacheDirty = false;

  for (const src of sources) {
    let rawEntries = [];
    try {
      const sitemapXml = await fetchHtmlWithTimeout(src.sitemapUrl, timeoutMs);
      const childSitemaps = parseSitemapIndexLocs(sitemapXml);
      if (childSitemaps.length > 0) {
        const prioritized = [
          ...childSitemaps.filter((u) => /coupon|game/i.test(u)),
          ...childSitemaps.filter((u) => !/coupon|game/i.test(u)),
        ].slice(0, 3);
        for (const childUrl of prioritized) {
          await sleep(delayMs);
          try {
            const childXml = await fetchHtmlWithTimeout(childUrl, timeoutMs);
            rawEntries.push(...parseSitemapUrlBlocks(childXml));
          } catch {}
        }
      } else {
        rawEntries = parseSitemapUrlBlocks(sitemapXml);
      }
    } catch (err) {
      console.warn(`[Radar ${src.name}] sitemap fetch failed: ${err.message}`);
    }

    // Fallback: sitemap에서 대상 URL을 못 찾으면 공개 목록 페이지에서 허용 링크 추출
    let matched = rawEntries.filter((e) => src.isAllowedUrl(e.loc));
    if (matched.length === 0 && src.fallbackListUrl) {
      try {
        await sleep(delayMs);
        const listHtml = await fetchHtmlWithTimeout(src.fallbackListUrl, timeoutMs);
        const seen = new Set();
        for (const m of listHtml.matchAll(/href=["']([^"']+)["']/gi)) {
          try {
            const abs = new URL(m[1], src.fallbackListUrl).href.split("#")[0];
            if (src.isAllowedUrl(abs) && !seen.has(abs)) {
              seen.add(abs);
              matched.push({ loc: abs, lastmod: "", lastmodMs: 0 });
            }
          } catch {}
        }
      } catch (err) {
        console.warn(`[Radar ${src.name}] fallback list fetch failed: ${err.message}`);
      }
    }

    // URL 중복 제거 + lastmod 최신순 정렬
    const dedupMap = new Map();
    for (const entry of matched) {
      const prev = dedupMap.get(entry.loc);
      if (!prev || entry.lastmodMs > prev.lastmodMs) {
        dedupMap.set(entry.loc, entry);
      }
    }
    const sorted = [...dedupMap.values()].sort((a, b) => b.lastmodMs - a.lastmodMs);

    let cacheSkipped = 0;
    const toFetch = [];
    for (const entry of sorted) {
      if (toFetch.length >= perSiteLimit) break;
      const cached = cache[entry.loc];
      if (cached) {
        if (entry.lastmod && cached.lastmod === entry.lastmod) {
          cacheSkipped += 1;
          continue;
        }
        if (!entry.lastmod && cached.checked_at) {
          const checkedMs = Date.parse(cached.checked_at);
          if (!Number.isNaN(checkedMs) && nowMs - checkedMs < ttlMs) {
            cacheSkipped += 1;
            continue;
          }
        }
      }
      toFetch.push(entry);
    }

    let okCount = 0;
    let failedCount = 0;

    for (let i = 0; i < toFetch.length; i += 1) {
      const entry = toFetch[i];
      if (i > 0 || rawEntries.length > 0) {
        await sleep(delayMs);
      }
      try {
        const html = await fetchHtmlWithTimeout(entry.loc, timeoutMs);
        const plainText = htmlToPlainText(html, maxChars);
        const officialLinks = extractOfficialLinksFromHtml(html, src.host);

        cache[entry.loc] = {
          lastmod: entry.lastmod || "",
          checked_at: new Date().toISOString(),
        };
        cacheDirty = true;

        if (plainText.length >= 80) {
          pages.push({
            radar_source: src.name,
            page_url: entry.loc,
            lastmod: entry.lastmod || null,
            official_links: officialLinks,
            text: plainText,
          });
          okCount += 1;
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    console.log(
      `[Radar ${src.name}] sitemapUrls=${rawEntries.length}, matched=${sorted.length}, cacheSkipped=${cacheSkipped}, fetched=${toFetch.length}, ok=${okCount}, failed=${failedCount}`
    );
  }

  if (cacheDirty) {
    saveRadarCache(cache);
  }
  return pages;
}

const GEMINI_RETRY_BACKOFF_MS = [3000, 8000, 20000, 45000];

function parseRetryAfterMs(headerValue) {
  if (!headerValue) return null;
  const trimmed = String(headerValue).trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec) ? Math.max(0, Math.ceil(sec * 1000)) : null;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

function getGeminiBackoffMs(attempt) {
  const baseMs =
    GEMINI_RETRY_BACKOFF_MS[Math.min(attempt, GEMINI_RETRY_BACKOFF_MS.length - 1)];
  const jitterMs = Math.floor(Math.random() * 1001);
  return baseMs + jitterMs;
}

export async function callGeminiJson(
  prompt,
  { retries = 4, timeoutMs = 25000, temperature = 0.1, label = "" } = {}
) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const startMs = Date.now();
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
        lastErr = new Error(`Gemini HTTP ${res.status} (model=${model}): ${errBody.slice(0, 200)}`);
        if (attempt < retries) {
          const retryAfterMs =
            res.status === 429 ? parseRetryAfterMs(res.headers?.get?.("retry-after")) : null;
          const waitMs = retryAfterMs !== null ? retryAfterMs : getGeminiBackoffMs(attempt);
          const waitSource = retryAfterMs !== null ? " (Retry-After)" : "";
          console.warn(
            `[Gemini retry ${attempt + 1}/${retries}] HTTP ${res.status} (model=${model}), waiting ${waitMs}ms${waitSource}...`
          );
          await sleep(waitMs);
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        const err = new Error(`Gemini HTTP ${res.status} (model=${model}): ${errBody.slice(0, 300)}`);
        err.nonRetryable = true;
        throw err;
      }
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      const parsed = JSON.parse(rawText);
      if (label) {
        console.log(`[Gemini ${label}] HTTP ${res.status} OK (model=${model}, ${Date.now() - startMs}ms)`);
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (
        !err?.nonRetryable &&
        attempt < retries &&
        /503|429|timeout/i.test(String(err?.message || ""))
      ) {
        const waitMs = getGeminiBackoffMs(attempt);
        console.warn(`[Gemini retry ${attempt + 1}/${retries}] (model=${model}) ${err.message}, waiting ${waitMs}ms...`);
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

const INVALID_CODE_PLACEHOLDERS = new Set([
  "null",
  "none",
  "n/a",
  "na",
  "tbd",
  "없음",
  "코드없음",
  "미공개",
]);

export function isUrlLikeCode(code) {
  const s = String(code || "").trim();
  if (!s) return false;
  return /https?:\/\/|www\.|\//i.test(s);
}

function isValidPublicCode(code) {
  if (!code) return false;
  const s = String(code).trim();
  if (s.length < 3 || s.length > 64) return false;
  if (INVALID_CODE_PLACEHOLDERS.has(s.toLowerCase())) return false;
  if (isUrlLikeCode(s)) return false;
  if (/\s{2,}/.test(s)) return false;
  return true;
}

export function processGeminiDiscoveryPayload(
  parsed,
  games,
  {
    isFlash = false,
    label = "Gemini Extract",
    requireCode = false,
    requireSourceUrl = true,
    blockFreeGames = false,
    groundingUrls = [],
    sourceCorpus = "",
  } = {}
) {
  const validCategories = new Set(["mobile-game", "pc-game", "free-game"]);
  const existingIds = new Set(games.map((g) => g.id));
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const rawNewGames = Array.isArray(parsed?.new_games) ? parsed.new_games : [];
  const rawCoupons = Array.isArray(parsed?.coupons) ? parsed.coupons : [];
  const corpusUpper = String(sourceCorpus || "").toUpperCase();

  const skippedGames = { alreadyExists: 0, remappedFreeHub: 0, invalidSchema: 0, orphanNewGame: 0 };
  const skippedCoupons = {
    missingFields: 0,
    missingCode: 0,
    invalidUrlCode: 0,
    hallucinatedCode: 0,
    missingSourceUrl: 0,
    blockedFreeGame: 0,
    unknownGameId: 0,
    expired: 0,
  };

  // 에픽/스팀 무료배포로 보이는 new_games는 개별 게임으로 생성하지 않고 공식 허브 game_id로 리매핑
  const remappedFreeGameIds = new Map();
  const candidateNewGames = [];
  for (const g of rawNewGames) {
    const sanitizedId = String(g?.id || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!sanitizedId) {
      skippedGames.invalidSchema += 1;
      continue;
    }
    if (existingIds.has(sanitizedId)) {
      skippedGames.alreadyExists += 1;
      continue;
    }

    if (g.category === "free-game") {
      const relatedText = [
        g.name,
        g.summary,
        g.description,
        g.official_url,
        ...rawCoupons
          .filter((c) => c?.game_id === g.id || c?.game_id === sanitizedId)
          .map((c) => `${c.title || ""} ${c.note || ""} ${c.source_url || ""}`),
      ].join(" ");
      if (blockFreeGames || /에픽|epic\s*games|store\.epicgames\.com/i.test(relatedText)) {
        remappedFreeGameIds.set(g.id, "epic-games-store");
        remappedFreeGameIds.set(sanitizedId, "epic-games-store");
        skippedGames.remappedFreeHub += 1;
        continue;
      }
      if (/스팀|steam|store\.steampowered\.com/i.test(relatedText)) {
        remappedFreeGameIds.set(g.id, "steam-free-games");
        remappedFreeGameIds.set(sanitizedId, "steam-free-games");
        skippedGames.remappedFreeHub += 1;
        continue;
      }
    }

    if (
      g &&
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
        id: sanitizedId,
        slug: String(g.slug || sanitizedId).toLowerCase().replace(/[^a-z0-9-]/g, ""),
        entity_type: g.entity_type || "game",
        category: g.category,
        platforms: Array.isArray(g.platforms) && g.platforms.length ? g.platforms : ["iOS", "Android"],
        name: String(g.name).trim(),
        short_name: String(g.short_name).trim(),
        seo_keywords: g.seo_keywords.map((k) => String(k).trim()).filter(Boolean),
        developer: String(g.developer || "Official").trim(),
        official_url: sanitizeExternalUrl(g.official_url),
        redeem_url: sanitizeExternalUrl(g.redeem_url),
        redeem_url_template: sanitizeExternalUrl(g.redeem_url_template),
        ...(extractNaverLoungeId(g.official_url) || extractNaverLoungeId(g.redeem_url)
          ? { naver_lounge_id: extractNaverLoungeId(g.official_url) || extractNaverLoungeId(g.redeem_url) }
          : {}),
        summary: String(g.summary || `${g.short_name} 공식 쿠폰 및 입력 가이드입니다.`).trim(),
        description: String(g.description || `${g.name}의 최신 쿠폰 번호와 입력 방법을 안내합니다.`).trim(),
        reward_table: Array.isArray(g.reward_table) ? g.reward_table : [],
        redeem_steps: g.redeem_steps.map((s) => String(s).trim()),
        faqs: g.faqs.filter((f) => f?.q && f?.a),
        updated_at: nowIso,
      };
      existingIds.add(sanitized.id);
      candidateNewGames.push(sanitized);
    } else {
      skippedGames.invalidSchema += 1;
    }
  }

  const combinedMap = new Map([...games, ...candidateNewGames].map((g) => [g.id, g]));
  const coupons = [];
  const usedNewGameIds = new Set();

  for (const rawItem of rawCoupons) {
    if (!rawItem || !rawItem.title || !rawItem.reward_summary) {
      skippedCoupons.missingFields += 1;
      continue;
    }
    const rawGid = String(rawItem.game_id || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    const resolvedGameId =
      remappedFreeGameIds.get(rawItem.game_id) ||
      remappedFreeGameIds.get(rawGid) ||
      (combinedMap.has(rawItem.game_id) ? rawItem.game_id : rawGid);

    if (!combinedMap.has(resolvedGameId)) {
      skippedCoupons.unknownGameId += 1;
      continue;
    }
    const game = combinedMap.get(resolvedGameId);
    if (blockFreeGames && (game.category === "free-game" || resolvedGameId === "epic-games-store" || resolvedGameId === "steam-free-games")) {
      skippedCoupons.blockedFreeGame += 1;
      continue;
    }

    const safeCode = rawItem.code ? String(rawItem.code).trim() : null;
    if (safeCode && isUrlLikeCode(safeCode)) {
      skippedCoupons.invalidUrlCode += 1;
      continue;
    }
    if (requireCode && !isValidPublicCode(safeCode)) {
      skippedCoupons.missingCode += 1;
      continue;
    }

    // [P0-2d] AI 추출 코드가 실제 원문 텍스트에 존재하는지 검증 (hallucination 차단)
    if (safeCode && corpusUpper && !corpusUpper.includes(safeCode.toUpperCase())) {
      skippedCoupons.hallucinatedCode += 1;
      continue;
    }

    if (rawItem.expires_at) {
      const expMs = Date.parse(rawItem.expires_at);
      if (!Number.isNaN(expMs) && expMs <= nowMs) {
        skippedCoupons.expired += 1;
        continue;
      }
    }

    // [P0-1b] AI 추출 결과에 URL이 없을 때 official_url로 억지 채우는 fallback 제거
    const rawUrl = String(rawItem.source_url || "").trim();
    const validSourceUrl =
      sanitizeExternalUrl(rawUrl) ||
      sanitizeExternalUrl(groundingUrls[0]) ||
      null;

    if (requireSourceUrl && !validSourceUrl) {
      skippedCoupons.missingSourceUrl += 1;
      continue;
    }

    if (!game.official_url && validSourceUrl) {
      game.official_url = validSourceUrl;
    }
    if (!game.naver_lounge_id && validSourceUrl) {
      const loungeId = extractNaverLoungeId(validSourceUrl);
      if (loungeId) game.naver_lounge_id = loungeId;
    }

    const cleanCodeSlug = safeCode
      ? safeCode.toLowerCase().replace(/[^a-z0-9가-힣_-]/g, "")
      : String(Date.now());

    coupons.push({
      id: `${resolvedGameId}-${cleanCodeSlug || Date.now()}`,
      game_id: resolvedGameId,
      category: game.category,
      code: safeCode,
      offer_type: safeCode ? "redeem_code" : "free_claim",
      title: String(rawItem.title).trim(),
      reward_summary: String(rawItem.reward_summary).trim(),
      note: rawItem.note ? String(rawItem.note).trim() : "",
      starts_at: nowIso,
      expires_at: rawItem.expires_at && !Number.isNaN(Date.parse(rawItem.expires_at)) ? rawItem.expires_at : null,
      is_flash: Boolean(rawItem.is_flash ?? isFlash),
      status: "active",
      source_track: isFlash ? "flash_watcher" : "regular_scan",
      source_url: validSourceUrl,
      verified_at: nowIso,
    });
    usedNewGameIds.add(resolvedGameId);
  }

  // 유효한 쿠폰이 1건도 연결되지 않은 orphan new_games는 제외
  const newGames = [];
  for (const ng of candidateNewGames) {
    if (usedNewGameIds.has(ng.id)) {
      newGames.push(ng);
    } else {
      skippedGames.orphanNewGame += 1;
    }
  }

  console.log(
    `[${label}] raw=(new_games:${rawNewGames.length}, coupons:${rawCoupons.length}) -> accepted=(newGames:${newGames.length}, coupons:${coupons.length}) | skippedGames=${JSON.stringify(skippedGames)} skippedCoupons=${JSON.stringify(skippedCoupons)}`
  );

  return { newGames, coupons, rawCouponsCount: rawCoupons.length };
}

export async function discoverAndExtractWithGemini(
  candidates,
  games,
  { isFlash = false, batchSize = 30, maxCandidates = 30 } = {}
) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!apiKey) {
    console.log("[Gemini Extract] GEMINI_API_KEY not set; skipping AI code extraction & auto-discovery.");
    return { newGames: [], coupons: [] };
  }
  if (!candidates.length) {
    console.log("[Gemini Extract] 0 candidates; skipping AI call.");
    return { newGames: [], coupons: [] };
  }

  const targetCandidates = maxCandidates > 0 ? candidates.slice(0, maxCandidates) : candidates;
  const allNewGames = [];
  const allCoupons = [];
  const seenCouponKeys = new Set();
  const totalBatches = Math.ceil(targetCandidates.length / batchSize);

  for (let b = 0; b < totalBatches; b += 1) {
    const batch = targetCandidates.slice(b * batchSize, (b + 1) * batchSize);
    const nowIso = new Date().toISOString();
    const currentGames = [...games, ...allNewGames];
    const validGames = currentGames.map((g) => ({ id: g.id, name: g.short_name, category: g.category }));
    const prompt = `다음 공식 채널/뉴스/커뮤니티 RSS 항목에서 실제 확인된 게임 리딤코드나 무료 배포 정보를 추출해 줘.
현재 시각(UTC): ${nowIso}

[필수 추출 규칙]
1. 추측하거나 가짜 코드를 만들지 말고, 본문에 명확한 공용 리딤코드나 무료 배포 사실이 있을 때만 추출해.
2. 사전예약 1회용 코드, 개인별 난수 코드, 이미 만료된 과거 코드는 반드시 제외해.
3. [기존 등록 게임 목록]에 없는 처음 보는 국내/글로벌 게임이라도 공식 라운지·개발자 노트·생방송·쇼케이스·신뢰 게임 매체 등에서 유효한 공용 코드가 확인되면, new_games 배열에 해당 게임의 가이드 정보를 함께 생성(Auto-Discovery)해 줘(category는 "mobile-game", "pc-game", "free-game" 중 택1).
4. 단, 에픽게임즈 스토어 또는 스팀 100% 무료 배포 게임은 절대로 new_games에 별도 free-game 항목으로 생성하지 말고, 기존 "epic-games-store" 또는 "steam-free-games"로만 매핑해 줘(공식 스토어 API로 이미 자동 수집되므로 중복 생성 금지).

[기존 등록 게임 목록]
${JSON.stringify(validGames)}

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
      "official_url": "게임 공식 홈페이지 또는 공식 네이버 라운지 URL (모르면 null, codedropkr.com 사용 금지)",
      "redeem_url": "공식 웹 쿠폰 입력 페이지 URL (웹 입력창이 실제로 없는 인게임 전용 게임만 null)",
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
${JSON.stringify(batch)}`;

    const batchLabel = totalBatches > 1 ? `Gemini Extract ${b + 1}/${totalBatches}` : "Gemini Extract";
    console.log(
      `[${batchLabel}] sending ${batch.length}/${targetCandidates.length} candidate(s) (model=${model}, mode=${isFlash ? "flash" : "regular"})`
    );

    try {
      const parsed = await callGeminiJson(prompt, {
        retries: 2,
        timeoutMs: 25000,
        temperature: 0.1,
        label: totalBatches > 1 ? `Extract ${b + 1}/${totalBatches}` : "Extract",
      });
      if (!parsed) continue;

      const batchCorpus = batch
        .map((c) => `${c.title || ""} ${c.body || ""} ${c.snippet || ""} ${c.articleText || ""}`)
        .join("\n");
      const { newGames, coupons, rawCouponsCount } = processGeminiDiscoveryPayload(parsed, currentGames, {
        isFlash,
        label: batchLabel,
        requireCode: false,
        blockFreeGames: false,
        sourceCorpus: batchCorpus,
      });
      if (rawCouponsCount === 0) {
        console.log(
          `[${batchLabel}] 0 coupons returned from ${batch.length} candidate(s) (RSS 제목·요약에 실제 코드 미포함 또는 유효 코드 없음)`
        );
      }
      const existingNewIds = new Set(allNewGames.map((g) => g.id));
      for (const ng of newGames) {
        if (!existingNewIds.has(ng.id)) {
          existingNewIds.add(ng.id);
          allNewGames.push(ng);
        }
      }
      for (const c of coupons) {
        const dedupKey = `${c.game_id}::${String(c.code || "").toUpperCase()}`;
        if (seenCouponKeys.has(dedupKey)) continue;
        seenCouponKeys.add(dedupKey);
        allCoupons.push(c);
      }
    } catch (err) {
      console.warn(`[${batchLabel}] API failed (model=${model}): ${err.message}`);
    }
  }

  return { newGames: allNewGames, coupons: allCoupons };
}

export async function extractCouponsFromRadarPages(
  pages,
  games,
  { isFlash = false, batchSize = 5 } = {}
) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!apiKey) {
    console.log("[Radar Extract] GEMINI_API_KEY not set; skipping radar extraction.");
    return { newGames: [], coupons: [] };
  }
  if (!Array.isArray(pages) || !pages.length) {
    console.log("[Radar Extract] 0 radar pages fetched; skipping AI call.");
    return { newGames: [], coupons: [] };
  }

  const nowIso = new Date().toISOString();
  const todayKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const allNewGames = [];
  const allCoupons = [];
  const seenCouponKeys = new Set();

  const totalBatches = Math.ceil(pages.length / batchSize);
  for (let b = 0; b < totalBatches; b += 1) {
    const batch = pages.slice(b * batchSize, (b + 1) * batchSize);
    const currentGames = [...games, ...allNewGames];
    const validGames = currentGames.map((g) => ({
      id: g.id,
      name: g.short_name,
      category: g.category,
    }));

    const batchPayload = batch.map((p) => ({
      radar_source: p.radar_source,
      official_links: p.official_links,
      text: p.text,
    }));

    const prompt = `다음 공개 쿠폰 인덱스 페이지 텍스트에서 객관적 사실 정보(게임명, 현재 유효한 공용 쿠폰 코드, 보상, 만료일, 공식 출처 URL)만 추출해 줘.
현재 시각(UTC): ${nowIso} / 한국 날짜: ${todayKst}

[필수 추출·저작권 준수 규칙]
1. 상대 페이지의 설명 문장·가이드 글·FAQ 문구를 절대 복사하거나 그대로 옮기지 마. 사실 정보(게임명, 코드, 보상, 만료일, 공식 링크)만 추출하고, title·note 및 신규 게임 가이드 문구(summary, description, redeem_steps, faqs)는 모두 CodeDrop 자체의 간결한 한국어 문구로 새로 작성해.
2. 현재 사용 가능하며 만료일이 지나지 않은 공용 코드(code)만 추출해. 만료됨/종료됨 표기 코드, 과거 만료일 코드, 사전예약 1회용 코드, 개인 난수 코드는 반드시 제외해.
3. official_links나 본문에 게임사 공식 라운지·공식 공지·공식 사이트 URL이 있으면 source_url로 우선 채택해. 없으면 null로 둬.
4. 에픽게임즈 스토어 및 스팀 무료 배포 항목은 공식 API로 별도 수집하므로 new_games와 coupons에서 모두 제외해.
5. [기존 등록 게임 목록]에 없는 처음 보는 게임이라도 유효한 공용 코드가 확인되면 new_games에 CodeDrop 자체 템플릿 가이드 정보를 생성(Auto-Discovery)해 줘(category는 "mobile-game" 또는 "pc-game").

[기존 등록 게임 목록]
${JSON.stringify(validGames)}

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
      "official_url": "게임 공식 홈페이지 또는 공식 네이버 라운지 URL (모르면 null, codedropkr.com 사용 금지)",
      "redeem_url": "공식 웹 쿠폰 입력 페이지 URL (웹 입력창이 실제로 없는 인게임 전용 게임만 null)",
      "redeem_url_template": null,
      "summary": "CodeDrop 자체 한 줄 요약",
      "description": "CodeDrop 자체 간결한 소개 2문장",
      "reward_table": [{"item": "주요 재화", "typical_amount": "수량", "usage": "용도"}],
      "redeem_steps": ["1단계", "2단계", "3단계"],
      "faqs": [{"q": "자주 묻는 질문", "a": "간결한 답변"}]
    }
  ],
  "coupons": [
    {
      "game_id": "기존 또는 new_games에 추가한 id",
      "code": "실제 확인된 공용 리딤코드 (필수)",
      "title": "짧은 한국어 제목 (새로 작성)",
      "reward_summary": "보상 요약 (한국어)",
      "expires_at": "ISO 8601 +09:00 형식 또는 null (명시된 경우만)",
      "is_flash": ${isFlash ? "true" : "false"},
      "note": "사용 조건 한 줄 요약 (새로 작성)",
      "source_url": "공식 출처 URL 또는 null"
    }
  ]
}

페이지 목록:
${JSON.stringify(batchPayload)}`;

    const label = `Radar Extract ${b + 1}/${totalBatches}`;
    console.log(`[${label}] sending ${batch.length} page(s) (model=${model})`);

    try {
      const parsed = await callGeminiJson(prompt, {
        retries: 2,
        timeoutMs: 30000,
        temperature: 0.1,
        label,
      });
      if (!parsed) continue;

      const radarCorpus = batchPayload.map((p) => p.text || "").join("\n");
      const { newGames, coupons } = processGeminiDiscoveryPayload(parsed, currentGames, {
        isFlash,
        label,
        requireCode: true,
        requireSourceUrl: false,
        blockFreeGames: true,
        sourceCorpus: radarCorpus,
      });

      const existingNewIds = new Set(allNewGames.map((g) => g.id));
      for (const ng of newGames) {
        if (!existingNewIds.has(ng.id)) {
          existingNewIds.add(ng.id);
          allNewGames.push(ng);
        }
      }

      for (const c of coupons) {
        const dedupKey = `${c.game_id}::${String(c.code || "").toUpperCase()}`;
        if (seenCouponKeys.has(dedupKey)) continue;
        seenCouponKeys.add(dedupKey);
        allCoupons.push(c);
      }
    } catch (err) {
      console.warn(`[${label}] API failed (model=${model}): ${err.message}`);
    }
  }

  console.log(
    `[Radar Extract] total across ${pages.length} page(s): newGames=${allNewGames.length}, coupons=${allCoupons.length}`
  );
  for (const ng of allNewGames) {
    console.log(`  [Radar New Game] ${ng.id} (${ng.name})`);
  }
  for (const c of allCoupons) {
    console.log(`  [Radar Coupon] ${c.game_id} / ${c.code} (${c.reward_summary})`);
  }

  return { newGames: allNewGames, coupons: allCoupons };
}

export async function extractCouponsWithGemini(candidates, games, opts = {}) {
  const { coupons } = await discoverAndExtractWithGemini(candidates, games, opts);
  return coupons;
}

function extractEpicCoverImage(el) {
  const images = Array.isArray(el?.keyImages) ? el.keyImages : [];
  const preferredTypes = [
    "OfferImageWide",
    "DieselStoreFrontWide",
    "DieselGameBoxWide",
    "Featured",
    "Thumbnail",
  ];
  for (const t of preferredTypes) {
    const hit = images.find((img) => img?.type === t && /^https?:\/\//i.test(img?.url || ""));
    if (hit) return hit.url;
  }
  const fallback = images.find((img) => /^https?:\/\//i.test(img?.url || ""));
  return fallback ? fallback.url : null;
}

function toKstIso(ms) {
  const kst = new Date(ms + 9 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}T${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}:${pad(kst.getUTCSeconds())}+09:00`;
}

function fallbackNextEpicRefreshMs(nowMs = Date.now()) {
  const d = new Date(nowMs);
  // Next 16:00 UTC (01:00 KST)
  const candidate = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16, 0, 0, 0));
  if (candidate.getTime() <= nowMs) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }
  const m = candidate.getUTCMonth() + 1;
  const day = candidate.getUTCDate();
  const isHolidaySeason = (m === 12 && day >= 15) || (m === 1 && day <= 5);
  if (isHolidaySeason) return candidate.getTime();

  // Regular weekly: Thursday 16:00 UTC (Friday 01:00 KST)
  while (candidate.getUTCDay() !== 4) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }
  return candidate.getTime();
}

function updateEpicNextEvent(elements, syncedTitles, nowMs = Date.now()) {
  const eventsPath = path.join(ROOT, "data/events.json");
  if (!fs.existsSync(eventsPath)) return null;

  const futureCandidates = [];
  for (const t of syncedTitles || []) {
    const ms = Date.parse(t.endDate || "");
    if (!Number.isNaN(ms) && ms > nowMs) futureCandidates.push(ms);
  }
  for (const el of elements || []) {
    const upcomingGroups = el?.promotions?.upcomingPromotionalOffers || [];
    for (const g of upcomingGroups) {
      for (const offer of g?.promotionalOffers || []) {
        if (offer?.discountSetting?.discountPercentage !== 0) continue;
        const ms = Date.parse(offer.startDate || "");
        if (!Number.isNaN(ms) && ms > nowMs) futureCandidates.push(ms);
      }
    }
  }

  const nextMs = futureCandidates.length > 0 ? Math.min(...futureCandidates) : fallbackNextEpicRefreshMs(nowMs);
  if (nextMs <= nowMs) return null;

  const events = JSON.parse(fs.readFileSync(eventsPath, "utf8"));
  const target = events.find((e) => e.id === "epic-daily-free-next");
  if (!target) return null;

  const curMs = Date.parse(target.date || "");
  if (!Number.isNaN(curMs) && curMs > nowMs && curMs <= nextMs) {
    return target.date;
  }

  const nextDateIso = toKstIso(nextMs);
  target.date = nextDateIso;
  const isDaily = nextMs - nowMs <= 36 * 3600 * 1000;
  target.note = isDaily
    ? "홀리데이 기간 매일 01:00 KST (16:00 UTC) 교체"
    : "매주 금요일 01:00 KST (16:00 UTC) 교체";

  fs.writeFileSync(eventsPath, JSON.stringify(events, null, 2) + "\n", "utf8");
  console.log(`[Epic Next Event] updated data/events.json -> ${nextDateIso}`);
  return nextDateIso;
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
    const coverImage = extractEpicCoverImage(el);

    activeEpicIds.add(id);
    syncedTitles.push({ title: el.title, titleKo, endDate: activeOffer.endDate, claimUrl, image: coverImage });

    upsertCoupon(coupons, {
      id,
      game_id: "epic-games-store",
      category: "free-game",
      code: null,
      offer_type: "free_claim",
      title: `에픽 무료 배포 - ${el.title}`,
      ...(titleKo ? { title_ko: titleKo } : {}),
      ...(coverImage ? { image: coverImage } : {}),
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

  updateEpicNextEvent(elements, syncedTitles, nowMs);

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
