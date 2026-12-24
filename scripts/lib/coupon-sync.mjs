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
    const preferIncoming = incomingOfficial || !isOfficialFreeEntry(existing);
    if (preferIncoming) {
      coupons[primaryIdx] = {
        ...existing,
        ...incoming,
        id: incomingOfficial ? incoming.id : existing.id,
        title_ko: incoming.title_ko || existing.title_ko,
      };
    } else {
      coupons[primaryIdx] = {
        ...incoming,
        ...existing,
        title_ko: existing.title_ko || incoming.title_ko,
      };
    }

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

function parseJsonFromText(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) throw new Error("empty response text");

  try {
    return JSON.parse(trimmed);
  } catch {}

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {}
  }

  const firstBracket = trimmed.indexOf("[");
  const lastBracket = trimmed.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    try {
      return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1));
    } catch {}
  }

  throw new Error(`invalid JSON | raw=${trimmed.slice(0, 300)}`);
}

export async function callGeminiWithGoogleSearch(
  prompt,
  {
    model = process.env.GEMINI_SEARCH_MODEL || "gemini-2.5-flash-lite",
    retries = 2,
    timeoutMs = 30000,
    temperature = 0.1,
    label = "Search",
  } = {}
) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { parsed: null, groundingUrls: [] };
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
          tools: [{ google_search: {} }],
          generationConfig: { temperature },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 503 || res.status === 429) {
        const errBody = await res.text().catch(() => "");
        lastErr = new Error(`Gemini HTTP ${res.status} (model=${model}): ${errBody.slice(0, 300)}`);
        if (attempt < retries) {
          const waitMs = 1500 * (attempt + 1);
          console.warn(
            `[Gemini Search:${label} retry ${attempt + 1}/${retries}] HTTP ${res.status} (model=${model}), waiting ${waitMs}ms...`
          );
          await sleep(waitMs);
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`Gemini HTTP ${res.status} (model=${model}): ${errBody.slice(0, 300)}`);
      }

      const data = await res.json();
      const cand = data?.candidates?.[0] || {};
      const parts = cand?.content?.parts || [];
      const rawText = parts.map((p) => p?.text || "").join("\n").trim();

      const chunks = cand?.groundingMetadata?.groundingChunks || [];
      const seenUris = new Set();
      const groundingSources = [];
      for (const ch of chunks) {
        const uri = ch?.web?.uri;
        if (uri && !seenUris.has(uri)) {
          seenUris.add(uri);
          groundingSources.push({ title: ch?.web?.title || "", uri });
        }
      }
      const groundingUrls = groundingSources.map((s) => s.uri);

      console.log(
        `[Gemini Search:${label}] HTTP ${res.status} OK (model=${model}, ${Date.now() - startMs}ms, groundingChunks=${groundingSources.length})`
      );
      for (const src of groundingSources.slice(0, 8)) {
        console.log(`  [Grounding Source] ${src.title ? `${src.title} -> ` : ""}${src.uri}`);
      }

      try {
        const parsed = parseJsonFromText(rawText);
        return { parsed, groundingUrls };
      } catch (parseErr) {
        console.warn(`[Gemini Search:${label}] parse failed (model=${model}): ${parseErr.message}`);
        return { parsed: null, groundingUrls };
      }
    } catch (err) {
      lastErr = err;
      if (attempt < retries && /503|429|timeout/i.test(String(err?.message || ""))) {
        const waitMs = 1500 * (attempt + 1);
        console.warn(
          `[Gemini Search:${label} retry ${attempt + 1}/${retries}] (model=${model}) ${err.message}, waiting ${waitMs}ms...`
        );
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function callGeminiJson(
  prompt,
  { retries = 2, timeoutMs = 25000, temperature = 0.1, label = "" } = {}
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
          const waitMs = 1500 * (attempt + 1);
          console.warn(`[Gemini retry ${attempt + 1}/${retries}] HTTP ${res.status} (model=${model}), waiting ${waitMs}ms...`);
          await sleep(waitMs);
          continue;
        }
        throw lastErr;
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`Gemini HTTP ${res.status} (model=${model}): ${errBody.slice(0, 300)}`);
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
      if (attempt < retries && /503|429|timeout/i.test(String(err?.message || ""))) {
        const waitMs = 1500 * (attempt + 1);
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

function isValidPublicCode(code) {
  if (!code) return false;
  const s = String(code).trim();
  if (s.length < 3 || s.length > 64) return false;
  if (INVALID_CODE_PLACEHOLDERS.has(s.toLowerCase())) return false;
  if (/\s{2,}/.test(s)) return false;
  return true;
}

function processGeminiDiscoveryPayload(
  parsed,
  games,
  {
    isFlash = false,
    label = "Gemini Extract",
    requireCode = false,
    blockFreeGames = false,
    groundingUrls = [],
  } = {}
) {
  const validCategories = new Set(["mobile-game", "pc-game", "free-game"]);
  const existingIds = new Set(games.map((g) => g.id));
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const rawNewGames = Array.isArray(parsed?.new_games) ? parsed.new_games : [];
  const rawCoupons = Array.isArray(parsed?.coupons) ? parsed.coupons : [];

  const skippedGames = { alreadyExists: 0, remappedFreeHub: 0, invalidSchema: 0, orphanNewGame: 0 };
  const skippedCoupons = {
    missingFields: 0,
    missingCode: 0,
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
    if (requireCode && !isValidPublicCode(safeCode)) {
      skippedCoupons.missingCode += 1;
      continue;
    }

    if (rawItem.expires_at) {
      const expMs = Date.parse(rawItem.expires_at);
      if (!Number.isNaN(expMs) && expMs <= nowMs) {
        skippedCoupons.expired += 1;
        continue;
      }
    }

    const rawUrl = String(rawItem.source_url || "").trim();
    const validSourceUrl = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : groundingUrls[0] || game.official_url;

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

export async function discoverAndExtractWithGemini(candidates, games, { isFlash = false } = {}) {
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

  const batch = candidates.slice(0, 30);
  const nowIso = new Date().toISOString();
  const validGames = games.map((g) => ({ id: g.id, name: g.short_name, category: g.category }));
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
${JSON.stringify(batch)}`;

  console.log(
    `[Gemini Extract] sending ${batch.length}/${candidates.length} candidate(s) (model=${model}, mode=${isFlash ? "flash" : "regular"})`
  );

  try {
    const parsed = await callGeminiJson(prompt, {
      retries: 2,
      timeoutMs: 25000,
      temperature: 0.1,
      label: "Extract",
    });
    if (!parsed) return { newGames: [], coupons: [] };

    const { newGames, coupons, rawCouponsCount } = processGeminiDiscoveryPayload(parsed, games, {
      isFlash,
      label: "Gemini Extract",
      requireCode: false,
      blockFreeGames: false,
    });
    if (rawCouponsCount === 0) {
      console.log(
        `[Gemini Extract] 0 coupons returned from ${batch.length} candidate(s) (RSS 제목·요약에 실제 코드 미포함 또는 유효 코드 없음)`
      );
    }
    return { newGames, coupons };
  } catch (err) {
    console.warn(`[Gemini Extract] API failed (model=${model}): ${err.message}`);
    return { newGames: [], coupons: [] };
  }
}

export async function discoverCouponsWithGoogleSearch(games, { isFlash = false } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_SEARCH_MODEL || "gemini-2.5-flash-lite";
  if (!apiKey) {
    console.log("[Gemini Search] GEMINI_API_KEY not set; skipping Google Search Grounding pass.");
    return { newGames: [], coupons: [] };
  }

  const nowIso = new Date().toISOString();
  const todayKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

  const searchPasses = [
    {
      label: "kr-lounge-devnote",
      topic:
        `오늘(${todayKst}) 기준 최근 7일 이내 국내 모바일·PC 게임의 공식 네이버 게임 라운지(game.naver.com), 개발자 노트, 쇼케이스/생방송, 공식 공지에서 새로 공개되어 현재 사용 가능한 공용 쿠폰·리딤코드·교환코드를 구글 검색으로 찾아 추출해 줘.`,
    },
    {
      label: "kr-mobile-pc",
      topic:
        `오늘(${todayKst}) 기준 최근 7일 이내 국내에서 인기 있는 모바일 RPG·서브컬처·MMORPG·PC 게임에서 배포된 최신 공용 쿠폰번호·리딤코드(공식 커뮤니티, 게임 매체 등에서 확인된 현재 유효 공용 코드)를 구글 검색으로 찾아 추출해 줘.`,
    },
    {
      label: "global-subculture-rpg",
      topic:
        `As of ${todayKst}, search Google for newly released (within the last 7 days) and currently active public redeem codes / gift codes for popular global mobile, gacha, subculture, and RPG games from official livestreams, developer notes, or trusted gaming media. Return Korean titles and reward summaries.`,
    },
  ];

  const allNewGames = [];
  const allCoupons = [];
  const seenCouponKeys = new Set();

  for (const pass of searchPasses) {
    const currentGames = [...games, ...allNewGames];
    const validGames = currentGames.map((g) => ({
      id: g.id,
      name: g.short_name,
      category: g.category,
    }));

    const prompt = `${pass.topic}
현재 시각(UTC): ${nowIso} / 한국 날짜: ${todayKst}

[엄격한 검증·환각 방지 규칙]
1. 반드시 Google Search 결과에서 실제로 확인된 공용 리딤코드(code), 보상(reward_summary), 출처 URL(source_url)이 모두 확인된 항목만 반환해. 코드를 추측·변형·생성하는 것은 절대 금지.
2. 사전예약 1회용 코드, 개인별 난수 코드, 이미 만료된 과거 코드는 반드시 제외해.
3. 에픽게임즈 스토어 및 스팀 무료 배포 게임은 공식 API로 별도 수집하므로 new_games와 coupons에서 모두 제외해.
4. [기존 등록 게임 목록]에 없는 처음 보는 게임이라도 공식/신뢰 출처에서 유효한 공용 코드가 확인되면 new_games에 가이드 정보를 함께 생성(Auto-Discovery)해 줘(category는 "mobile-game" 또는 "pc-game").
5. 설명 문장 없이 아래 JSON 객체 형식만 순수 JSON으로 출력해. 확인된 유효 코드가 없으면 {"new_games": [], "coupons": []}를 반환해.

[기존 등록 게임 목록]
${JSON.stringify(validGames)}

반환 JSON 스키마:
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
      "code": "실제 확인된 공용 리딤코드 (필수)",
      "title": "짧은 한국어 제목",
      "reward_summary": "보상 요약 (한국어)",
      "expires_at": "ISO 8601 +09:00 형식 또는 null (출처에 명시된 경우만)",
      "is_flash": ${isFlash ? "true" : "false"},
      "note": "사용 조건 한 줄 요약",
      "source_url": "실제 검색 출처 URL"
    }
  ]
}`;

    try {
      const { parsed, groundingUrls } = await callGeminiWithGoogleSearch(prompt, {
        model,
        retries: 2,
        timeoutMs: 30000,
        temperature: 0.1,
        label: pass.label,
      });
      if (!parsed) continue;

      const { newGames, coupons } = processGeminiDiscoveryPayload(parsed, currentGames, {
        isFlash,
        label: `Gemini Search:${pass.label}`,
        requireCode: true,
        blockFreeGames: true,
        groundingUrls,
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
      console.warn(`[Gemini Search:${pass.label}] API failed (model=${model}): ${err.message}`);
    }
  }

  console.log(
    `[Gemini Search] total across ${searchPasses.length} pass(es): newGames=${allNewGames.length}, coupons=${allCoupons.length}`
  );
  return { newGames: allNewGames, coupons: allCoupons };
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
