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
    Number(item.id) > 0 && item.isAdult !== true;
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

async function aniListPage(sort, perPage = 24) {
  const query = `query ($page:Int,$perPage:Int,$sort:[MediaSort]) {
    Page(page:$page,perPage:$perPage) {
      media(type:ANIME,sort:$sort,isAdult:false) {
        id idMal title { romaji english } coverImage { extraLarge large } bannerImage
        description(asHtml:false) seasonYear format episodes averageScore
      }
    }
  }`;
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST", headers: {"content-type":"application/json","accept":"application/json"},
    body: JSON.stringify({query, variables:{page:1,perPage,sort}}),
    signal: AbortSignal.timeout(16000)
  });
  if (!response.ok) throw new Error(`AniList catalogue returned HTTP ${response.status}.`);
  const json = await response.json();
  if (json.errors?.length) throw new Error(json.errors[0].message || "AniList catalogue query failed.");
  return (json.data?.Page?.media || []).map(item => ({
    id:item.id, malId:item.idMal, title:item.title?.english || item.title?.romaji || "Untitled",
    poster:item.coverImage?.extraLarge || item.coverImage?.large || "",
    banner:item.bannerImage || item.coverImage?.extraLarge || "",
    description:(item.description || "").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim(),
    year:item.seasonYear || null, format:item.format || "", episodes:item.episodes || null,
    averageScore:item.averageScore || null
  }));
}

app.get("/api/home", async (_req, res) => {
  try {
    const groups = await Promise.all([
      aniListPage(["TRENDING_DESC"], 30),
      aniListPage(["POPULARITY_DESC"], 30),
      aniListPage(["SCORE_DESC"], 30),
      aniListPage(["FAVOURITES_DESC"], 30)
    ]);
    const labels = ["Trending Now","Popular Anime","Top Rated","Fan Favourites"];
    const verified = await Promise.all(groups.map(group => verifiedCards(group, 16)));
    const spotlight = verified[0].slice(0, 8);
    const sections = verified.map((items,index)=>({key:"anilist-"+index,title:labels[index],items}));
    res.set("Cache-Control","public, max-age=300");
    res.json({spotlight,sections:sections.filter(section=>section.items.length)});
  } catch (error) {
    res.status(502).json({error:error.message || "Could not load the AniList catalogue."});
  }
});

app.get("/api/search/:query", async (req,res) => {
  try {
    const search = String(req.params.query || "").trim().slice(0,100);
    if (search.length < 2) return res.status(400).json({error:"Enter at least two characters to search."});
    const perPage = Math.min(Math.max(Number(req.query.perPage)||12,1),24);
    const query = `query ($search:String,$page:Int,$perPage:Int) {
      Page(page:$page,perPage:$perPage) { media(type:ANIME,search:$search,isAdult:false,sort:SEARCH_MATCH) {
        id idMal title { romaji english } coverImage { extraLarge large } bannerImage description(asHtml:false) seasonYear format episodes
      } }
    }`;
    const response = await fetch("https://graphql.anilist.co",{method:"POST",headers:{"content-type":"application/json","accept":"application/json"},body:JSON.stringify({query,variables:{search,page:1,perPage}}),signal:AbortSignal.timeout(16000)});
    if(!response.ok) throw new Error(`AniList search returned HTTP ${response.status}.`);
    const json=await response.json(); if(json.errors?.length) throw new Error(json.errors[0].message);
    const items=(json.data?.Page?.media||[]).map(item=>({id:item.id,malId:item.idMal,title:item.title?.english||item.title?.romaji||"Untitled",poster:item.coverImage?.extraLarge||item.coverImage?.large||"",banner:item.bannerImage||"",description:(item.description||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim(),year:item.seasonYear||null,format:item.format||"",episodes:item.episodes||null}));
    res.json({items:await verifiedCards(items,perPage)});
  } catch(error){res.status(502).json({error:error.message||"Anime search failed."});}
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


app.get("/api/subtitle", async (req,res) => {
  try {
    const raw = String(req.query.url || "");
    let target;
    try { target = new URL(raw); } catch { return res.status(400).send("Invalid subtitle URL."); }
    if (target.protocol !== "https:") return res.status(400).send("Only HTTPS subtitle URLs are accepted.");
    const proxyUrl = (target.hostname === "api.emnexanime.site" && target.pathname === "/sub") ? target.href : (API_BASE + "/sub?u=" + encodeURIComponent(target.href));
    const upstream = await fetch(proxyUrl,{headers:{accept:"text/vtt,text/plain,*/*"},signal:AbortSignal.timeout(15000)});
    if (!upstream.ok) return res.status(upstream.status).send("Subtitle proxy returned HTTP "+upstream.status);
    const body = await upstream.text();
    res.set("Content-Type", upstream.headers.get("content-type") || "text/vtt; charset=utf-8");
    res.set("Cache-Control","public, max-age=3600");
    res.send(body);
  } catch(error) { res.status(502).send(error.message || "Subtitle proxy failed."); }
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "Anivexa" }));

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Anivexa running at http://localhost:${PORT}`);
  if (!API_KEY) console.warn("API key missing: add EMNEX_API_KEY to .env before using the catalogue.");
});
