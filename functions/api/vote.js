const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function getClientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const rawIds = (url.searchParams.get("ids") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 120);

  const kv = env?.CODEDROP_VOTES;
  if (!kv) {
    return json({ ok: true, persistent: false, counts: {} });
  }

  const counts = {};
  await Promise.all(
    rawIds.map(async (id) => {
      try {
        const val = await kv.get(`vote:${id}`, "json");
        if (val && (val.up || val.down)) {
          counts[id] = { up: Number(val.up || 0), down: Number(val.down || 0) };
        }
      } catch {
        // ignore per-key read error
      }
    })
  );

  return json({ ok: true, persistent: true, counts });
}

export async function onRequestPost({ request, env }) {
  let body = null;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const id = String(body?.id || "").trim();
  const vote = body?.vote === "up" || body?.vote === "down" ? body.vote : null;
  if (!id || id.length > 120 || !vote) {
    return json({ ok: false, error: "invalid_params" }, 400);
  }

  const kv = env?.CODEDROP_VOTES;
  if (!kv) {
    return json({ ok: true, persistent: false, id, vote });
  }

  // IP-based basic rate limit: max 25 votes per 60s
  const ip = getClientIp(request);
  const rlKey = `rl:${ip}`;
  try {
    const curRl = Number((await kv.get(rlKey)) || "0");
    if (curRl >= 25) {
      return json({ ok: false, error: "rate_limited" }, 429);
    }
    await kv.put(rlKey, String(curRl + 1), { expirationTtl: 60 });
  } catch {
    // allow vote if rate limit check fails
  }

  const key = `vote:${id}`;
  let current = { up: 0, down: 0 };
  try {
    const existing = await kv.get(key, "json");
    if (existing) {
      current = { up: Number(existing.up || 0), down: Number(existing.down || 0) };
    }
  } catch {
    // start fresh
  }

  current[vote] += 1;
  await kv.put(key, JSON.stringify(current));

  return json({ ok: true, persistent: true, id, counts: current });
}
