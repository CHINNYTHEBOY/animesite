require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_BASE = "https://api.emnexanime.site";
const API_KEY = (process.env.EMNEX_API_KEY || "").trim();
const cache = new Map();

app.disable("x-powered-by");
app.use(express.static(path.join(__dirname, "public")));

function getCache(key) {
  const entry = cache.get(key);
  if (!entry || entry.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}
function putCache(key, value, ms) {
  cache.set(key, { value, expires: Date.now() + ms });
  return value;
}

async function emnex(pathname, cacheMs = 0) {
  const key = "emnex:" + pathname;
  if (cacheMs) {
    const hit = getCache(key);
    if (hit !== null) return hit;
  }
  if (!API_KEY || API_KEY === "your_emnex_api_key_here") {
    const err = new Error("Anivexa is missing its EmnexAnime API key. Add EMNEX_API_KEY to your .env file, save it, then restart the server.");
    err.status = 503;
    throw err;
  }
  const response = await fetch(API_BASE + pathname, {
    method: "GET",
    headers: { "x-api-key": API_KEY, "accept": "application/json" },
    signal: AbortSignal.timeout(18000)
  });
  const bodyText = await response.text();
  let body;
  try { body = JSON.parse(bodyText); }
  catch { body = { error: "EmnexAnime returned an unexpected non-JSON response." }; }
  if (!response.ok) {
    const err = new Error(body.error || body.message || `EmnexAnime returned HTTP ${response.status}.`);
    err.status = response.status;
    throw err;
  }
  return cacheMs ? putCache(key, body, cacheMs) : body;
}

function validCard(item) {
  return item && Number.isSafeInteger(Number(item.id)) &&
    Number(item.id) > 0 && item.isAdult !== true &&
    Number(item.episodes || 0) > 0;
}

function normalizeEpisodes(payload) {
  const raw = Array.isArray(payload?.episodes) ? payload.episodes :
    Array.isArray(payload?.items) ? payload.items :
    Array.isArray(payload) ? payload : [];
  return raw.map((item, index) => {
    if (typeof item === "number") return { number: item, title: `Episode ${item}`, thumbnail: null };
    const number = Number(item.number ?? item.episode ?? item.ep ?? index + 1);
    return {
      number,
      title: item.title || item.name || `Episode ${number}`,
      thumbnail: item.thumbnail || null
    };
  }).filter(ep => Number.isSafeInteger(ep.number) && ep.number > 0)
    .sort((a, b) => a.number - b.number);
}

async function getVerifiedEpisodes(id) {
  const key = `verified-episodes:${id}`;
  const cached = getCache(key);
  if (cached !== null) return cached;
  const data = await emnex(`/api/anime/${id}/episodes`, 30 * 60 * 1000);
  const episodes = normalizeEpisodes(data);
  return putCache(key, episodes, 30 * 60 * 1000);
}

async function limitedMap(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      try { results[index] = await fn(items[index]); }
      catch (error) { results[index] = null; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function verifiedCards(items, maxItems) {
  const candidates = (items || []).filter(validCard).slice(0, maxItems);
  const checked = await limitedMap(candidates, 2, async item => {
    const episodes = await getVerifiedEpisodes(Number(item.id));
    if (!episodes.length) return null;
    return { ...item, availableEpisodes: episodes.length };
  });
  return checked.filter(Boolean);
}

app.get("/api/home", async (_req, res) => {
  try {
    const payload = await emnex("/api/home", 10 * 60 * 1000);
    const spotlight = await verifiedCards(payload.spotlight || [], 8);
    const sections = await limitedMap((payload.sections || []).slice(0, 5), 1, async section => ({
      key: section.key,
      title: section.title,
      items: await verifiedCards(section.items || [], 8)
    }));
    res.json({
      spotlight,
      sections: sections.filter(section => section && section.items.length)
    });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

app.get("/api/search/:query", async (req, res) => {
  try {
    const query = String(req.params.query || "").trim().slice(0, 100);
    if (query.length < 2) return res.status(400).json({ error: "Enter at least two characters to search." });
    const perPage = Math.min(Math.max(Number(req.query.perPage) || 8, 1), 12);
    const payload = await emnex(`/api/search/${encodeURIComponent(query)}?perPage=${perPage}`, 3 * 60 * 1000);
    const items = await verifiedCards(payload.items || [], perPage);
    res.json({ items, pageInfo: payload.pageInfo || null });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

app.get("/api/anime/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid AniList ID." });
    // Episode availability is the essential part of the watch page. Some upstream
    // detail lookups can fail independently, so don't block playable episode lists.
    const episodes = await getVerifiedEpisodes(id);
    if (!episodes.length) return res.status(404).json({ error: "EmnexAnime returned no available episodes for this title." });
    let detail = null;
    try { detail = await emnex(`/api/anime/${id}`, 30 * 60 * 1000); }
    catch (detailError) { console.warn(`Detail lookup failed for ${id}; continuing with episode list: ${detailError.message}`); }
    res.json({ detail, episodes });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

app.get("/api/sources/:id/:episode", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const episode = Number(req.params.episode);
    const type = String(req.query.type || "sub").toLowerCase();
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(episode) || episode < 1)
      return res.status(400).json({ error: "Invalid AniList ID or episode number." });
    if (!["sub", "dub"].includes(type)) return res.status(400).json({ error: "Audio type must be sub or dub." });
    const episodes = await getVerifiedEpisodes(id);
    if (!episodes.some(item => item.number === episode))
      return res.status(404).json({ error: "That episode is not in EmnexAnime's available episode list." });
    let result;
    try {
      result = await emnex(`/api/sources/${id}/${episode}?type=${type}`);
    } catch (firstError) {
      // A single retry can recover from transient upstream gateway failures.
      if (![502, 503, 504].includes(firstError.status)) throw firstError;
      await new Promise(resolve => setTimeout(resolve, 650));
      result = await emnex(`/api/sources/${id}/${episode}?type=${type}`);
    }
    if (!result.hls) return res.status(502).json({ error: "The source resolver did not return an HLS stream." });
    res.set("Cache-Control", "no-store");
    res.json(result);
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "Anivexa" }));

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Anivexa running at http://localhost:${PORT}`);
  if (!API_KEY) console.warn("API key missing: add EMNEX_API_KEY to .env before using the catalogue.");
});
