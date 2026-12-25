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

  function formatCountdown(expiresAt, isPermanent = false) {
    if (!expiresAt) return isPermanent ? "상시 / 별도 공지 시까지" : "기한 미정";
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
      const isPerm = el.getAttribute("data-permanent") === "true";
      el.textContent = formatCountdown(el.getAttribute("data-countdown"), isPerm);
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

  const DIAG_TIPS = {
    "case-space": {
      title: "대소문자 / 앞뒤 공백 오류",
      body: "직접 입력하거나 드래그 복사 시 앞뒤에 빈칸이 들어가면 실패하는 경우가 많습니다. 상단의 '코드 복사' 버튼을 누른 뒤 입력창을 길게 눌러 붙여넣고, 끝부분 공백이 없는지 확인해 주세요.",
    },
    "server-region": {
      title: "서버 / 지역 불일치",
      body: "웹 리딤 페이지(원신·스타레일·젠레스 등)를 이용할 때는 로그인한 계정과 실제 플레이 중인 서버(Asia / KR 등)가 일치해야 합니다. 글로벌·일본·대만 전용 코드는 한국 서버에서 작동하지 않을 수 있습니다.",
    },
    "already-used": {
      title: "이미 사용한 코드",
      body: "대부분의 리딤코드는 계정당 1회만 사용할 수 있습니다. 이전에 동일 계열 이벤트로 수령했거나, 보상이 이미 우편함에 도착해 있는지 게임 내 우편함을 먼저 확인해 주세요.",
    },
    "level-req": {
      title: "계정 레벨 / 튜토리얼 조건 미달",
      body: "일부 게임(예: 원신 모험 등급 10 이상, 튜토리얼 챕터 완료 등)은 특정 레벨이나 튜토리얼을 마쳐야 리딤 기능이 열리거나 코드를 수령할 수 있습니다.",
    },
    "expired-limit": {
      title: "선착순 소진 / 유효기간 만료",
      body: "특별 방송 쿠폰은 보통 12~24시간 내 조기 마감되며, 일부 코드는 선착순 수량 제한이 있습니다. CodeDrop 메인 화면에서 '마감 임박'이나 '만료 코드 아카이브' 상태를 함께 확인해 주세요.",
    },
  };

  const diagPanel = document.getElementById("diagPanel");
  document.querySelectorAll(".diag-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const key = chip.getAttribute("data-diag");
      const tip = DIAG_TIPS[key];
      if (!tip || !diagPanel) return;
      const wasActive = chip.classList.contains("active");
      document.querySelectorAll(".diag-chip").forEach((c) => c.classList.remove("active"));
      if (wasActive) {
        diagPanel.hidden = true;
        diagPanel.innerHTML = "";
        return;
      }
      chip.classList.add("active");
      diagPanel.hidden = false;
      diagPanel.innerHTML = `<strong>${tip.title}</strong><p>${tip.body}</p>`;
    });
  });

  filterCards("available");
  tickCountdowns();
  setInterval(tickCountdowns, 1000);
})();
