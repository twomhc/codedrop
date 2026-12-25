(() => {
  const toast = document.getElementById("toast");
  const tabs = document.getElementById("detailStatusTabs");
  const list = document.getElementById("detailCouponList");

  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.remove("show"), 2000);
  }

  function formatCountdown(expiresAt) {
    if (!expiresAt) return "상시 / 별도 공지 시까지";
    const expMs = Date.parse(expiresAt);
    if (Number.isNaN(expMs)) return "-";
    const diff = expMs - Date.now();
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

  function tickCountdowns() {
    document.querySelectorAll("[data-countdown]").forEach((el) => {
      el.textContent = formatCountdown(el.getAttribute("data-countdown"));
    });
  }

  function filterCards(mode) {
    if (!list) return;
    list.querySelectorAll(".coupon-card").forEach((card) => {
      const isExpired = card.classList.contains("is-expired");
      card.hidden = mode === "available" && isExpired;
    });
  }

  tabs?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-filter]");
    if (!btn) return;
    tabs.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    filterCards(btn.getAttribute("data-filter"));
  });

  document.addEventListener("click", async (e) => {
    const copyGoBtn = e.target.closest(".js-copy-go-btn");
    if (copyGoBtn) {
      const code = copyGoBtn.getAttribute("data-code");
      if (code) {
        try {
          await navigator.clipboard.writeText(code);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = code;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        showToast(`코드 복사 완료: ${code} — 입력 페이지로 이동합니다.`);
      }
      return;
    }

    const copyBtn = e.target.closest(".js-copy-btn");
    if (!copyBtn) return;
    const code = copyBtn.getAttribute("data-code");
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const orig = copyBtn.textContent;
    copyBtn.textContent = "복사됨 ✓";
    copyBtn.classList.add("btn-copied");
    setTimeout(() => {
      copyBtn.textContent = orig;
      copyBtn.classList.remove("btn-copied");
    }, 1800);
    showToast(`코드 복사 완료: ${code}`);
  });

  document.getElementById("shareCopyGuideBtn")?.addEventListener("click", async () => {
    if (!list) return;
    const activeCards = [...list.querySelectorAll(".coupon-card:not(.is-expired)")];
    if (!activeCards.length) {
      showToast("복사할 진행 중 항목이 없습니다.");
      return;
    }
    const pageTitle = document.querySelector(".detail-header h1")?.textContent?.trim() || "CodeDrop";
    const lines = activeCards.map((card) => {
      const title = card.querySelector(".coupon-title")?.textContent?.trim() || "";
      const code = card.querySelector(".code-box span")?.textContent?.trim();
      const link = card.querySelector(".card-actions a.btn-primary")?.getAttribute("href") || "";
      return `• ${title} → ${code || link}`;
    });
    const shareUrl = `https://codedropkr.com${location.pathname}`;
    const text = `[${pageTitle}]\n${lines.join("\n")}\n\n👉 가이드 보기: ${shareUrl}`;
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
    showToast(`진행 중 ${activeCards.length}건 공유 목록 복사 완료!`);
  });

  filterCards("available");
  tickCountdowns();
  setInterval(tickCountdowns, 1000);
})();
