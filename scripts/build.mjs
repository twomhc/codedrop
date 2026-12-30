import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const SITE_URL = (process.env.SITE_URL || "https://codedropkr.com").replace(/\/+$/, "");
const BUILD_VER = Date.now().toString(36);

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function writeOut(relPath, content) {
  const full = path.join(DIST, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function copyDir(srcRel, destRel) {
  const src = path.join(ROOT, srcRel);
  const dest = path.join(DIST, destRel);
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(path.join(srcRel, entry.name), path.join(destRel, entry.name));
    else fs.copyFileSync(s, d);
  }
}

function josa(word, withBatchim, withoutBatchim) {
  const str = String(word ?? "").trim();
  const code = str.charCodeAt(str.length - 1);
  if (code >= 0xac00 && code <= 0xd7a3) {
    return (code - 0xac00) % 28 !== 0 ? withBatchim : withoutBatchim;
  }
  return withBatchim;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getStatus(coupon, nowMs = Date.now()) {
  if (coupon.status === "expired") return "expired";
  if (coupon.expires_at) {
    const expMs = Date.parse(coupon.expires_at);
    if (!Number.isNaN(expMs)) {
      const diff = expMs - nowMs;
      if (diff <= 0) return "expired";
      if (coupon.is_flash || diff <= 24 * 3600 * 1000) return "expiring";
    }
  }
  return coupon.is_flash ? "expiring" : "active";
}

function formatDisplayTitle(coupon) {
  const rawTitle = String(coupon?.title || "").trim();
  const ko = String(coupon?.title_ko || "").trim();
  if (!ko || rawTitle.includes(ko)) return rawTitle;
  const prefixMatch = rawTitle.match(/^(에픽\s*무료\s*배포|스팀\s*100%\s*무료\s*DLC|스팀\s*무료\s*배포)\s*-\s*(.+)$/i);
  if (prefixMatch) {
    return `${prefixMatch[1]} - ${ko} (${prefixMatch[2].trim()})`;
  }
  return `${ko} (${rawTitle})`;
}

function sanitizeHttpsUrl(url) {
  const raw = String(url || "").trim();
  if (!/^https:\/\//i.test(raw)) return null;
  return raw;
}

function isExternalOfficialUrl(url) {
  const safe = sanitizeHttpsUrl(url);
  if (!safe) return false;
  return !/^https:\/\/(www\.)?(codedropkr\.com|codedrop\.pages\.dev)(\/|$)/i.test(safe);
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

function isOfficialSourceUrl(url) {
  const safe = sanitizeHttpsUrl(url);
  if (!safe) return false;
  try {
    const host = new URL(safe).hostname.toLowerCase();
    return OFFICIAL_SOURCE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

function buildAction(coupon, game, { preferGuide = false } = {}) {
  const safeClaim = sanitizeHttpsUrl(coupon.claim_url);
  const safeRedeem = sanitizeHttpsUrl(game?.redeem_url);
  const safeOfficial = isExternalOfficialUrl(game?.official_url) ? sanitizeHttpsUrl(game?.official_url) : null;
  if (coupon.offer_type === "free_claim") {
    if (game?.category === "ai-subscription") {
      if (preferGuide) {
        return {
          href: `/guide/${game?.slug || coupon.game_id}/`,
          label: "혜택 가이드 보기",
          external: false,
        };
      }
      return {
        href: safeClaim || safeRedeem || safeOfficial || `/guide/${game?.slug || coupon.game_id}/`,
        label: "공식 요금제·안내",
        external: Boolean(safeClaim || safeRedeem || safeOfficial),
      };
    }
    return {
      href: safeClaim || safeRedeem || safeOfficial || `/guide/${game?.slug || coupon.game_id}/`,
      label: "무료 받기 바로가기",
      external: Boolean(safeClaim || safeRedeem || safeOfficial),
    };
  }
  const safeTemplate = sanitizeHttpsUrl(game?.redeem_url_template);
  if (safeTemplate && coupon.code) {
    return {
      href: safeTemplate.replace("{code}", encodeURIComponent(coupon.code)),
      label: "바로 입력하기",
      external: true,
    };
  }
  if (safeRedeem) {
    return {
      href: safeRedeem,
      label: "바로 입력하기",
      external: true,
    };
  }
  return {
    href: `/guide/${game?.slug || coupon.game_id}/#redeem-guide`,
    label: "입력 방법 보기",
    external: false,
  };
}

const KST_PARTS_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function getKstParts(ms) {
  const parts = KST_PARTS_FMT.formatToParts(new Date(ms));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return map;
}

function formatStaticDeadline(coupon) {
  if (!coupon.expires_at) {
    return coupon.is_permanent ? "상시" : "기한 미정";
  }
  const expMs = Date.parse(coupon.expires_at);
  if (Number.isNaN(expMs)) return coupon.is_permanent ? "상시" : "기한 미정";
  if (expMs <= Date.now()) return "만료됨";
  const p = getKstParts(expMs);
  return `${p.month}/${p.day} ${p.hour}:${p.minute} 마감`;
}

function formatVerifiedMmDd(coupon) {
  const raw = coupon.last_checked_at || coupon.verified_at || coupon.updated_at;
  if (!raw) return "";
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return "";
  const p = getKstParts(ms);
  return `${p.month}/${p.day} 확인`;
}

function formatCheckedBadgeHtml(coupon) {
  const raw = coupon.last_checked_at || coupon.verified_at || coupon.updated_at;
  if (!raw) return "";
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return "";
  const p = getKstParts(ms);
  return `<span class="badge badge-checked" title="마지막 확인일">확인 ${p.month}/${p.day}</span>`;
}

function formatServerBadgeHtml(coupon) {
  const raw = String(coupon.server || coupon.region || "").trim();
  if (!raw) return "";
  const key = raw.toLowerCase();
  const labelMap = {
    kr: "한섭",
    korea: "한섭",
    kor: "한섭",
    한국: "한섭",
    한국서버: "한섭",
    한섭: "한섭",
    global: "글섭",
    gl: "글섭",
    glb: "글섭",
    글로벌: "글섭",
    글로벌서버: "글섭",
    글섭: "글섭",
    jp: "일섭",
    japan: "일섭",
    일본: "일섭",
    일섭: "일섭",
    asia: "아시아",
    아시아: "아시아",
    na: "북미",
    us: "북미",
    북미: "북미",
    eu: "유럽",
    유럽: "유럽",
    tw: "대만",
    대만: "대만",
    cn: "중섭",
    중국: "중섭",
    중섭: "중섭",
  };
  const label = labelMap[key] || raw;
  return `<span class="badge badge-server">${escapeHtml(label)}</span>`;
}

function formatSourceLabel(url) {
  const safe = sanitizeHttpsUrl(url);
  if (!safe) return "";
  try {
    const host = new URL(safe).hostname.toLowerCase();
    if (host === "game.naver.com" || host.endsWith(".game.naver.com")) return "네이버 라운지";
    if (host === "store.epicgames.com" || host.endsWith(".epicgames.com")) return "에픽 스토어";
    if (host === "store.steampowered.com" || host.endsWith(".steampowered.com")) return "스팀 스토어";
    return isOfficialSourceUrl(safe) ? "공식 출처" : "참고 출처";
  } catch {
    return "참고 출처";
  }
}

function renderTrustRow(coupon) {
  const checkedLabel = formatVerifiedMmDd(coupon);
  const srcUrl = sanitizeHttpsUrl(coupon.source_url) || "";
  const srcLabel = formatSourceLabel(srcUrl);
  if (!checkedLabel && !srcUrl) return "";
  return `
      <div class="coupon-trust-row">
        ${checkedLabel ? `<span class="trust-date-badge">✓ ${escapeHtml(checkedLabel)}</span>` : "<span></span>"}
        ${srcUrl ? `<a class="trust-source-link${isOfficialSourceUrl(srcUrl) ? "" : " is-ref"}" href="${escapeHtml(srcUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(srcLabel)} ↗</a>` : ""}
      </div>`;
}

function renderCouponCard(coupon, game, catLabel, opts = {}) {
  const status = getStatus(coupon);
  const action = buildAction(coupon, game, opts);
  const statusBadge =
    status === "expiring"
      ? `<span class="badge badge-flash">긴급 마감 임박</span>`
      : status === "expired"
        ? `<span class="badge badge-expired">만료됨</span>`
        : `<span class="badge badge-active">진행 중</span>`;
  const checkedBadge = formatCheckedBadgeHtml(coupon);
  const serverBadge = formatServerBadgeHtml(coupon);

  const codeBox =
    coupon.offer_type === "redeem_code" && coupon.code
      ? `<div class="code-box"><span>${escapeHtml(coupon.code)}</span></div>`
      : "";

  const actions =
    coupon.offer_type === "redeem_code" && coupon.code
      ? `
        <div class="card-actions">
          <button type="button" class="btn btn-secondary js-copy-btn" data-code="${escapeHtml(coupon.code)}">코드 복사</button>
          <a class="btn btn-primary${action.external ? " js-copy-go-btn" : ""}" ${action.external ? `data-code="${escapeHtml(coupon.code)}" ` : ""}href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
        </div>
      `
      : `
        <div class="card-actions single">
          <a class="btn btn-primary" href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
        </div>
      `;

  return `
    <article class="coupon-card is-${status}">
      <div class="card-top">
        <a class="game-link" href="/guide/${escapeHtml(game?.slug || coupon.game_id)}/">${escapeHtml(game?.short_name || coupon.game_id)}</a>
        <div class="badge-group">
          ${statusBadge}
          <span class="badge badge-category">${escapeHtml(catLabel)}</span>
          ${checkedBadge}
          ${serverBadge}
        </div>
      </div>
      <h3 class="coupon-title">${escapeHtml(formatDisplayTitle(coupon))}</h3>
      <p class="coupon-reward">${escapeHtml(coupon.reward_summary)}</p>
      ${coupon.note ? `<p class="coupon-note">${escapeHtml(coupon.note)}</p>` : ""}
      <div class="countdown-row">
        <span>남은 시간</span>
        <span class="countdown-timer" data-countdown="${escapeHtml(coupon.expires_at || "")}" data-permanent="${coupon.is_permanent ? "true" : "false"}">${escapeHtml(formatStaticDeadline(coupon))}</span>
      </div>
      ${renderTrustRow(coupon)}
      ${codeBox}
      ${actions}
    </article>
  `;
}

function buildSeoCopy(game, gameCoupons = []) {
  const kws = Array.isArray(game.seo_keywords) ? game.seo_keywords.filter(Boolean) : [];
  const koTitles = gameCoupons
    .map((c) => c.title_ko)
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .slice(0, 3);
  const kw0 = kws[0] || `${game.short_name} 쿠폰`;
  const kw1 = kws[1] || `${game.short_name} 리딤코드`;
  const kw2 = kws[2] || kw1;
  const kw3 = kws[3] || kw0;

  const koSuffix = koTitles.length ? ` (${koTitles.join(", ")})` : "";
  const title =
    kw0 !== kw1
      ? `${kw1} · ${kw0}${koSuffix} 모음 및 입력 방법 | CodeDrop`
      : `${game.short_name} 리딤코드 · 쿠폰${koSuffix} 및 입력 가이드 | CodeDrop`;

  const description = `${game.summary} ${koTitles.length ? `${koTitles.join(", ")} 등 ` : ""}${kw0}, ${kw2} 확인부터 보상 수령 방법까지 한눈에 정리했습니다.`;
  const activeCouponsTitle = `사용 가능한 ${kw1} · ${kw0}`;
  const activeCnt = gameCoupons.filter((c) => getStatus(c) !== "expired").length;
  const expiredCnt = gameCoupons.length - activeCnt;
  const seoIntroHtml = `<div class="seo-intro"><p>최신 <strong>${escapeHtml(kw2)}</strong>${josa(kw2, "과", "와")} <strong>${escapeHtml(kw3)}</strong> 등 현재 적용 가능한 ${escapeHtml(game.short_name)} 혜택을 실시간 남은 시간과 함께 확인하세요. 현재 진행 중인 혜택은 <strong>${activeCnt}건</strong>(만료 기록 ${expiredCnt}건)이며, 모든 코드는 공식 공지·방송·스토어 API 기준으로 검증됩니다. 입력 시 대소문자 구분 및 계정당 1회 제한·서버 조건을 함께 확인해 주세요.</p></div>`;
  const redeemSectionTitle = `${game.short_name} 입력 방법 (${kw0} 등록 가이드)`;
  const faqSectionTitle = `${game.short_name} 자주 묻는 질문 · ${kw1} 수령 팁`;

  return {
    title,
    description,
    activeCouponsTitle,
    seoIntroHtml,
    redeemSectionTitle,
    faqSectionTitle,
  };
}

const KST_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const KST_TIME_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const KST_WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function kstDateKey(ms) {
  return KST_DATE_FMT.format(new Date(ms));
}

function kstWeekday(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function kstDayDiff(targetMs, nowMs = Date.now()) {
  const a = Date.parse(`${kstDateKey(targetMs)}T00:00:00+09:00`);
  const b = Date.parse(`${kstDateKey(nowMs)}T00:00:00+09:00`);
  return Math.round((a - b) / 86400000);
}

function ddayLabel(targetMs, nowMs = Date.now()) {
  const diff = kstDayDiff(targetMs, nowMs);
  if (diff < 0) return "마감됨";
  if (diff === 0) return "오늘 마감";
  return `D-${diff}`;
}

function kstDateLabel(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일 (${KST_WEEKDAYS[kstWeekday(dateKey)]})`;
}

function kstTimeLabel(ms) {
  return KST_TIME_FMT.format(new Date(ms));
}

const FREE_STORE_IDS = ["epic-games-store", "steam-free-games"];
const POPULAR_GAME_ORDER = ["genshin-impact", "honkai-star-rail", "zenless-zone-zero", "wuthering-waves", "lost-ark"];

function sortByExpiry(list) {
  return [...list].sort((a, b) => {
    const ae = a.expires_at ? Date.parse(a.expires_at) : Number.POSITIVE_INFINITY;
    const be = b.expires_at ? Date.parse(b.expires_at) : Number.POSITIVE_INFINITY;
    return ae - be;
  });
}

function buildRelatedPerksHtml(currentGame, { coupons, games, gameMap }) {
  const nowMs = Date.now();
  const activeByGame = new Map();
  for (const c of coupons) {
    if (getStatus(c, nowMs) === "expired") continue;
    if (!activeByGame.has(c.game_id)) activeByGame.set(c.game_id, []);
    activeByGame.get(c.game_id).push(c);
  }

  const cards = [];

  // 1) 진행 중인 스팀·에픽 무료 배포 (현재 페이지의 스토어는 제외)
  for (const storeId of FREE_STORE_IDS) {
    if (storeId === currentGame.id) continue;
    const store = gameMap.get(storeId);
    const list = activeByGame.get(storeId) || [];
    if (!store || list.length === 0) continue;
    const top = sortByExpiry(list)[0];
    const expMs = top.expires_at ? Date.parse(top.expires_at) : NaN;
    const hasExpiry = !Number.isNaN(expMs);
    const ddayHtml = hasExpiry
      ? `<span class="perk-dday ${kstDayDiff(expMs, nowMs) <= 1 ? "is-urgent" : ""}">${escapeHtml(ddayLabel(expMs, nowMs))}</span>`
      : "";
    cards.push(`
      <a class="perk-card perk-card-free" href="/guide/${escapeHtml(store.slug)}/" data-related="free-store">
        <div class="perk-top">
          <span class="perk-game">${escapeHtml(store.short_name)}</span>
          <span class="perk-badges">${ddayHtml}<span class="badge badge-active">진행 중 ${list.length}건</span></span>
        </div>
        <strong class="perk-title">${escapeHtml(top.title_ko || formatDisplayTitle(top))}</strong>
        <p class="perk-reward">${escapeHtml(top.reward_summary)}</p>
        <span class="perk-cta">무료 배포 전체 보기 &rarr;</span>
      </a>
    `);
  }

  // 2) 진행 중 쿠폰이 있는 다른 게임 최대 3개 (7일 내 임박 → 인기 순 → 마감 임박 순)
  const HOT_WINDOW = 7 * 86400000;
  const others = games
    .filter((g) => g.id !== currentGame.id && !FREE_STORE_IDS.includes(g.id) && (activeByGame.get(g.id) || []).length > 0)
    .map((g) => {
      const list = activeByGame.get(g.id);
      const expiries = list
        .filter((c) => c.expires_at)
        .map((c) => Date.parse(c.expires_at))
        .filter((n) => !Number.isNaN(n));
      const soonest = expiries.length ? Math.min(...expiries) : Number.POSITIVE_INFINITY;
      const popIdx = POPULAR_GAME_ORDER.indexOf(g.id);
      return { game: g, list, soonest, popIdx: popIdx === -1 ? 99 : popIdx };
    })
    .sort((a, b) => {
      const aHot = a.soonest !== Number.POSITIVE_INFINITY && a.soonest - nowMs <= HOT_WINDOW;
      const bHot = b.soonest !== Number.POSITIVE_INFINITY && b.soonest - nowMs <= HOT_WINDOW;
      if (aHot !== bHot) return aHot ? -1 : 1;
      if (aHot && bHot && a.soonest !== b.soonest) return a.soonest - b.soonest;
      if (a.popIdx !== b.popIdx) return a.popIdx - b.popIdx;
      if (a.soonest !== b.soonest) return a.soonest - b.soonest;
      return b.list.length - a.list.length;
    })
    .slice(0, 3);

  for (const { game, list, soonest } of others) {
    const top = sortByExpiry(list)[0];
    const ddayHtml =
      soonest !== Number.POSITIVE_INFINITY
        ? `<span class="perk-dday ${kstDayDiff(soonest, nowMs) <= 3 ? "is-urgent" : ""}">${escapeHtml(ddayLabel(soonest, nowMs))}</span>`
        : "";
    cards.push(`
      <a class="perk-card" href="/guide/${escapeHtml(game.slug)}/" data-related="game">
        <div class="perk-top">
          <span class="perk-game">${escapeHtml(game.short_name)}</span>
          <span class="perk-badges">${ddayHtml}<span class="badge badge-active">진행 중 ${list.length}건</span></span>
        </div>
        <strong class="perk-title">${escapeHtml(top.title_ko || formatDisplayTitle(top))}</strong>
        <p class="perk-reward">${escapeHtml(top.reward_summary)}</p>
        <span class="perk-cta">${escapeHtml(game.short_name)} ${game.category === "ai-subscription" ? "공식 혜택·이용 방법" : "쿠폰·입력 방법"} &rarr;</span>
      </a>
    `);
  }

  if (cards.length === 0) return "";

  return `
    <section id="related-perks" class="detail-section card related-perks" aria-labelledby="related-perks-title">
      <div class="section-head">
        <h2 id="related-perks-title">🔥 지금 바로 챙길 다른 혜택</h2>
        <a class="perk-cal-link" href="/calendar/">📅 쿠폰 마감 캘린더 &rarr;</a>
      </div>
      <div class="perk-grid">
        ${cards.join("\n")}
      </div>
    </section>
  `;
}

function renderCalendarItem(coupon, expMs, game) {
  const slug = game?.slug || coupon.game_id;
  const isCode = coupon.offer_type === "redeem_code" && Boolean(coupon.code);
  const copyVal = isCode ? coupon.code : coupon.claim_url || `${SITE_URL}/guide/${slug}/`;
  const copyLabel = isCode ? "코드 복사" : "링크 복사";
  const status = getStatus(coupon);
  return `
    <article class="cal-item ${status === "expiring" ? "is-expiring" : ""}">
      <div class="cal-item-main">
        <div class="cal-item-top">
          <a class="cal-game-link" href="/guide/${escapeHtml(slug)}/">${escapeHtml(game?.short_name || coupon.game_id)}</a>
          <span class="cal-time">${escapeHtml(kstTimeLabel(expMs))} 마감</span>
        </div>
        <strong class="cal-item-title">${escapeHtml(formatDisplayTitle(coupon))}</strong>
        <p class="cal-item-reward">${escapeHtml(coupon.reward_summary)}</p>
        ${isCode ? `<span class="cal-code">${escapeHtml(coupon.code)}</span>` : ""}
      </div>
      <div class="cal-item-actions">
        <button type="button" class="btn btn-secondary btn-sm js-copy-btn" data-code="${escapeHtml(copyVal)}">📋 ${copyLabel}</button>
        <a class="btn btn-primary btn-sm" href="/guide/${escapeHtml(slug)}/">가이드 보기</a>
      </div>
    </article>
  `;
}

function buildCalendarContent(coupons, gameMap) {
  const nowMs = Date.now();
  const todayKey = kstDateKey(nowMs);
  const active = coupons.filter((c) => getStatus(c, nowMs) !== "expired");
  const dated = active
    .filter((c) => c.expires_at && !Number.isNaN(Date.parse(c.expires_at)))
    .map((c) => ({ coupon: c, expMs: Date.parse(c.expires_at) }))
    .sort((a, b) => a.expMs - b.expMs);
  const always = active.filter((c) => !c.expires_at || Number.isNaN(Date.parse(c.expires_at)));

  const withinDays = (maxDays) =>
    dated.filter(({ expMs }) => {
      const d = kstDayDiff(expMs, nowMs);
      return d >= 0 && d <= maxDays;
    }).length;

  const stats = [
    { label: "오늘 마감", value: withinDays(0), cls: "urgent" },
    { label: "3일 내 마감", value: withinDays(3), cls: "warn" },
    { label: "7일 내 마감", value: withinDays(7), cls: "soon" },
    { label: "진행 중 전체", value: active.length, cls: "total" },
  ];
  const statsHtml = stats
    .map(
      (s) => `<div class="cal-stat cal-stat-${s.cls}"><span class="cal-stat-label">${escapeHtml(s.label)}</span><strong>${s.value}</strong></div>`
    )
    .join("\n");

  // 날짜(KST)별 그룹
  const groups = new Map();
  for (const item of dated) {
    const key = kstDateKey(item.expMs);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const groupKeys = [...groups.keys()].sort();
  const countsByDate = new Map(groupKeys.map((k) => [k, groups.get(k).length]));

  // 월간 달력 (마감 항목이 있는 월만)
  const monthKeys = [...new Set(groupKeys.map((k) => k.slice(0, 7)))];
  const monthsHtml = monthKeys
    .map((ym) => {
      const [y, m] = ym.split("-").map(Number);
      const firstWd = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const cells = [];
      for (let i = 0; i < firstWd; i++) cells.push(`<span class="cal-cell is-empty" aria-hidden="true"></span>`);
      for (let d = 1; d <= daysInMonth; d++) {
        const dateKey = `${ym}-${String(d).padStart(2, "0")}`;
        const count = countsByDate.get(dateKey) || 0;
        const todayCls = dateKey === todayKey ? " is-today" : "";
        if (count > 0) {
          cells.push(
            `<button type="button" class="cal-cell has-expiry${todayCls}" data-cal-date="${dateKey}" aria-label="${m}월 ${d}일 마감 ${count}건, 목록으로 이동">${d}<span class="cal-count">${count}</span></button>`
          );
        } else {
          cells.push(`<span class="cal-cell${todayCls}">${d}</span>`);
        }
      }
      while (cells.length % 7 !== 0) cells.push(`<span class="cal-cell is-empty" aria-hidden="true"></span>`);
      return `
        <div class="cal-month" data-month="${ym}">
          <div class="cal-month-title">${y}년 ${m}월</div>
          <div class="cal-weekdays">${KST_WEEKDAYS.map((w) => `<span>${w}</span>`).join("")}</div>
          <div class="cal-grid">${cells.join("")}</div>
        </div>
      `;
    })
    .join("\n");

  const timelineHtml = groupKeys.length
    ? groupKeys
        .map((key) => {
          const items = groups
            .get(key)
            .map(({ coupon, expMs }) => renderCalendarItem(coupon, expMs, gameMap.get(coupon.game_id)))
            .join("\n");
          const dayNoonMs = Date.parse(`${key}T12:00:00+09:00`);
          return `
            <section class="cal-day-group" id="day-${key}" data-cal-day="${key}">
              <div class="cal-day-head">
                <h3>${escapeHtml(kstDateLabel(key))}</h3>
                <span class="cal-dday js-cal-dday" data-cal-day="${key}">${escapeHtml(ddayLabel(dayNoonMs, nowMs))}</span>
              </div>
              ${items}
            </section>
          `;
        })
        .join("\n")
    : `<p class="muted">현재 마감일이 정해진 진행 중 쿠폰이 없습니다. 새 소식이 올라오면 자동으로 표시됩니다.</p>`;

  const alwaysHtml = always.length
    ? always
        .map((c) => {
          const game = gameMap.get(c.game_id);
          const slug = game?.slug || c.game_id;
          const isCode = c.offer_type === "redeem_code" && Boolean(c.code);
          const copyVal = isCode ? c.code : c.claim_url || `${SITE_URL}/guide/${slug}/`;
          const copyLabel = isCode ? "코드 복사" : "링크 복사";
          return `
            <article class="cal-always-item">
              <div class="cal-item-main">
                <a class="cal-game-link" href="/guide/${escapeHtml(slug)}/">${escapeHtml(game?.short_name || c.game_id)}</a>
                <strong>${escapeHtml(formatDisplayTitle(c))}</strong>
                <p>${escapeHtml(c.reward_summary)}</p>
              </div>
              <div class="cal-item-actions">
                <button type="button" class="btn btn-secondary btn-sm js-copy-btn" data-code="${escapeHtml(copyVal)}">📋 ${copyLabel}</button>
                <a class="btn btn-primary btn-sm" href="/guide/${escapeHtml(slug)}/">가이드 보기</a>
              </div>
            </article>
          `;
        })
        .join("\n")
    : `<p class="muted">현재 등록된 상시 쿠폰이 없습니다.</p>`;

  return { statsHtml, monthsHtml, timelineHtml, alwaysHtml };
}

function buildExpiringWidgetHtml(coupons, gameMap, nowMs = Date.now()) {
  const MAX_ITEMS = 8;
  const seen = new Set();
  const soon = coupons
    .filter((c) => {
      if (getStatus(c, nowMs) === "expired" || !c.expires_at) return false;
      const expMs = Date.parse(c.expires_at);
      if (Number.isNaN(expMs) || expMs <= nowMs) return false;
      const diff = kstDayDiff(expMs, nowMs);
      return diff >= 0 && diff <= 7;
    })
    .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at))
    .filter((c) => {
      const isCode = c.offer_type === "redeem_code" && Boolean(c.code);
      const dedupKey = isCode
        ? `${c.game_id}|code|${String(c.code).trim().toLowerCase()}`
        : `${c.game_id}|title|${String(c.title_ko || c.title || c.id).trim().toLowerCase()}`;
      if (seen.has(dedupKey)) return false;
      seen.add(dedupKey);
      return true;
    })
    .slice(0, MAX_ITEMS);

  if (soon.length === 0) {
    return {
      count: 0,
      html: `<section id="expiringWidget" class="container expiring-widget" aria-label="오늘 및 곧 마감 혜택" hidden></section>`,
    };
  }

  const rowsHtml = soon
    .map((c) => {
      const game = gameMap.get(c.game_id);
      const slug = game?.slug || c.game_id;
      const gameName = game?.short_name || c.game_id;
      const expMs = Date.parse(c.expires_at);
      const dayDiff = kstDayDiff(expMs, nowMs);
      const ddayText = ddayLabel(expMs, nowMs);
      const ddayCls = dayDiff <= 0 ? " is-today" : dayDiff <= 2 ? " is-soon" : "";
      const isCode = c.offer_type === "redeem_code" && Boolean(c.code);
      const action = buildAction(c, game, { preferGuide: false });

      const detailHtml = isCode
        ? `<code class="expiring-code">${escapeHtml(c.code)}</code><span class="expiring-summary">${escapeHtml(c.reward_summary || formatDisplayTitle(c))}</span>`
        : `<span class="expiring-summary is-free">${escapeHtml(c.title_ko || formatDisplayTitle(c))}${c.reward_summary ? ` · ${escapeHtml(c.reward_summary)}` : ""}</span>`;

      const actionHtml = isCode
        ? `<button type="button" class="btn btn-secondary btn-xs js-copy-btn expiring-action-btn" data-code="${escapeHtml(c.code)}" data-coupon-id="${escapeHtml(c.id)}">복사</button>`
        : `<a class="btn btn-primary btn-xs expiring-action-btn" href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>바로가기</a>`;

      return `
        <div class="expiring-item" data-expiring-exp="${escapeHtml(c.expires_at)}">
          <div class="expiring-info">
            <span class="expiring-dday${ddayCls}" data-dday-exp="${escapeHtml(c.expires_at)}">${escapeHtml(ddayText)}</span>
            <a class="expiring-game-link" href="/guide/${escapeHtml(slug)}/">${escapeHtml(gameName)}</a>
            <div class="expiring-detail">${detailHtml}</div>
          </div>
          ${actionHtml}
        </div>
      `;
    })
    .join("\n");

  const html = `
<section id="expiringWidget" class="container expiring-widget" aria-label="오늘 및 곧 마감 혜택">
  <div class="expiring-box">
    <div class="expiring-head">
      <span class="expiring-title"><img class="codi-inline-avatar is-urgent" src="/codi-urgent.webp?v=${BUILD_VER}" alt="코디 알람" width="26" height="26" loading="lazy" decoding="async" /> 오늘 · 곧 마감 혜택 <strong class="expiring-count">(<span id="expiringWidgetCount">${soon.length}</span>)</strong></span>
      <a href="/calendar/" class="expiring-cal-link">마감 캘린더 &rarr;</a>
    </div>
    <div class="expiring-list">
      ${rowsHtml}
    </div>
  </div>
</section>`;

  return { count: soon.length, html };
}

function buildExpiredArchiveSection(game, expiredCoupons) {
  if (!expiredCoupons || expiredCoupons.length === 0) return "";

  const sorted = [...expiredCoupons].sort((a, b) => {
    const ae = a.expires_at ? Date.parse(a.expires_at) : 0;
    const be = b.expires_at ? Date.parse(b.expires_at) : 0;
    return (Number.isNaN(be) ? 0 : be) - (Number.isNaN(ae) ? 0 : ae);
  });

  const rowsHtml = sorted
    .map((c) => {
      const expDate = c.expires_at && !Number.isNaN(Date.parse(c.expires_at)) ? kstDateKey(Date.parse(c.expires_at)) : "-";
      const isCode = c.offer_type === "redeem_code" && Boolean(c.code);
      const codeCell = isCode
        ? `<span class="archive-code-dim">${escapeHtml(c.code)}</span>${c.title ? `<span class="archive-sub-title">${escapeHtml(formatDisplayTitle(c))}</span>` : ""}`
        : `<span class="archive-title-dim">${escapeHtml(formatDisplayTitle(c))}</span>`;
      return `
        <tr class="archive-row-expired">
          <td class="archive-code-cell">${codeCell}</td>
          <td class="archive-reward-cell">${escapeHtml(c.reward_summary || "-")}</td>
          <td class="archive-status-cell">
            <span class="archive-exp-date">${escapeHtml(expDate)}</span>
            <span class="badge badge-expired">만료됨</span>
          </td>
        </tr>`;
    })
    .join("\n");

  const openAttr = sorted.length <= 8 ? " open" : "";

  return `
  <section id="expired-archive" class="detail-section card expired-archive-section" aria-labelledby="expired-archive-title">
    <details class="expired-archive-details"${openAttr}>
      <summary class="expired-archive-summary">
        <span class="expired-archive-heading">
          <h2 id="expired-archive-title">만료 코드 아카이브</h2>
          <span class="badge badge-expired">${sorted.length}건</span>
        </span>
        <span class="expired-archive-chevron" aria-hidden="true"></span>
      </summary>
      <div class="table-wrap expired-archive-table-wrap">
        <table class="reward-table expired-archive-table">
          <thead>
            <tr>
              <th>코드 / 혜택</th>
              <th>보상</th>
              <th>만료일 / 상태</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </details>
    <p class="expired-archive-notice">만료된 코드는 입력되지 않을 수 있으며, 새 공식 코드가 올라오면 상단에 자동 갱신됩니다.</p>
  </section>`;
}

function renderLayout(layout, vars) {
  let html = layout;
  const defaults = {
    HEAD_EXTRA: "",
    SCRIPTS: "",
    BUILD_VER,
    YEAR: String(new Date().getFullYear()),
  };
  const merged = { ...defaults, ...vars };
  const { BUILD_VER: buildVer, YEAR: year, ...rest } = merged;
  for (const [k, v] of Object.entries(rest)) {
    html = html.replaceAll(`{{${k}}}`, v ?? "");
  }
  html = html.replaceAll("{{BUILD_VER}}", buildVer ?? "");
  html = html.replaceAll("{{YEAR}}", year ?? "");
  return html;
}

// YYYY-MM-DD (KST) of the latest valid timestamp among the given values; null if none.
function lastmodOf(...values) {
  let max = 0;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (!Number.isNaN(t) && t > max) max = t;
  }
  return max > 0 ? new Date(max + 9 * 3600 * 1000).toISOString().slice(0, 10) : null;
}

// Last commit date (YYYY-MM-DD KST) of a source file; null when git history is unavailable
// or the clone is shallow (boundary commit dates would mark every file as changed today).
let shallowRepo = null;
function gitLastmod(relPath) {
  try {
    if (shallowRepo === null) {
      const flag = execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      shallowRepo = flag === "true";
    }
    if (shallowRepo) return null;
    const out = execFileSync("git", ["log", "-1", "--format=%cI", "--", relPath], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out ? lastmodOf(out) : null;
  } catch {
    return null;
  }
}

function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  copyDir("public", "");
  copyDir("src/assets", "assets");
  copyDir("data", "data");

  const categories = readJson("data/categories.json");
  const games = readJson("data/games.json");
  const coupons = readJson("data/coupons.json");

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const gameMap = new Map(games.map((g) => [g.id, g]));

  const layout = readText("src/templates/layout.html");
  const indexTpl = readText("src/templates/index.html");
  const detailTpl = readText("src/templates/guide-detail.html");
  const calendarTpl = readText("src/templates/calendar.html");

  const latestDataDate = lastmodOf(
    ...coupons.map((c) => c.verified_at),
    ...games.map((g) => g.updated_at)
  );
  const sitemapEntries = [{ loc: `${SITE_URL}/`, lastmod: latestDataDate }];

  // 1. Index Page
  const nowMs = Date.now();
  const todayKstKey = kstDateKey(nowMs);
  const activeCoupons = coupons.filter((c) => getStatus(c, nowMs) !== "expired");
  const expiringCoupons = coupons.filter((c) => getStatus(c, nowMs) === "expiring");
  const newTodayCount = activeCoupons.filter((c) => {
    const raw = c.discovered_at || c.created_at || c.starts_at || c.updated_at;
    if (!raw) return false;
    const ms = Date.parse(raw);
    return !Number.isNaN(ms) && kstDateKey(ms) === todayKstKey;
  }).length;
  const expiringTodayCount = activeCoupons.filter((c) => {
    if (!c.expires_at) return false;
    const ms = Date.parse(c.expires_at);
    return !Number.isNaN(ms) && ms > nowMs && kstDateKey(ms) === todayKstKey;
  }).length;
  const expiring3dCount = activeCoupons.filter((c) => {
    if (!c.expires_at) return false;
    const ms = Date.parse(c.expires_at);
    return !Number.isNaN(ms) && ms > nowMs && ms <= nowMs + 72 * 3600 * 1000;
  }).length;

  const initialCards = activeCoupons
    .slice(0, 24)
    .map((c) => {
      const g = gameMap.get(c.game_id);
      const catLabel = catMap.get(c.category)?.label || c.category;
      return renderCouponCard(c, g, catLabel, { preferGuide: true });
    })
    .join("\n");

  const guideCards = games
    .map((g, idx) => ({
      game: g,
      idx,
      activeCount: coupons.filter((c) => c.game_id === g.id && getStatus(c) !== "expired").length,
    }))
    .sort((a, b) => b.activeCount - a.activeCount || a.idx - b.idx)
    .map(({ game: g, activeCount }) => {
      const iconHtml = g.image
        ? `<img class="guide-card-icon" src="${escapeHtml(g.image)}" alt="" loading="lazy" onerror="this.remove()">`
        : "";
      return `
        <a class="guide-card" href="/guide/${escapeHtml(g.slug)}/">
          <div class="guide-card-top">
            ${iconHtml}
            <strong>${escapeHtml(g.name)}</strong>
          </div>
          <p>${escapeHtml(g.summary)}</p>
          <span class="guide-card-meta">진행 중 ${activeCount}건 · 가이드 보기 &rarr;</span>
        </a>
      `;
    })
    .join("\n");

  const expiringWidget = buildExpiringWidgetHtml(coupons, gameMap);

  const indexContent = indexTpl
    .replaceAll("{{STAT_ACTIVE_COUNT}}", String(activeCoupons.length))
    .replaceAll("{{STAT_EXPIRING_COUNT}}", String(expiringCoupons.length))
    .replaceAll("{{STAT_GAME_COUNT}}", String(games.length))
    .replaceAll("{{STAT_NEW_TODAY_COUNT}}", String(newTodayCount))
    .replaceAll("{{STAT_EXPIRING_TODAY_COUNT}}", String(expiringTodayCount))
    .replaceAll("{{STAT_EXPIRING_3D_COUNT}}", String(expiring3dCount))
    .replaceAll("{{EXPIRING_WIDGET_HTML}}", expiringWidget.html)
    .replaceAll("{{INITIAL_COUPON_CARDS}}", initialCards)
    .replaceAll("{{GUIDE_DIRECTORY_CARDS}}", guideCards);

  const indexHtml = renderLayout(layout, {
    TITLE: "CodeDrop (코드드랍) - 실시간 게임 리딤코드·쿠폰 및 무료 배포 허브",
    DESCRIPTION: "원신, 붕괴: 스타레일, 젠레스 존 제로, 명조, 로스트아크 리딤코드와 에픽게임즈 무료 배포 소식을 한눈에 확인하고 바로 입력하세요.",
    CANONICAL: `${SITE_URL}/`,
    CONTENT: indexContent,
    SCRIPTS: `<script src="/assets/js/app.js?v=${BUILD_VER}" defer></script>`,
  });
  writeOut("index.html", indexHtml);

  let noindexGuideCount = 0;
  let expiredArchiveGameCount = 0;

  // 2. Detail Pages (/guide/<slug>/index.html)
  for (const game of games) {
    const catLabel = catMap.get(game.category)?.label || game.category;
    const gameCoupons = coupons.filter((c) => c.game_id === game.id);

    const detailCards =
      gameCoupons.length > 0
        ? gameCoupons.map((c) => renderCouponCard(c, game, catLabel)).join("\n")
        : `<p class="muted">현재 등록된 쿠폰이 없습니다.</p>`;

    const officialHeaderBtn = isExternalOfficialUrl(game.official_url)
      ? `<a href="${escapeHtml(game.official_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">공식 홈페이지</a>`
      : "";

    const safeRedeemHeaderUrl = sanitizeHttpsUrl(game.redeem_url);
    const redeemHeaderBtn = safeRedeemHeaderUrl
      ? `<a href="${escapeHtml(safeRedeemHeaderUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">공식 리딤 페이지 이동</a>`
      : `<a href="#redeem-guide" class="btn btn-primary">인게임 입력 방법 보기</a>`;

    const stepsHtml = (game.redeem_steps || [])
      .map((s) => `<li>${escapeHtml(s)}</li>`)
      .join("\n");

    const rewardRows = (game.reward_table || [])
      .map(
        (r) => `
        <tr>
          <td><strong>${escapeHtml(r.item)}</strong></td>
          <td>${escapeHtml(r.typical_amount)}</td>
          <td>${escapeHtml(r.usage)}</td>
        </tr>
      `
      )
      .join("\n");

    const faqHtml = (game.faqs || [])
      .map(
        (f) => `
        <div class="faq-item">
          <h3>Q. ${escapeHtml(f.q)}</h3>
          <p>${escapeHtml(f.a)}</p>
        </div>
      `
      )
      .join("\n");

    const faqJsonLd =
      game.faqs && game.faqs.length > 0
        ? `<script type="application/ld+json">${safeJsonLd({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: game.faqs.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          })}</script>`
        : "";

    const seo = buildSeoCopy(game, gameCoupons);
    const expiredCoupons = gameCoupons.filter((c) => getStatus(c) === "expired");
    if (expiredCoupons.length > 0) expiredArchiveGameCount += 1;
    const expiredArchiveSection = buildExpiredArchiveSection(game, expiredCoupons);

    const relatedPerksHtml = buildRelatedPerksHtml(game, { coupons, games, gameMap });

    let detailContent = detailTpl
      .replaceAll("{{GAME_ID}}", escapeHtml(game.id))
      .replaceAll("{{CATEGORY_LABEL}}", escapeHtml(catLabel))
      .replaceAll("{{PLATFORMS}}", escapeHtml((game.platforms || []).join(" · ")))
      .replaceAll("{{SHORT_NAME}}", escapeHtml(game.short_name))
      .replaceAll("{{NAME}}", escapeHtml(game.name))
      .replaceAll("{{SUMMARY}}", escapeHtml(game.summary))
      .replaceAll("{{DESCRIPTION}}", escapeHtml(game.description))
      .replaceAll("{{OFFICIAL_HEADER_BTN}}", officialHeaderBtn)
      .replaceAll("{{REDEEM_HEADER_BTN}}", redeemHeaderBtn)
      .replaceAll("{{UPDATED_AT_LABEL}}", escapeHtml((game.updated_at || "").slice(0, 10)))
      .replaceAll("{{ACTIVE_COUPONS_TITLE}}", escapeHtml(seo.activeCouponsTitle))
      .replaceAll("{{SEO_INTRO_HTML}}", seo.seoIntroHtml)
      .replaceAll("{{REDEEM_SECTION_TITLE}}", escapeHtml(seo.redeemSectionTitle))
      .replaceAll("{{FAQ_SECTION_TITLE}}", escapeHtml(seo.faqSectionTitle))
      .replaceAll("{{DETAIL_COUPON_CARDS}}", detailCards)
      .replaceAll("{{RELATED_PERKS_HTML}}", relatedPerksHtml)
      .replaceAll("{{REDEEM_STEPS_HTML}}", stepsHtml)
      .replaceAll("{{REWARD_TABLE_ROWS}}", rewardRows)
      .replaceAll("{{FAQ_ITEMS_HTML}}", faqHtml)
      .replaceAll("{{EXPIRED_ARCHIVE_SECTION}}", expiredArchiveSection);

    const isEmptyGuide = gameCoupons.length === 0;
    const pageUrl = `${SITE_URL}/guide/${game.slug}/`;
    if (isEmptyGuide) {
      noindexGuideCount += 1;
    } else {
      sitemapEntries.push({
        loc: pageUrl,
        lastmod: lastmodOf(game.updated_at, ...gameCoupons.map((c) => c.verified_at)),
      });
    }

    const robotsMeta = isEmptyGuide ? `<meta name="robots" content="noindex, follow">\n  ` : "";

    const detailHtml = renderLayout(layout, {
      TITLE: seo.title,
      DESCRIPTION: seo.description,
      CANONICAL: pageUrl,
      HEAD_EXTRA: `${robotsMeta}${faqJsonLd}`,
      CONTENT: detailContent,
      SCRIPTS: `<script src="/assets/js/detail.js?v=${BUILD_VER}" defer></script>`,
    });

    writeOut(`guide/${game.slug}/index.html`, detailHtml);
  }

  // 2.5 Coupon Expiry Calendar (/calendar/)
  const calendar = buildCalendarContent(coupons, gameMap);
  const calendarContent = calendarTpl
    .replaceAll("{{CAL_STATS}}", calendar.statsHtml)
    .replaceAll("{{CAL_MONTHS}}", calendar.monthsHtml)
    .replaceAll("{{CAL_TIMELINE}}", calendar.timelineHtml)
    .replaceAll("{{CAL_ALWAYS}}", calendar.alwaysHtml);
  const calendarUrl = `${SITE_URL}/calendar/`;
  sitemapEntries.push({ loc: calendarUrl, lastmod: latestDataDate });
  const calendarHtml = renderLayout(layout, {
    TITLE: "게임 쿠폰·리딤코드 마감 캘린더 | CodeDrop (코드드랍)",
    DESCRIPTION:
      "원신, 붕괴: 스타레일, 젠레스 존 제로, 명조, 로스트아크 리딤코드와 에픽·스팀 무료 배포의 마감일을 월간 캘린더와 타임라인으로 한눈에 확인하세요.",
    CANONICAL: calendarUrl,
    CONTENT: calendarContent,
    SCRIPTS: `<script src="/assets/js/calendar.js?v=${BUILD_VER}" defer></script>`,
  });
  writeOut("calendar/index.html", calendarHtml);

  // 3. AdSense Static Pages
  const staticPages = [
    { file: "about.html", title: "사이트 소개 | CodeDrop (코드드랍)", desc: "CodeDrop의 운영 원칙과 면책 조항 안내입니다." },
    { file: "privacy.html", title: "개인정보처리방침 | CodeDrop (코드드랍)", desc: "CodeDrop 개인정보처리방침 및 쿠키·Google AdSense 안내입니다." },
    { file: "terms.html", title: "이용약관 | CodeDrop (코드드랍)", desc: "CodeDrop 서비스 이용약관입니다." },
    { file: "contact.html", title: "문의 및 제보 | CodeDrop (코드드랍)", desc: "새로운 리딤코드 제보 및 오류 수정 문의 안내입니다." },
  ];

  for (const page of staticPages) {
    const content = readText(`src/pages/${page.file}`);
    const pageUrl = `${SITE_URL}/${page.file.replace(/\.html$/, "")}`;
    sitemapEntries.push({ loc: pageUrl, lastmod: gitLastmod(`src/pages/${page.file}`) });
    const html = renderLayout(layout, {
      TITLE: page.title,
      DESCRIPTION: page.desc,
      CANONICAL: pageUrl,
      CONTENT: content,
    });
    writeOut(page.file, html);
  }

  // 4. Sitemap
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries
    .map((e) =>
      e.lastmod
        ? `  <url><loc>${escapeHtml(e.loc)}</loc><lastmod>${e.lastmod}</lastmod></url>`
        : `  <url><loc>${escapeHtml(e.loc)}</loc></url>`
    )
    .join("\n")}
</urlset>
`;
  writeOut("sitemap.xml", sitemap);

  console.log(`Built ${games.length} guide pages (${noindexGuideCount} noindex, ${expiredArchiveGameCount} with expired archive), expiring widget (${expiringWidget.count} items), /calendar/ page, ${sitemapEntries.length} sitemap URLs, and ${coupons.length} coupons into dist/`);
}

main();
