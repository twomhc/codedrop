import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

const categories = readJson("data/categories.json");
const games = readJson("data/games.json");
const coupons = readJson("data/coupons.json");

const catIds = new Set(categories.map((c) => c.id));
const gameIds = new Set(games.map((g) => g.id));
const couponIds = new Set();

let errors = 0;
const fail = (msg) => {
  console.error("VALIDATION ERROR:", msg);
  errors += 1;
};

for (const g of games) {
  if (!g.id || !g.slug || !g.name) fail(`Game missing required fields: ${JSON.stringify(g)}`);
  if (g.stove_id !== undefined && g.stove_id !== null && typeof g.stove_id !== "string") {
    fail(`Game ${g.id} invalid stove_id: ${g.stove_id}`);
  }
  if (!catIds.has(g.category)) fail(`Game ${g.id} references unknown category: ${g.category}`);
  if (!Array.isArray(g.seo_keywords) || g.seo_keywords.length === 0) fail(`Game ${g.id} missing seo_keywords`);
  if (!Array.isArray(g.redeem_steps) || g.redeem_steps.length === 0) fail(`Game ${g.id} missing redeem_steps`);
  if (!Array.isArray(g.faqs) || g.faqs.length === 0) fail(`Game ${g.id} missing faqs`);
}

for (const c of coupons) {
  if (!c.id || !c.game_id || !c.title) fail(`Coupon missing required fields: ${JSON.stringify(c)}`);
  if (couponIds.has(c.id)) fail(`Duplicate coupon id: ${c.id}`);
  couponIds.add(c.id);
  if (!gameIds.has(c.game_id)) fail(`Coupon ${c.id} references unknown game_id: ${c.game_id}`);
  if (!catIds.has(c.category)) fail(`Coupon ${c.id} references unknown category: ${c.category}`);
  if (c.offer_type === "redeem_code" && !c.code) fail(`Coupon ${c.id} is redeem_code but missing code`);
  if (c.is_permanent !== undefined && typeof c.is_permanent !== "boolean") {
    fail(`Coupon ${c.id} invalid is_permanent: ${c.is_permanent}`);
  }
  if (c.expires_at && Number.isNaN(Date.parse(c.expires_at))) fail(`Coupon ${c.id} invalid expires_at: ${c.expires_at}`);
}

if (errors > 0) {
  console.error(`Validation failed with ${errors} error(s).`);
  process.exit(1);
}

console.log(`Validation passed: ${categories.length} categories, ${games.length} games, ${coupons.length} coupons.`);
