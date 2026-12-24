import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const SITE_URL = (process.env.SITE_URL || "https://codedropkr.com").replace(/\/+$/, "");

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

function buildAction(coupon, game) {
  if (coupon.offer_type === "free_claim") {
    return {
      href: coupon.claim_url || game?.redeem_url || game?.official_url || "#",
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

function renderCouponCard(coupon, game, catLabel) {
  const status = getStatus(coupon);
  const action = buildAction(coupon, game);
  const statusBadge =
    status === "expiring"
      ? `<span class="badge badge-flash">긴급 마감 임박</span>`
      : status === "expired"
        ? `<span class="badge badge-expired">만료됨</span>`
        : `<span class="badge badge-active">진행 중</span>`;

  const codeBox =
    coupon.offer_type === "redeem_code" && coupon.code
      ? `<div class="code-box"><span>${escapeHtml(coupon.code)}</span></div>`
      : "";

  const actions =
    coupon.offer_type === "redeem_code" && coupon.code
      ? `
        <div class="card-actions">
          <button type="button" class="btn btn-secondary js-copy-btn" data-code="${escapeHtml(coupon.code)}">코드 복사</button>
          <a class="btn btn-primary" href="${escapeHtml(action.href)}" ${action.external ? 'target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(action.label)}</a>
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
        </div>
      </div>
      <h3 class="coupon-title">${escapeHtml(formatDisplayTitle(coupon))}</h3>
      <p class="coupon-reward">${escapeHtml(coupon.reward_summary)}</p>
      ${coupon.note ? `<p class="coupon-note">${escapeHtml(coupon.note)}</p>` : ""}
      <div class="countdown-row">
        <span>남은 시간</span>
        <span class="countdown-timer" data-countdown="${escapeHtml(coupon.expires_at || "")}">계산 중...</span>
      </div>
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
  const seoIntroHtml = `<p class="section-desc">최신 <strong>${escapeHtml(kw2)}</strong>${josa(kw2, "과", "와")} <strong>${escapeHtml(kw3)}</strong> 등 현재 적용 가능한 혜택을 실시간 남은 시간과 함께 확인하세요.</p>`;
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

function renderLayout(layout, vars) {
  let html = layout;
  const defaults = {
    HEAD_EXTRA: "",
    SCRIPTS: "",
    YEAR: String(new Date().getFullYear()),
  };
  const merged = { ...defaults, ...vars };
  for (const [k, v] of Object.entries(merged)) {
    html = html.replaceAll(`{{${k}}}`, v ?? "");
  }
  return html;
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

  const sitemapUrls = [`${SITE_URL}/`];

  // 1. Index Page
  const initialCards = coupons
    .map((c) => {
      const g = gameMap.get(c.game_id);
      const catLabel = catMap.get(c.category)?.label || c.category;
      return renderCouponCard(c, g, catLabel);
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
      return `
        <a class="guide-card" href="/guide/${escapeHtml(g.slug)}/">
          <strong>${escapeHtml(g.name)}</strong>
          <p>${escapeHtml(g.summary)}</p>
          <span class="guide-card-meta">진행 중 ${activeCount}건 · 가이드 보기 &rarr;</span>
        </a>
      `;
    })
    .join("\n");

  const indexContent = indexTpl
    .replaceAll("{{INITIAL_COUPON_CARDS}}", initialCards)
    .replaceAll("{{GUIDE_DIRECTORY_CARDS}}", guideCards);

  const indexHtml = renderLayout(layout, {
    TITLE: "CodeDrop (코드드랍) - 실시간 게임 리딤코드·쿠폰 및 무료 배포 허브",
    DESCRIPTION: "원신, 붕괴: 스타레일, 젠레스 존 제로, 명조, 로스트아크 리딤코드와 에픽게임즈 무료 배포 소식을 한눈에 확인하고 바로 입력하세요.",
    CANONICAL: `${SITE_URL}/`,
    CONTENT: indexContent,
    SCRIPTS: `<script src="/assets/js/app.js" defer></script>`,
  });
  writeOut("index.html", indexHtml);

  // 2. Detail Pages (/guide/<slug>/index.html)
  for (const game of games) {
    const catLabel = catMap.get(game.category)?.label || game.category;
    const gameCoupons = coupons.filter((c) => c.game_id === game.id);

    const detailCards =
      gameCoupons.length > 0
        ? gameCoupons.map((c) => renderCouponCard(c, game, catLabel)).join("\n")
        : `<p class="muted">현재 등록된 쿠폰이 없습니다.</p>`;

    const redeemHeaderBtn = game.redeem_url
      ? `<a href="${escapeHtml(game.redeem_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">공식 리딤 페이지 이동</a>`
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
        ? `<script type="application/ld+json">${JSON.stringify({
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
    const expiredArchiveHtml = expiredCoupons.length
      ? `<div class="table-wrap">
          <table class="reward-table">
            <thead>
              <tr>
                <th>코드 / 배포명</th>
                <th>보상 요약</th>
                <th>만료일</th>
                <th>비고</th>
              </tr>
            </thead>
            <tbody>
              ${expiredCoupons.map((c) => {
                const expDate = c.expires_at ? String(c.expires_at).slice(0, 10) : "-";
                const codeOrTitle = c.code ? `${c.code} (${formatDisplayTitle(c)})` : formatDisplayTitle(c);
                return `<tr>
                  <td class="archive-code">${escapeHtml(codeOrTitle)}</td>
                  <td>${escapeHtml(c.reward_summary)}</td>
                  <td>${escapeHtml(expDate)}</td>
                  <td>${escapeHtml(c.note || "-")}</td>
                </tr>`;
              }).join("\n")}
            </tbody>
          </table>
        </div>`
      : `<p class="muted">아직 만료된 코드나 지난 무료 배포 기록이 없습니다.</p>`;

    let detailContent = detailTpl
      .replaceAll("{{GAME_ID}}", escapeHtml(game.id))
      .replaceAll("{{CATEGORY_LABEL}}", escapeHtml(catLabel))
      .replaceAll("{{PLATFORMS}}", escapeHtml((game.platforms || []).join(" · ")))
      .replaceAll("{{SHORT_NAME}}", escapeHtml(game.short_name))
      .replaceAll("{{NAME}}", escapeHtml(game.name))
      .replaceAll("{{SUMMARY}}", escapeHtml(game.summary))
      .replaceAll("{{DESCRIPTION}}", escapeHtml(game.description))
      .replaceAll("{{OFFICIAL_URL}}", escapeHtml(game.official_url))
      .replaceAll("{{REDEEM_HEADER_BTN}}", redeemHeaderBtn)
      .replaceAll("{{UPDATED_AT_LABEL}}", escapeHtml((game.updated_at || "").slice(0, 10)))
      .replaceAll("{{ACTIVE_COUPONS_TITLE}}", escapeHtml(seo.activeCouponsTitle))
      .replaceAll("{{SEO_INTRO_HTML}}", seo.seoIntroHtml)
      .replaceAll("{{REDEEM_SECTION_TITLE}}", escapeHtml(seo.redeemSectionTitle))
      .replaceAll("{{FAQ_SECTION_TITLE}}", escapeHtml(seo.faqSectionTitle))
      .replaceAll("{{DETAIL_COUPON_CARDS}}", detailCards)
      .replaceAll("{{REDEEM_STEPS_HTML}}", stepsHtml)
      .replaceAll("{{REWARD_TABLE_ROWS}}", rewardRows)
      .replaceAll("{{FAQ_ITEMS_HTML}}", faqHtml)
      .replaceAll("{{EXPIRED_ARCHIVE_HTML}}", expiredArchiveHtml);

    const pageUrl = `${SITE_URL}/guide/${game.slug}/`;
    sitemapUrls.push(pageUrl);

    const detailHtml = renderLayout(layout, {
      TITLE: seo.title,
      DESCRIPTION: seo.description,
      CANONICAL: pageUrl,
      HEAD_EXTRA: faqJsonLd,
      CONTENT: detailContent,
      SCRIPTS: `<script src="/assets/js/detail.js" defer></script>`,
    });

    writeOut(`guide/${game.slug}/index.html`, detailHtml);
  }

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
    sitemapUrls.push(pageUrl);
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
${sitemapUrls.map((u) => `  <url><loc>${escapeHtml(u)}</loc></url>`).join("\n")}
</urlset>
`;
  writeOut("sitemap.xml", sitemap);

  console.log(`Built ${games.length} guide pages and ${coupons.length} coupons into dist/`);
}

main();
