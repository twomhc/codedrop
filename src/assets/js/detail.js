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

  filterCards("available");
  tickCountdowns();
  setInterval(tickCountdowns, 1000);
})();
