(() => {
  const PIN_STORAGE_KEY = "codedrop_pinned_games";
  const REDEEMED_STORAGE_KEY = "codedrop_redeemed_codes";
  const LAST_VISIT_KEY = "codedrop_last_visit_ms";
  const VOTE_STORAGE_KEY = "codedrop_votes";

  function loadJsonObj(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = JSON.parse(raw || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveJsonObj(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch {
      // ignore
    }
  }

  function loadJsonSet(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = JSON.parse(raw || "[]");
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  function saveJsonSet(key, setObj) {
    try {
      localStorage.setItem(key, JSON.stringify([...setObj]));
    } catch {
      // ignore storage quota errors
    }
  }

  function loadLastVisitMs() {
    try {
      const v = Number(localStorage.getItem(LAST_VISIT_KEY) || "0");
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch {
      return 0;
    }
  }

  const state = {
    categories: [],
    gamesMap: new Map(),
    coupons: [],
    events: [],
    pinnedGames: loadJsonSet(PIN_STORAGE_KEY),
    redeemedIds: loadJsonSet(REDEEMED_STORAGE_KEY),
    userVotes: loadJsonObj(VOTE_STORAGE_KEY),
    voteCounts: {},
    prevVisitMs: loadLastVisitMs(),
    selectedCategory: "all",
    selectedStatus: "active",
    summaryFilter: null,
    viewMode: "grouped",
    searchQuery: "",
    expandedGroups: new Set(),
  };

  const els = {
    searchInput: document.getElementById("searchInput"),
    clearSearch: document.getElementById("clearSearch"),
    categoryFilters: document.getElementById("categoryFilters"),
    statusFilters: document.getElementById("statusFilters"),
    summaryChipsBar: document.getElementById("summaryChipsBar"),
    viewToggle: document.querySelector(".view-toggle"),
    couponGrid: document.getElementById("couponGrid"),
    listHeading: document.getElementById("listHeading"),
    resultCount: document.getElementById("resultCount"),
    emptyState: document.getElementById("emptyState"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    expiringWidget: document.getElementById("expiringWidget"),
    nextEventBar: document.getElementById("nextEventBar"),
    myGamesBar: document.getElementById("myGamesBar"),
    resetRedeemedBtn: document.getElementById("resetRedeemedBtn"),
    shareCopyHubBtn: document.getElementById("shareCopyHubBtn"),
    statActiveCount: document.getElementById("statActiveCount"),
    statExpiringCount: document.getElementById("statExpiringCount"),
    statGameCount: document.getElementById("statGameCount"),
    statNewTodayCount: document.getElementById("statNewTodayCount"),
    statExpiringTodayCount: document.getElementById("statExpiringTodayCount"),
    statExpiring3dCount: document.getElementById("statExpiring3dCount"),
    guideGrid: document.getElementById("guideGrid"),
    toggleAllGuidesBtn: document.getElementById("toggleAllGuidesBtn"),
    toast: document.getElementById("toast"),
  };

  const AVATAR_PALETTES = [
    ["#38bdf8", "#3b82f6"],
    ["#818cf8", "#6366f1"],
    ["#34d399", "#059669"],
    ["#f472b6", "#db2777"],
    ["#fbbf24", "#d97706"],
    ["#a78bfa", "#7c3aed"],
    ["#22d3ee", "#0891b2"],
    ["#fb7185", "#e11d48"],
  ];

  function hashString(str) {
    let h = 0;
    for (let i = 0; i < str.length; i += 1) {
      h = (h * 31 + str.charCodeAt(i)) >>> 0;
    }
    return h;
  }

  function extractSteamAppId(url) {
    const match = String(url || "").match(/store\.steampowered\.com\/app\/(\d+)/i);
    return match ? match[1] : null;
  }

  function gameInitials(name) {
    const clean = String(name || "?").trim();
    if (!clean) return "?";
    return clean.slice(0, 2);
  }

  function renderGameAvatar(game, gameId, size = "md") {
    const name = game?.short_name || game?.name || gameId || "?";
    const [c1, c2] = AVATAR_PALETTES[hashString(gameId || name) % AVATAR_PALETTES.length];
    const initials = escapeHtml(gameInitials(name));
    const imgUrl = game?.image || "";
    const cls = `game-avatar game-avatar-${size}`;
    if (imgUrl) {
      return `
        <span class="${cls}" style="--av-c1:${c1};--av-c2:${c2};">
          <img src="${escapeHtml(imgUrl)}" alt="" loading="lazy" onerror="this.remove()">
          <span class="game-avatar-fallback">${initials}</span>
        </span>
      `;
    }
    return `
      <span class="${cls}" style="--av-c1:${c1};--av-c2:${c2};">
        <span class="game-avatar-fallback">${initials}</span>
      </span>
    `;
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

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => els.toast.classList.remove("show"), 2000);
  }

  function getCouponStatus(coupon, nowMs = Date.now()) {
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

  function formatCountdown(expiresAt, nowMs = Date.now(), isPermanent = false) {
    if (!expiresAt) return isPermanent ? "상시" : "기한 미정";
    const expMs = Date.parse(expiresAt);
    if (Number.isNaN(expMs)) return "-";
    const diff = expMs - nowMs;
    if (diff <= 0) return "만료됨";

    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, "0");

    if (days > 0) return `D-${days} ${pad(hours)}:${pad(mins)}`;
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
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

  function formatTrustMeta(coupon, compact = false) {
    const rawDate = coupon.last_checked_at || coupon.verified_at || coupon.updated_at;
    let dateLabel = "";
    if (rawDate) {
      const ms = Date.parse(rawDate);
      if (!Number.isNaN(ms)) {
        const d = new Date(ms + 9 * 3600 * 1000);
        const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
        const dd = String(d.getUTCDate()).padStart(2, "0");
        dateLabel = `${mm}/${dd} 확인`;
      }
    }
    const srcUrl = sanitizeHttpsUrl(coupon.source_url) || "";
    let srcLabel = "";
    let isOfficial = false;
    if (srcUrl) {
      isOfficial = isOfficialSourceUrl(srcUrl);
      try {
        const host = new URL(srcUrl).hostname.toLowerCase();
        if (host === "game.naver.com" || host.endsWith(".game.naver.com")) srcLabel = "네이버 라운지";
        else if (host === "store.epicgames.com" || host.endsWith(".epicgames.com")) srcLabel = "에픽 스토어";
        else if (host === "store.steampowered.com" || host.endsWith(".steampowered.com")) srcLabel = "스팀 스토어";
        else srcLabel = isOfficial ? "공식 출처" : "참고 출처";
      } catch {
        srcLabel = "참고 출처";
      }
    }
    if (!dateLabel && !srcUrl) return "";
    const cls = compact ? "hub-row-trust" : "coupon-trust-row";
    return `
      <div class="${cls}">
        ${dateLabel ? `<span class="trust-date-badge">✓ ${escapeHtml(dateLabel)}</span>` : compact ? "" : "<span></span>"}
        ${srcUrl ? `<a class="trust-source-link${isOfficial ? "" : " is-ref"}" href="${escapeHtml(srcUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(srcLabel)} ↗</a>` : ""}
      </div>`;
  }

  function formatCheckedBadgeHtml(coupon) {
    const rawDate = coupon.last_checked_at || coupon.verified_at || coupon.updated_at;
    if (!rawDate) return "";
    const ms = Date.parse(rawDate);
    if (Number.isNaN(ms)) return "";
    const d = new Date(ms + 9 * 3600 * 1000);
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    return `<span class="badge badge-checked" title="마지막 확인일">확인 ${mm}/${dd}</span>`;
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

  function buildRedeemHref(coupon, game) {
    const safeClaim = sanitizeHttpsUrl(coupon.claim_url);
    const safeRedeem = sanitizeHttpsUrl(game?.redeem_url);
    const safeOfficial = isExternalOfficialUrl(game?.official_url) ? sanitizeHttpsUrl(game?.official_url) : null;
    if (coupon.offer_type === "free_claim") {
      if (game?.category === "ai-subscription") {
        return {
          href: `/guide/${game?.slug || coupon.game_id}/`,
          label: "가이드 보기",
          external: false,
        };
      }
      return {
        href: safeClaim || safeRedeem || safeOfficial || `/guide/${game?.slug || coupon.game_id}/`,
        label: "무료 받기",
        external: Boolean(safeClaim || safeRedeem || safeOfficial),
      };
    }
    const safeTemplate = sanitizeHttpsUrl(game?.redeem_url_template);
    if (safeTemplate && coupon.code) {
      return {
        href: safeTemplate.replace("{code}", encodeURIComponent(coupon.code)),
        label: "바로 입력",
        external: true,
      };
    }
    if (safeRedeem) {
      return {
        href: safeRedeem,
        label: "바로 입력",
        external: true,
      };
    }
    return {
      href: `/guide/${game?.slug || coupon.game_id}/#redeem-guide`,
      label: "입력 방법",
      external: false,
    };
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderCategoryChips() {
    if (!els.categoryFilters) return;
    const enabled = state.categories
      .filter((c) => c.enabled)
      .sort((a, b) => (a.order || 99) - (b.order || 99));

    const nowMs = Date.now();
    const activeByCat = new Map();
    for (const c of state.coupons) {
      if (getCouponStatus(c, nowMs) !== "expired") {
        activeByCat.set(c.category, (activeByCat.get(c.category) || 0) + 1);
      }
    }
    const totalActive = [...activeByCat.values()].reduce((a, b) => a + b, 0);

    const chips = [
      `<button type="button" class="chip ${state.selectedCategory === "all" ? "active" : ""}" data-category="all">전체 <span class="chip-count">${totalActive}</span></button>`,
      ...enabled.map(
        (cat) =>
          `<button type="button" class="chip ${state.selectedCategory === cat.id ? "active" : ""}" data-category="${escapeHtml(cat.id)}">${escapeHtml(cat.label)} <span class="chip-count">${activeByCat.get(cat.id) || 0}</span></button>`
      ),
    ];
    els.categoryFilters.innerHTML = chips.join("");
  }

  function isNewTodayKst(coupon, todayKstKey) {
    const raw = coupon.discovered_at || coupon.created_at || coupon.starts_at || coupon.updated_at;
    if (!raw) return false;
    const ms = Date.parse(raw);
    return !Number.isNaN(ms) && KST_DAY_FMT.format(new Date(ms)) === todayKstKey;
  }

  function isExpiringTodayKst(coupon, nowMs, todayKstKey) {
    if (!coupon.expires_at) return false;
    const ms = Date.parse(coupon.expires_at);
    return !Number.isNaN(ms) && ms > nowMs && KST_DAY_FMT.format(new Date(ms)) === todayKstKey;
  }

  function isExpiringWithin72h(coupon, nowMs) {
    if (!coupon.expires_at) return false;
    const ms = Date.parse(coupon.expires_at);
    return !Number.isNaN(ms) && ms > nowMs && ms <= nowMs + 72 * 3600 * 1000;
  }

  function updateHeroStats() {
    const nowMs = Date.now();
    const todayKstKey = KST_DAY_FMT.format(new Date(nowMs));
    let activeCount = 0;
    let expiringCount = 0;
    let newTodayCount = 0;
    let expiringTodayCount = 0;
    let expiring3dCount = 0;
    for (const c of state.coupons) {
      const st = getCouponStatus(c, nowMs);
      if (st !== "expired") {
        activeCount += 1;
        if (isNewTodayKst(c, todayKstKey)) newTodayCount += 1;
        if (isExpiringTodayKst(c, nowMs, todayKstKey)) expiringTodayCount += 1;
        if (isExpiringWithin72h(c, nowMs)) expiring3dCount += 1;
      }
      if (st === "expiring") expiringCount += 1;
    }
    if (els.statActiveCount) els.statActiveCount.textContent = String(activeCount);
    if (els.statExpiringCount) els.statExpiringCount.textContent = String(expiringCount);
    if (els.statGameCount) els.statGameCount.textContent = String(state.gamesMap.size);
    if (els.statNewTodayCount) els.statNewTodayCount.textContent = String(newTodayCount);
    if (els.statExpiringTodayCount) els.statExpiringTodayCount.textContent = String(expiringTodayCount);
    if (els.statExpiring3dCount) els.statExpiring3dCount.textContent = String(expiring3dCount);
  }

  function getFilteredCoupons(nowMs) {
    const q = state.searchQuery.trim().toLowerCase();
    const todayKstKey = KST_DAY_FMT.format(new Date(nowMs));
    const rank = { expiring: 0, active: 1, expired: 2 };

    return state.coupons
      .map((c) => ({ coupon: c, computedStatus: getCouponStatus(c, nowMs) }))
      .filter(({ coupon, computedStatus }) => {
        if (state.selectedCategory !== "all" && coupon.category !== state.selectedCategory) {
          return false;
        }
        if (state.summaryFilter) {
          if (computedStatus === "expired") return false;
          if (state.summaryFilter === "new-today" && !isNewTodayKst(coupon, todayKstKey)) return false;
          if (state.summaryFilter === "expiring-today" && !isExpiringTodayKst(coupon, nowMs, todayKstKey)) return false;
          if (state.summaryFilter === "expiring-3d" && !isExpiringWithin72h(coupon, nowMs)) return false;
        } else if (state.selectedStatus === "active") {
          if (computedStatus === "expired") return false;
        } else if (state.selectedStatus !== "all" && computedStatus !== state.selectedStatus) {
          return false;
        }
        if (q) {
          const game = state.gamesMap.get(coupon.game_id);
          const haystack = [
            game?.name,
            game?.short_name,
            ...(game?.seo_keywords || []),
            coupon.title,
            coupon.title_ko,
            coupon.code,
            coupon.reward_summary,
            coupon.note,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pinA = state.pinnedGames.has(a.coupon.game_id) ? 0 : 1;
        const pinB = state.pinnedGames.has(b.coupon.game_id) ? 0 : 1;
        if (pinA !== pinB) return pinA - pinB;
        if (rank[a.computedStatus] !== rank[b.computedStatus]) {
          return rank[a.computedStatus] - rank[b.computedStatus];
        }
        return Date.parse(b.coupon.verified_at || 0) - Date.parse(a.coupon.verified_at || 0);
      });
  }

  function renderNextEventBar() {
    if (!els.nextEventBar) return;
    const nowMs = Date.now();
    const upcoming = (state.events || [])
      .filter((ev) => ev?.date && Date.parse(ev.date) > nowMs)
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];

    if (!upcoming) {
      els.nextEventBar.hidden = true;
      els.nextEventBar.innerHTML = "";
      return;
    }

    els.nextEventBar.hidden = false;
    els.nextEventBar.innerHTML = `
      <a class="next-event-pill" href="${escapeHtml(upcoming.url || "/calendar/")}">
        <span class="next-event-tag">NEXT EVENT</span>
        <strong class="next-event-title">${escapeHtml(upcoming.title)}</strong>
        <span class="next-event-note">${escapeHtml(upcoming.note || "")}</span>
        <span class="next-event-dday" data-countdown="${escapeHtml(upcoming.date)}">${escapeHtml(formatCountdown(upcoming.date, nowMs))}</span>
      </a>
    `;
  }

  function updateResetRedeemedBtn() {
    if (!els.resetRedeemedBtn) return;
    els.resetRedeemedBtn.hidden = state.redeemedIds.size === 0;
  }

  function renderMyGamesBar() {
    if (!els.myGamesBar) return;
    if (state.pinnedGames.size === 0) {
      els.myGamesBar.hidden = true;
      els.myGamesBar.innerHTML = "";
      return;
    }

    const nowMs = Date.now();
    const itemsHtml = [...state.pinnedGames]
      .filter((gid) => state.gamesMap.has(gid))
      .map((gid) => {
        const game = state.gamesMap.get(gid);
        const activeList = state.coupons.filter(
          (c) => c.game_id === gid && getCouponStatus(c, nowMs) !== "expired"
        );
        const newCount = state.prevVisitMs
          ? activeList.filter((c) => Date.parse(c.verified_at || 0) > state.prevVisitMs).length
          : 0;
        const isSelected = state.searchQuery.toLowerCase() === (game.short_name || "").toLowerCase();
        const newBadge = newCount > 0 ? `<span class="my-game-new">+${newCount}</span>` : "";
        return `
          <button type="button" class="my-game-chip ${isSelected ? "active" : ""}" data-quick-search="${escapeHtml(game.short_name || gid)}">
            ${renderGameAvatar(game, gid, "sm")}
            <span class="my-game-name">${escapeHtml(game.short_name || gid)}</span>
            <span class="my-game-count">${activeList.length}</span>
            ${newBadge}
          </button>
        `;
      })
      .join("");

    if (!itemsHtml) {
      els.myGamesBar.hidden = true;
      els.myGamesBar.innerHTML = "";
      return;
    }

    els.myGamesBar.hidden = false;
    els.myGamesBar.innerHTML = `
      <div class="my-games-box">
        <span class="my-games-title">★ 내 게임</span>
        <div class="my-games-list">${itemsHtml}</div>
      </div>
    `;
  }

  function renderGroupedHub(filtered, nowMs) {
    els.couponGrid.className = "hub-grid";
    const groups = new Map();
    for (const item of filtered) {
      const gid = item.coupon.game_id;
      if (!groups.has(gid)) groups.set(gid, []);
      groups.get(gid).push(item);
    }

    const sortedGroups = [...groups.entries()].sort((a, b) => {
      const pinA = state.pinnedGames.has(a[0]) ? 0 : 1;
      const pinB = state.pinnedGames.has(b[0]) ? 0 : 1;
      if (pinA !== pinB) return pinA - pinB;

      const hasFlashA = a[1].some((x) => x.computedStatus === "expiring") ? 0 : 1;
      const hasFlashB = b[1].some((x) => x.computedStatus === "expiring") ? 0 : 1;
      if (hasFlashA !== hasFlashB) return hasFlashA - hasFlashB;

      const activeA = a[1].filter((x) => x.computedStatus !== "expired").length;
      const activeB = b[1].filter((x) => x.computedStatus !== "expired").length;
      if (activeA !== activeB) return activeB - activeA;
      return b[1].length - a[1].length;
    });

    const MAX_VISIBLE_ROWS = 3;

    els.couponGrid.innerHTML = sortedGroups
      .map(([gameId, items]) => {
        const game = state.gamesMap.get(gameId);
        const catObj = state.categories.find((c) => c.id === (game?.category || items[0].coupon.category));
        const isPinned = state.pinnedGames.has(gameId);
        const activeCount = items.filter((x) => x.computedStatus !== "expired").length;
        const hasExpiring = items.some((x) => x.computedStatus === "expiring");
        const isExpanded = state.expandedGroups.has(gameId);
        const visibleItems = isExpanded ? items : items.slice(0, MAX_VISIBLE_ROWS);
        const hiddenCount = items.length - visibleItems.length;

        const coverItem = items.find((x) => x.coupon.image || extractSteamAppId(x.coupon.claim_url));
        const steamAppId = coverItem ? extractSteamAppId(coverItem.coupon.claim_url) : null;
        const coverUrl =
          coverItem?.coupon?.image ||
          (steamAppId ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg` : "");
        const steamBannerHtml = coverUrl
          ? `<div class="hub-steam-banner"><img src="${escapeHtml(coverUrl)}" alt="" loading="lazy" onerror="this.parentElement.remove()"></div>`
          : "";

        const rowsHtml = visibleItems
          .map(({ coupon, computedStatus }) => {
            const action = buildRedeemHref(coupon, game);
            const isCode = coupon.offer_type === "redeem_code" && Boolean(coupon.code);
            const statusDot =
              computedStatus === "expiring"
                ? `<span class="status-dot is-expiring" title="긴급 마감 임박"></span>`
                : computedStatus === "expired"
                  ? `<span class="status-dot is-expired" title="만료됨"></span>`
                  : `<span class="status-dot is-active" title="진행 중"></span>`;

            const isNew = coupon.verified_at && (nowMs - Date.parse(coupon.verified_at)) <= 48 * 3600 * 1000;
            const newBadge = isNew ? `<span class="hub-new-badge">NEW</span>` : "";
            const isRedeemed = state.redeemedIds.has(coupon.id);
            const redeemedBadge = isRedeemed
              ? `<button type="button" class="redeem-badge-btn" data-toggle-redeem="${escapeHtml(coupon.id)}" title="클릭하여 입력함 해제">✓ 입력함</button>`
              : "";

            const mainLabel = isCode
              ? `<button type="button" class="hub-code-pill js-copy-btn" data-code="${escapeHtml(coupon.code)}" data-coupon-id="${escapeHtml(coupon.id)}" title="클릭하여 코드 복사">${escapeHtml(coupon.code)}</button>`
              : `<span class="hub-offer-title">${escapeHtml(formatDisplayTitle(coupon))}</span>`;

            const userVote = state.userVotes[coupon.id];
            const vc = state.voteCounts[coupon.id] || { up: 0, down: 0 };
            const upNum = vc.up + (userVote === "up" && !vc._synced ? 1 : 0);
            const downNum = vc.down + (userVote === "down" && !vc._synced ? 1 : 0);
            const voteHtml = isCode
              ? `
                <span class="vote-group" role="group" aria-label="코드 작동 여부 피드백">
                  <button type="button" class="vote-btn ${userVote === "up" ? "active-up" : ""}" data-vote="up" data-vote-id="${escapeHtml(coupon.id)}" title="이 코드 정상 작동해요" aria-label="이 코드 정상 작동해요">✓ 됨${upNum > 0 ? ` <span>${upNum}</span>` : ""}</button>
                  <button type="button" class="vote-btn ${userVote === "down" ? "active-down" : ""}" data-vote="down" data-vote-id="${escapeHtml(coupon.id)}" title="이 코드 만료·오류예요" aria-label="이 코드 만료·오류예요">✕ 만료${downNum > 0 ? ` <span>${downNum}</span>` : ""}</button>
                </span>
              `
              : "";

            const rowActions = isCode
              ? `
                ${voteHtml}
                <button type="button" class="btn btn-secondary btn-xs js-copy-btn" data-code="${escapeHtml(coupon.code)}" data-coupon-id="${escapeHtml(coupon.id)}">복사</button>
                <a class="btn btn-primary btn-xs${action.external ? " js-copy-go-btn" : ""}" ${action.external ? `data-code="${escapeHtml(coupon.code)}" data-coupon-id="${escapeHtml(coupon.id)}" ` : ""}href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
              `
              : `
                <a class="btn btn-primary btn-xs" href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
              `;

            return `
              <div class="hub-row is-${computedStatus} ${isRedeemed ? "is-redeemed" : ""}">
                <div class="hub-row-main">
                  <div class="hub-row-top">
                    ${statusDot}
                    ${newBadge}
                    ${mainLabel}
                    ${formatCheckedBadgeHtml(coupon)}
                    ${formatServerBadgeHtml(coupon)}
                    ${redeemedBadge}
                    <span class="hub-countdown" data-countdown="${escapeHtml(coupon.expires_at || "")}" data-permanent="${coupon.is_permanent ? "true" : "false"}">${escapeHtml(formatCountdown(coupon.expires_at, nowMs, coupon.is_permanent === true))}</span>
                  </div>
                  <p class="hub-reward">${escapeHtml(coupon.reward_summary)}</p>
                  ${formatTrustMeta(coupon, true)}
                </div>
                <div class="hub-row-actions">
                  ${rowActions}
                </div>
              </div>
            `;
          })
          .join("");

        const expandBtnHtml =
          hiddenCount > 0 || (isExpanded && items.length > MAX_VISIBLE_ROWS)
            ? `<button type="button" class="hub-expand-btn" data-expand-game="${escapeHtml(gameId)}">${isExpanded ? "접기 ▲" : `+ ${hiddenCount}개 더보기 ▼`}</button>`
            : "";

        const latestVerifiedMs = items.reduce((max, x) => {
          const t = Date.parse(x.coupon.last_checked_at || x.coupon.verified_at || x.coupon.updated_at || 0);
          return !Number.isNaN(t) && t > max ? t : max;
        }, 0);
        let verifiedBadgeHtml = "";
        if (latestVerifiedMs > 0) {
          const diffHours = Math.floor((nowMs - latestVerifiedMs) / 3600000);
          const vLabel = diffHours < 24 ? "오늘" : diffHours < 168 ? `${Math.floor(diffHours / 24)}일 전` : `${new Date(latestVerifiedMs).getMonth() + 1}.${new Date(latestVerifiedMs).getDate()}`;
          verifiedBadgeHtml = `<span class="hub-verified-badge" title="공식 출처 기준 최근 확인일">✓ ${escapeHtml(vLabel)}</span>`;
        }

        const catSlug = game?.category || items[0].coupon.category;
        const ambientImg = game?.banner || game?.image || "";
        const ambientHtml = ambientImg
          ? `<div class="hub-card-ambient" style="background-image: url('${escapeHtml(ambientImg)}');" aria-hidden="true"></div>`
          : "";

        return `
          <article class="hub-card cat-${escapeHtml(catSlug)} ${isPinned ? "is-pinned" : ""} ${hasExpiring ? "has-expiring" : ""}">
            ${ambientHtml}
            ${steamBannerHtml}
            <div class="hub-card-head">
              <div class="hub-head-top">
                <div class="hub-game-meta">
                  ${renderGameAvatar(game, gameId, "md")}
                  <a class="game-link" href="/guide/${escapeHtml(game?.slug || gameId)}/">${escapeHtml(game?.short_name || gameId)}</a>
                </div>
                <div class="hub-head-actions">
                  <button type="button" class="hub-share-btn" data-share-game="${escapeHtml(gameId)}" title="길드·디스코드 공유용 복사">공유</button>
                  <button type="button" class="pin-btn ${isPinned ? "is-pinned" : ""}" data-pin-game="${escapeHtml(gameId)}" aria-label="내 게임 상단 고정" title="${isPinned ? "상단 고정 해제" : "내 게임 상단 고정"}">${isPinned ? "★" : "☆"}</button>
                </div>
              </div>
              <div class="hub-head-bottom">
                <div class="hub-meta-sub">
                  <span class="hub-count-badge">${activeCount > 0 ? `${activeCount}건 진행` : `${items.length}건`}</span>
                  <span class="hub-cat-label">${escapeHtml(catObj?.label || items[0].coupon.category)}</span>
                  ${verifiedBadgeHtml}
                </div>
                <a class="hub-guide-link" href="/guide/${escapeHtml(game?.slug || gameId)}/">가이드 &rarr;</a>
              </div>
            </div>
            <div class="hub-rows">
              ${rowsHtml}
            </div>
            ${expandBtnHtml}
          </article>
        `;
      })
      .join("");
  }

  function renderFlatCards(filtered, nowMs) {
    els.couponGrid.className = "coupon-grid";
    els.couponGrid.innerHTML = filtered
      .map(({ coupon, computedStatus }) => {
        const game = state.gamesMap.get(coupon.game_id);
        const catObj = state.categories.find((c) => c.id === coupon.category);
        const action = buildRedeemHref(coupon, game);
        const steamAppId = extractSteamAppId(coupon.claim_url);
        const flatCoverUrl =
          coupon.image ||
          (steamAppId ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg` : "");
        const steamBannerHtml = flatCoverUrl
          ? `<div class="card-steam-banner"><img src="${escapeHtml(flatCoverUrl)}" alt="" loading="lazy" onerror="this.parentElement.remove()"></div>`
          : "";

        const statusBadge =
          computedStatus === "expiring"
            ? `<span class="badge badge-flash">긴급 마감 임박</span>`
            : computedStatus === "expired"
              ? `<span class="badge badge-expired">만료됨</span>`
              : `<span class="badge badge-active">진행 중</span>`;

        const codeBlock =
          coupon.offer_type === "redeem_code" && coupon.code
            ? `<div class="code-box"><span>${escapeHtml(coupon.code)}</span></div>`
            : "";

        const actionsHtml =
          coupon.offer_type === "redeem_code" && coupon.code
            ? `
              <div class="card-actions">
                <button type="button" class="btn btn-secondary js-copy-btn" data-code="${escapeHtml(coupon.code)}" data-coupon-id="${escapeHtml(coupon.id)}">코드 복사</button>
                <a class="btn btn-primary${action.external ? " js-copy-go-btn" : ""}" ${action.external ? `data-code="${escapeHtml(coupon.code)}" data-coupon-id="${escapeHtml(coupon.id)}" ` : ""}href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
              </div>
            `
            : `
              <div class="card-actions single">
                <a class="btn btn-primary" href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
              </div>
            `;

        const isPinned = state.pinnedGames.has(coupon.game_id);
        const isRedeemed = state.redeemedIds.has(coupon.id);

        return `
          <article class="coupon-card is-${computedStatus} ${isPinned ? "is-pinned" : ""} ${isRedeemed ? "is-redeemed" : ""}" data-expires-at="${escapeHtml(coupon.expires_at || "")}" data-is-flash="${coupon.is_flash ? "true" : "false"}" data-status="${escapeHtml(coupon.status)}">
            ${steamBannerHtml}
            <div class="card-top">
              <div class="game-title-wrap">
                <button type="button" class="pin-btn ${isPinned ? "is-pinned" : ""}" data-pin-game="${escapeHtml(coupon.game_id)}" aria-label="내 게임 상단 고정" title="${isPinned ? "상단 고정 해제" : "내 게임 상단 고정"}">${isPinned ? "★" : "☆"}</button>
                ${renderGameAvatar(game, coupon.game_id, "sm")}
                <a class="game-link" href="/guide/${escapeHtml(game?.slug || coupon.game_id)}/">${escapeHtml(game?.short_name || coupon.game_id)}</a>
              </div>
              <div class="badge-group">
                ${statusBadge}
                <span class="badge badge-category">${escapeHtml(catObj?.label || coupon.category)}</span>
                ${formatCheckedBadgeHtml(coupon)}
                ${formatServerBadgeHtml(coupon)}
              </div>
            </div>
            <h3 class="coupon-title">${escapeHtml(formatDisplayTitle(coupon))}</h3>
            <p class="coupon-reward">${escapeHtml(coupon.reward_summary)}</p>
            ${coupon.note ? `<p class="coupon-note">${escapeHtml(coupon.note)}</p>` : ""}
            <div class="countdown-row">
              <span>남은 시간</span>
              <span class="countdown-timer" data-countdown="${escapeHtml(coupon.expires_at || "")}" data-permanent="${coupon.is_permanent ? "true" : "false"}">${escapeHtml(formatCountdown(coupon.expires_at, nowMs, coupon.is_permanent === true))}</span>
            </div>
            ${formatTrustMeta(coupon, false)}
            ${codeBlock}
            ${actionsHtml}
          </article>
        `;
      })
      .join("");
  }

  function updateSectionHeading(count) {
    if (!els.listHeading) return;
    const summaryLabels = {
      "new-today": "오늘 신규 쿠폰 & 무료 배포",
      "expiring-today": "오늘 만료 예정 혜택",
      "expiring-3d": "3일 내 만료 예정 혜택",
    };
    const labels = {
      active: "진행 중 쿠폰 & 무료 배포",
      expiring: "긴급 마감 임박 혜택",
      expired: "만료된 쿠폰 아카이브",
      all: "전체 쿠폰 및 무료 배포",
    };
    const title = (state.summaryFilter && summaryLabels[state.summaryFilter]) || labels[state.selectedStatus] || labels.active;
    els.listHeading.innerHTML = `${title} (<span id="resultCount">${count}</span>)`;
    els.resultCount = document.getElementById("resultCount");
  }

  function renderCoupons() {
    if (!els.couponGrid) return;
    const nowMs = Date.now();
    const filtered = getFilteredCoupons(nowMs);
    updateSectionHeading(filtered.length);

    if (filtered.length === 0) {
      els.couponGrid.innerHTML = "";
      if (els.emptyState) els.emptyState.hidden = false;
      return;
    }

    if (els.emptyState) els.emptyState.hidden = true;

    if (state.viewMode === "cards") {
      renderFlatCards(filtered, nowMs);
    } else {
      renderGroupedHub(filtered, nowMs);
    }
  }

  const KST_DAY_FMT = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  function calcKstDayDiff(targetMs, nowMs) {
    const a = Date.parse(`${KST_DAY_FMT.format(new Date(targetMs))}T00:00:00+09:00`);
    const b = Date.parse(`${KST_DAY_FMT.format(new Date(nowMs))}T00:00:00+09:00`);
    return Math.round((a - b) / 86400000);
  }

  function renderExpiringWidget() {
    if (!els.expiringWidget) return;
    const items = els.expiringWidget.querySelectorAll(".expiring-item[data-expiring-exp]");
    if (!items.length) return;

    const nowMs = Date.now();
    let visibleCount = 0;
    items.forEach((item) => {
      const expStr = item.getAttribute("data-expiring-exp");
      const expMs = expStr ? Date.parse(expStr) : NaN;
      if (Number.isNaN(expMs) || expMs <= nowMs) {
        item.hidden = true;
        return;
      }
      const dayDiff = calcKstDayDiff(expMs, nowMs);
      if (dayDiff > 7) {
        item.hidden = true;
        return;
      }
      item.hidden = false;
      visibleCount += 1;

      const badge = item.querySelector("[data-dday-exp]");
      if (badge) {
        const diffMs = expMs - nowMs;
        const label = dayDiff <= 0
          ? (diffMs < 6 * 3600 * 1000 ? `${Math.max(1, Math.ceil(diffMs / 3600000))}시간 남음` : "오늘 마감")
          : `D-${dayDiff}`;
        if (badge.textContent !== label) badge.textContent = label;
        badge.classList.toggle("is-today", dayDiff <= 0);
        badge.classList.toggle("is-soon", dayDiff > 0 && dayDiff <= 2);
      }
    });

    const countEl = document.getElementById("expiringWidgetCount");
    if (countEl) countEl.textContent = String(visibleCount);
    els.expiringWidget.hidden = visibleCount === 0;
  }

  function tickCountdowns() {
    const nowMs = Date.now();
    document.querySelectorAll("[data-countdown]").forEach((el) => {
      const exp = el.getAttribute("data-countdown");
      const isPerm = el.getAttribute("data-permanent") === "true";
      el.textContent = formatCountdown(exp || null, nowMs, isPerm);
    });
    renderExpiringWidget();
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = "복사됨 ✓";
      btn.classList.add("btn-copied");
      setTimeout(() => {
        btn.textContent = orig;
        btn.classList.remove("btn-copied");
      }, 1800);
    }
    showToast(`코드 복사 완료: ${text}`);
  }

  function bindEvents() {
    els.searchInput?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      if (els.clearSearch) els.clearSearch.hidden = !state.searchQuery;
      renderCoupons();
    });

    els.clearSearch?.addEventListener("click", () => {
      state.searchQuery = "";
      if (els.searchInput) els.searchInput.value = "";
      els.clearSearch.hidden = true;
      renderCoupons();
    });

    els.categoryFilters?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-category]");
      if (!btn) return;
      state.selectedCategory = btn.getAttribute("data-category") || "all";
      renderCategoryChips();
      renderExpiringWidget();
      renderCoupons();
    });

    function syncSummaryChipUI() {
      els.summaryChipsBar?.querySelectorAll("[data-summary-filter]").forEach((chip) => {
        const active = chip.getAttribute("data-summary-filter") === state.summaryFilter;
        chip.classList.toggle("active", active);
        chip.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }

    els.summaryChipsBar?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-summary-filter]");
      if (!btn) return;
      const next = btn.getAttribute("data-summary-filter");
      state.summaryFilter = state.summaryFilter === next ? null : next;
      if (state.summaryFilter) {
        state.selectedStatus = "active";
        els.statusFilters?.querySelectorAll(".chip").forEach((c) => {
          c.classList.toggle("active", c.getAttribute("data-status") === "active");
        });
      }
      syncSummaryChipUI();
      renderCoupons();
      if (state.summaryFilter && els.listHeading) {
        els.listHeading.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    els.statusFilters?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-status]");
      if (!btn) return;
      state.summaryFilter = null;
      syncSummaryChipUI();
      state.selectedStatus = btn.getAttribute("data-status") || "active";
      els.statusFilters.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      renderCoupons();
    });

    els.viewToggle?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-view]");
      if (!btn) return;
      state.viewMode = btn.getAttribute("data-view") || "grouped";
      els.viewToggle.querySelectorAll(".view-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderCoupons();
    });

    els.toggleAllGuidesBtn?.addEventListener("click", () => {
      if (!els.guideGrid) return;
      const collapsed = els.guideGrid.classList.toggle("is-collapsed");
      els.toggleAllGuidesBtn.textContent = collapsed ? "전체 가이드 펼치기" : "가이드 접기";
    });

    els.resetFiltersBtn?.addEventListener("click", () => {
      state.selectedCategory = "all";
      state.selectedStatus = "active";
      state.summaryFilter = null;
      syncSummaryChipUI();
      state.searchQuery = "";
      if (els.searchInput) els.searchInput.value = "";
      if (els.clearSearch) els.clearSearch.hidden = true;
      els.statusFilters?.querySelectorAll(".chip").forEach((c) => {
        c.classList.toggle("active", c.getAttribute("data-status") === "active");
      });
      renderCategoryChips();
      renderExpiringWidget();
      renderCoupons();
    });

    els.resetRedeemedBtn?.addEventListener("click", () => {
      state.redeemedIds.clear();
      saveJsonSet(REDEEMED_STORAGE_KEY, state.redeemedIds);
      updateResetRedeemedBtn();
      renderCoupons();
      showToast("입력 완료 체크를 초기화했습니다.");
    });

    els.shareCopyHubBtn?.addEventListener("click", () => {
      const nowMs = Date.now();
      const activeList = state.coupons.filter((c) => getCouponStatus(c, nowMs) !== "expired");
      if (!activeList.length) {
        showToast("복사할 진행 중 항목이 없습니다.");
        return;
      }
      const lines = activeList.map((c) => {
        const gName = state.gamesMap.get(c.game_id)?.short_name || c.game_id;
        const val = c.code ? c.code : (c.claim_url || `https://codedropkr.com/guide/${c.game_id}/`);
        return `• [${gName}] ${formatDisplayTitle(c)} → ${val}`;
      });
      const text = `[CodeDrop 진행 중 쿠폰·무료배포]\n${lines.join("\n")}\n\n👉 전체 확인: https://codedropkr.com/`;
      copyText(text, els.shareCopyHubBtn);
      showToast(`진행 중 ${activeList.length}건 공유 목록 복사 완료!`);
    });

    document.addEventListener("click", (e) => {
      const quickCat = e.target.closest("[data-quick-cat]");
      if (quickCat) {
        const cat = quickCat.getAttribute("data-quick-cat") || "all";
        state.selectedCategory = cat;
        renderCategoryChips();
        renderExpiringWidget();
        renderCoupons();
      }

      const quickSearch = e.target.closest("[data-quick-search]");
      if (quickSearch) {
        const q = quickSearch.getAttribute("data-quick-search") || "";
        const isSame = state.searchQuery === q;
        state.searchQuery = isSame ? "" : q;
        if (els.searchInput) els.searchInput.value = state.searchQuery;
        if (els.clearSearch) els.clearSearch.hidden = !state.searchQuery;
        document.querySelectorAll(".quick-pill").forEach((p) => {
          p.classList.toggle("active", !isSame && p === quickSearch);
        });
        renderMyGamesBar();
        renderCoupons();
        return;
      }

      const shareGameBtn = e.target.closest("[data-share-game]");
      if (shareGameBtn) {
        const gameId = shareGameBtn.getAttribute("data-share-game");
        if (!gameId) return;
        const game = state.gamesMap.get(gameId);
        const nowMs = Date.now();
        const activeItems = state.coupons.filter(
          (c) => c.game_id === gameId && getCouponStatus(c, nowMs) !== "expired"
        );
        if (!activeItems.length) {
          showToast("공유할 진행 중 쿠폰이 없습니다.");
          return;
        }
        const gName = game?.short_name || game?.name || gameId;
        const lines = activeItems.map((c) => {
          const codeOrTitle = c.code ? c.code : formatDisplayTitle(c);
          return `- ${codeOrTitle} (${c.reward_summary})`;
        });
        const guideUrl = `https://codedropkr.com/guide/${game?.slug || gameId}/`;
        const shareText = `[${gName}] 최신 쿠폰 정리\n${lines.join("\n")}\n출처: ${guideUrl}`;
        copyText(shareText, shareGameBtn);
        showToast(`${gName} 길드·디스코드 공유용 복사 완료!`);
        return;
      }

      const toggleRedeemBtn = e.target.closest("[data-toggle-redeem]");
      if (toggleRedeemBtn) {
        const cid = toggleRedeemBtn.getAttribute("data-toggle-redeem");
        if (!cid) return;
        if (state.redeemedIds.has(cid)) {
          state.redeemedIds.delete(cid);
          showToast("입력 체크 해제됨");
        } else {
          state.redeemedIds.add(cid);
          showToast("✓ 입력함 체크됨");
        }
        saveJsonSet(REDEEMED_STORAGE_KEY, state.redeemedIds);
        updateResetRedeemedBtn();
        renderCoupons();
        return;
      }

      const voteBtn = e.target.closest("[data-vote]");
      if (voteBtn) {
        const cid = voteBtn.getAttribute("data-vote-id");
        const vType = voteBtn.getAttribute("data-vote");
        if (!cid || (vType !== "up" && vType !== "down")) return;
        if (state.userVotes[cid]) {
          showToast("이미 이 코드에 피드백을 남겼습니다.");
          return;
        }
        state.userVotes[cid] = vType;
        saveJsonObj(VOTE_STORAGE_KEY, state.userVotes);
        renderCoupons();
        showToast(vType === "up" ? "✓ 작동 확인 피드백 감사합니다!" : "✕ 만료/오류 피드백 감사합니다!");
        fetch("/api/vote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: cid, vote: vType }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((res) => {
            if (res?.persistent && res?.counts) {
              state.voteCounts[cid] = { ...res.counts, _synced: true };
              renderCoupons();
            }
          })
          .catch(() => {
            // graceful fallback: local state already updated
          });
        return;
      }

      const expandBtn = e.target.closest("[data-expand-game]");
      if (expandBtn) {
        const gameId = expandBtn.getAttribute("data-expand-game");
        if (!gameId) return;
        if (state.expandedGroups.has(gameId)) state.expandedGroups.delete(gameId);
        else state.expandedGroups.add(gameId);
        renderCoupons();
        return;
      }

      const pinBtn = e.target.closest("[data-pin-game]");
      if (pinBtn) {
        const gameId = pinBtn.getAttribute("data-pin-game");
        if (!gameId) return;
        const gameName = state.gamesMap.get(gameId)?.short_name || gameId;
        if (state.pinnedGames.has(gameId)) {
          state.pinnedGames.delete(gameId);
          showToast(`${gameName} 상단 고정 해제`);
        } else {
          state.pinnedGames.add(gameId);
          showToast(`★ ${gameName} 상단 고정됨`);
        }
        saveJsonSet(PIN_STORAGE_KEY, state.pinnedGames);
        renderMyGamesBar();
        renderCoupons();
        return;
      }

      const copyGoBtn = e.target.closest(".js-copy-go-btn");
      if (copyGoBtn) {
        const code = copyGoBtn.getAttribute("data-code");
        const cid = copyGoBtn.getAttribute("data-coupon-id");
        if (cid) {
          state.redeemedIds.add(cid);
          saveJsonSet(REDEEMED_STORAGE_KEY, state.redeemedIds);
          updateResetRedeemedBtn();
        }
        if (code) {
          copyText(code, null);
          showToast(`코드 복사 완료: ${code} — 입력 페이지로 이동합니다.`);
          if (cid) renderCoupons();
        }
        return;
      }

      const copyBtn = e.target.closest(".js-copy-btn");
      if (!copyBtn) return;
      const code = copyBtn.getAttribute("data-code");
      const cid = copyBtn.getAttribute("data-coupon-id");
      if (cid) {
        state.redeemedIds.add(cid);
        saveJsonSet(REDEEMED_STORAGE_KEY, state.redeemedIds);
        updateResetRedeemedBtn();
        if (code) {
          copyText(code, copyBtn);
          renderCoupons();
        }
        return;
      }
      if (code) copyText(code, copyBtn);
    });
  }

  async function fetchVoteCounts() {
    const nowMs = Date.now();
    const activeIds = state.coupons
      .filter((c) => c.offer_type === "redeem_code" && getCouponStatus(c, nowMs) !== "expired")
      .slice(0, 100)
      .map((c) => c.id);
    if (!activeIds.length) return;
    try {
      const res = await fetch(`/api/vote?ids=${encodeURIComponent(activeIds.join(","))}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.persistent && data?.counts) {
        for (const [k, v] of Object.entries(data.counts)) {
          state.voteCounts[k] = { ...v, _synced: true };
        }
        renderCoupons();
      }
    } catch {
      // graceful fallback
    }
  }

  async function init() {
    bindEvents();
    const codiTipBar = document.getElementById("codiTipBar");
    const codiTipCloseBtn = document.getElementById("codiTipCloseBtn");
    if (codiTipBar) {
      const tipKey = "codedrop_codi_tip_dismissed_v1";
      try {
        if (localStorage.getItem(tipKey) === "1") codiTipBar.hidden = true;
      } catch {
        // ignore storage errors
      }
      codiTipCloseBtn?.addEventListener("click", () => {
        codiTipBar.hidden = true;
        try {
          localStorage.setItem(tipKey, "1");
        } catch {
          // ignore storage errors
        }
      });
    }
    try {
      const [categoriesRes, gamesRes, couponsRes, eventsRes] = await Promise.all([
        fetch("/data/categories.json"),
        fetch("/data/games.json"),
        fetch("/data/coupons.json"),
        fetch("/data/events.json").catch(() => null),
      ]);
      state.categories = await categoriesRes.json();
      const games = await gamesRes.json();
      games.forEach((g) => state.gamesMap.set(g.id, g));
      state.coupons = await couponsRes.json();
      if (eventsRes && eventsRes.ok) {
        state.events = await eventsRes.json();
      }

      if (window.CODEDROP_LIVE_ENDPOINT) {
        try {
          const liveRes = await fetch(window.CODEDROP_LIVE_ENDPOINT);
          if (liveRes.ok) {
            const liveCoupons = await liveRes.json();
            const existingIds = new Set(state.coupons.map((c) => c.id));
            liveCoupons.forEach((c) => {
              if (!existingIds.has(c.id)) state.coupons.unshift(c);
            });
          }
        } catch {
          // ignore live endpoint error
        }
      }

      updateHeroStats();
      renderNextEventBar();
      updateResetRedeemedBtn();
      renderMyGamesBar();
      renderCategoryChips();
      renderExpiringWidget();
      renderCoupons();
      fetchVoteCounts();
      setInterval(tickCountdowns, 1000);
      setTimeout(() => {
        try {
          localStorage.setItem(LAST_VISIT_KEY, String(Date.now()));
        } catch {
          // ignore
        }
      }, 3000);
    } catch (err) {
      console.error("데이터 로드 실패:", err);
    }
  }

  init();
})();
