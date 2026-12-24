(() => {
  const toast = document.getElementById("toast");
  const dateFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.remove("show"), 2000);
  }

  function ddayLabel(dateKey) {
    const todayKey = dateFmt.format(new Date());
    const a = Date.parse(`${dateKey}T00:00:00+09:00`);
    const b = Date.parse(`${todayKey}T00:00:00+09:00`);
    const diff = Math.round((a - b) / 86400000);
    if (diff < 0) return "마감됨";
    if (diff === 0) return "오늘 마감";
    return `D-${diff}`;
  }

  function refreshDdays() {
    document.querySelectorAll(".js-cal-dday[data-cal-day]").forEach((el) => {
      el.textContent = ddayLabel(el.getAttribute("data-cal-day"));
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
    showToast(`복사 완료: ${text}`);
  }

  document.addEventListener("click", (e) => {
    const copyBtn = e.target.closest(".js-copy-btn");
    if (copyBtn) {
      const value = copyBtn.getAttribute("data-code");
      if (value) copyText(value, copyBtn);
      return;
    }

    const cell = e.target.closest(".cal-cell.has-expiry");
    if (!cell) return;
    const dateKey = cell.getAttribute("data-cal-date");
    const group = document.getElementById(`day-${dateKey}`);
    if (!group) return;
    group.scrollIntoView({ behavior: "smooth", block: "start" });
    group.classList.add("is-highlight");
    clearTimeout(showToast._hlTimer);
    showToast._hlTimer = setTimeout(() => group.classList.remove("is-highlight"), 1800);
    try {
      history.replaceState(null, "", `#day-${dateKey}`);
    } catch {
      // ignore history errors
    }
  });

  if (location.hash.startsWith("#day-")) {
    document.getElementById(location.hash.slice(1))?.classList.add("is-highlight");
  }

  refreshDdays();
  setInterval(refreshDdays, 60000);
})();
