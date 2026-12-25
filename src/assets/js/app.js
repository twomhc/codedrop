(() => {
  const PIN_STORAGE_KEY = "codedrop_pinned_games";

  function loadPinnedGames() {
    try {
      const raw = localStorage.getItem(PIN_STORAGE_KEY);
      const parsed = JSON.parse(raw || "[]");
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  function savePinnedGames(pinSet) {
    try {
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify([...pinSet]));
    } catch {
      // ignore storage quota errors
    }
  }

  const state = {
    categories: [],
    gamesMap: new Map(),
    coupons: [],
    pinnedGames: loadPinnedGames(),
    selectedCategory: "all",
    selectedStatus: "all",
    searchQuery: "",
  };

  const els = {
    searchInput: document.getElementById("searchInput"),
    clearSearch: document.getElementById("clearSearch"),
    categoryFilters: document.getElementById("categoryFilters"),
    statusFilters: document.getElementById("statusFilters"),
    couponGrid: document.getElementById("couponGrid"),
    resultCount: document.getElementById("resultCount"),
    emptyState: document.getElementById("emptyState"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    expiringWidget: document.getElementById("expiringWidget"),
    shareCopyHubBtn: document.getElementById("shareCopyHubBtn"),
    toast: document.getElementById("toast"),
  };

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

  function formatCountdown(expiresAt, nowMs = Date.now()) {
    if (!expiresAt) return "상시 / 별도 공지 시까지";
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

    if (days > 0) return `D-${days} ${pad(hours)}:${pad(mins)}:${pad(secs)} 남음`;
    return `${pad(hours)}:${pad(mins)}:${pad(secs)} 남음`;
  }

  function isExternalOfficialUrl(url) {
    const raw = String(url || "").trim();
    if (!/^https?:\/\//i.test(raw)) return false;
    return !/^https?:\/\/(www\.)?(codedropkr\.com|codedrop\.pages\.dev)(\/|$)/i.test(raw);
  }

  function buildRedeemHref(coupon, game) {
    if (coupon.offer_type === "free_claim") {
      const safeOfficial = isExternalOfficialUrl(game?.official_url) ? game.official_url : null;
      return {
        href: coupon.claim_url || game?.redeem_url || safeOfficial || "#",
        label: "무료 받기 바로가기",
        external: true,
      };
    }
    if (game?.redeem_url_template && coupon.code) {
      return {
        href: game.redeem_url_template.replace("{code}", encodeURIComponent(coupon.code)),
        label: "바로 입력하기",
        external: true,
      };
    }
    if (game?.redeem_url) {
      return {
        href: game.redeem_url,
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

    const chips = [
      `<button type="button" class="chip ${state.selectedCategory === "all" ? "active" : ""}" data-category="all">전체</button>`,
      ...enabled.map(
        (cat) =>
          `<button type="button" class="chip ${state.selectedCategory === cat.id ? "active" : ""}" data-category="${escapeHtml(cat.id)}">${escapeHtml(cat.label)}</button>`
      ),
    ];
    els.categoryFilters.innerHTML = chips.join("");
  }

  function renderCoupons() {
    if (!els.couponGrid) return;
    const nowMs = Date.now();
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = state.coupons
      .map((c) => ({ coupon: c, computedStatus: getCouponStatus(c, nowMs) }))
      .filter(({ coupon, computedStatus }) => {
        if (state.selectedCategory !== "all" && coupon.category !== state.selectedCategory) {
          return false;
        }
        if (state.selectedStatus === "active") {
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

        const rank = { expiring: 0, active: 1, expired: 2 };
        if (rank[a.computedStatus] !== rank[b.computedStatus]) {
          return rank[a.computedStatus] - rank[b.computedStatus];
        }
        return Date.parse(b.coupon.verified_at || 0) - Date.parse(a.coupon.verified_at || 0);
      });

    if (els.resultCount) els.resultCount.textContent = String(filtered.length);

    if (filtered.length === 0) {
      els.couponGrid.innerHTML = "";
      if (els.emptyState) els.emptyState.hidden = false;
      return;
    }

    if (els.emptyState) els.emptyState.hidden = true;

    els.couponGrid.innerHTML = filtered
      .map(({ coupon, computedStatus }) => {
        const game = state.gamesMap.get(coupon.game_id);
        const catObj = state.categories.find((c) => c.id === coupon.category);
        const action = buildRedeemHref(coupon, game);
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
                <button type="button" class="btn btn-secondary js-copy-btn" data-code="${escapeHtml(coupon.code)}">코드 복사</button>
                <a class="btn btn-primary${action.external ? " js-copy-go-btn" : ""}" ${action.external ? `data-code="${escapeHtml(coupon.code)}" ` : ""}href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
              </div>
            `
            : `
              <div class="card-actions single">
                <a class="btn btn-primary" href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
              </div>
            `;

        const isPinned = state.pinnedGames.has(coupon.game_id);

        return `
          <article class="coupon-card is-${computedStatus} ${isPinned ? "is-pinned" : ""}" data-expires-at="${escapeHtml(coupon.expires_at || "")}" data-is-flash="${coupon.is_flash ? "true" : "false"}" data-status="${escapeHtml(coupon.status)}">
            <div class="card-top">
              <div class="game-title-wrap">
                <button type="button" class="pin-btn ${isPinned ? "is-pinned" : ""}" data-pin-game="${escapeHtml(coupon.game_id)}" aria-label="내 게임 상단 고정" title="${isPinned ? "상단 고정 해제" : "내 게임 상단 고정"}">${isPinned ? "★" : "☆"}</button>
                <a class="game-link" href="/guide/${escapeHtml(game?.slug || coupon.game_id)}/">${escapeHtml(game?.short_name || coupon.game_id)}</a>
              </div>
              <div class="badge-group">
                ${statusBadge}
                <span class="badge badge-category">${escapeHtml(catObj?.label || coupon.category)}</span>
              </div>
            </div>
            <h3 class="coupon-title">${escapeHtml(formatDisplayTitle(coupon))}</h3>
            <p class="coupon-reward">${escapeHtml(coupon.reward_summary)}</p>
            ${coupon.note ? `<p class="coupon-note">${escapeHtml(coupon.note)}</p>` : ""}
            <div class="countdown-row">
              <span>남은 시간</span>
              <span class="countdown-timer" data-countdown="${escapeHtml(coupon.expires_at || "")}">${escapeHtml(formatCountdown(coupon.expires_at, nowMs))}</span>
            </div>
            ${codeBlock}
            ${actionsHtml}
          </article>
        `;
      })
      .join("");
  }

  function renderExpiringWidget() {
    if (!els.expiringWidget) return;
    const nowMs = Date.now();
    const soon = state.coupons
      .filter((c) => {
        const st = getCouponStatus(c, nowMs);
        if (st === "expired" || !c.expires_at) return false;
        const diff = Date.parse(c.expires_at) - nowMs;
        return !Number.isNaN(diff) && diff > 0 && diff <= 7 * 24 * 3600 * 1000;
      })
      .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at))
      .slice(0, 4);

    if (!soon.length) {
      els.expiringWidget.hidden = true;
      els.expiringWidget.innerHTML = "";
      return;
    }

    els.expiringWidget.hidden = false;
    els.expiringWidget.innerHTML = `
      <div class="expiring-box">
        <div class="expiring-head">
          <span>⏰ 오늘 · 곧 마감 혜택 (${soon.length})</span>
        </div>
        <div class="expiring-list">
          ${soon.map((c) => {
            const game = state.gamesMap.get(c.game_id);
            const diffDays = Math.floor((Date.parse(c.expires_at) - nowMs) / 86400000);
            const dday = diffDays <= 0 ? "오늘 마감" : `D-${diffDays}`;
            const copyVal = c.code || c.claim_url || `${location.origin}/guide/${game?.slug || c.game_id}/`;
            const btnLabel = c.code ? "코드 복사" : "링크 복사";
            return `
              <div class="expiring-item">
                <div class="expiring-info">
                  <span class="expiring-dday">${escapeHtml(dday)}</span>
                  <span class="expiring-name">${escapeHtml(game?.short_name || c.game_id)} · ${escapeHtml(formatDisplayTitle(c))}</span>
                </div>
                <button type="button" class="btn btn-secondary btn-sm js-copy-btn" data-code="${escapeHtml(copyVal)}">${btnLabel}</button>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  function tickCountdowns() {
    const nowMs = Date.now();
    document.querySelectorAll("[data-countdown]").forEach((el) => {
      const exp = el.getAttribute("data-countdown");
      el.textContent = formatCountdown(exp || null, nowMs);
    });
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

    els.statusFilters?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-status]");
      if (!btn) return;
      state.selectedStatus = btn.getAttribute("data-status") || "all";
      els.statusFilters.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      renderCoupons();
    });

    els.resetFiltersBtn?.addEventListener("click", () => {
      state.selectedCategory = "all";
      state.selectedStatus = "all";
      state.searchQuery = "";
      if (els.searchInput) els.searchInput.value = "";
      if (els.clearSearch) els.clearSearch.hidden = true;
      els.statusFilters?.querySelectorAll(".chip").forEach((c) => {
        c.classList.toggle("active", c.getAttribute("data-status") === "all");
      });
      renderCategoryChips();
      renderExpiringWidget();
      renderCoupons();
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
        savePinnedGames(state.pinnedGames);
        renderCoupons();
        return;
      }

      const copyGoBtn = e.target.closest(".js-copy-go-btn");
      if (copyGoBtn) {
        const code = copyGoBtn.getAttribute("data-code");
        if (code) {
          copyText(code, null);
          showToast(`코드 복사 완료: ${code} — 입력 페이지로 이동합니다.`);
        }
        return;
      }

      const copyBtn = e.target.closest(".js-copy-btn");
      if (!copyBtn) return;
      const code = copyBtn.getAttribute("data-code");
      if (code) copyText(code, copyBtn);
    });
  }

  async function init() {
    bindEvents();
    try {
      const [categoriesRes, gamesRes, couponsRes] = await Promise.all([
        fetch("/data/categories.json"),
        fetch("/data/games.json"),
        fetch("/data/coupons.json"),
      ]);
      state.categories = await categoriesRes.json();
      const games = await gamesRes.json();
      games.forEach((g) => state.gamesMap.set(g.id, g));
      state.coupons = await couponsRes.json();

      // [트랙 2 확장 훅] 추후 Workers KV 실시간 속보 엔드포인트 활성화 시 자동 병합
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
          // 실시간 엔드포인트 오류 시 정적 데이터로 정상 동작
        }
      }

      renderCategoryChips();
      renderExpiringWidget();
      renderCoupons();
      setInterval(tickCountdowns, 1000);
    } catch (err) {
      console.error("데이터 로드 실패:", err);
    }
  }

  init();
})();
