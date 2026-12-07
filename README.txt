ANIVEXA V7 — RESPONSIVE THEMES + SEARCH + SUBTITLES

This is the Node.js/Express Anivexa site.

LOCAL RUN
1. Install Node.js 20 or newer.
2. Copy .env.example to .env.
3. Put your EmnexAnime key in EMNEX_API_KEY inside .env.
4. Run: npm install
5. Run: npm start
6. Open http://localhost:3000

RENDER DEPLOY
- Push the contents of this folder to your GitHub repository.
- In Render, sync/deploy the Blueprint from render.yaml.
- Set EMNEX_API_KEY in the Render service Environment settings.
- Never commit .env or expose the API key in frontend files.

V7 CHANGES
- Search moved into the header and results have their own results page.
- Featured hero can be changed with arrows or by swiping left/right on touch screens.
- Long featured titles/descriptions are clamped to prevent text overflow.
- Added Appearance settings with Rose, Emerald, Ocean, Solar, Violet and Neon themes.
- Theme choice is saved in the current browser.
- Added the captions control to Plyr and activates a default subtitle track when the source supplies one.
- Anime detail lookup is now optional if the episode-list endpoint succeeds, so a detail endpoint failure won't block the watch page.
- Source resolution retries once for transient upstream 502/503/504 errors.
- Existing My List, Continue Watching, Poppins, HLS.js and Plyr functionality retained.

IMPORTANT
- Subtitle tracks can only appear when the EmnexAnime source response actually includes subtitle URLs. A source that supplies no subtitles cannot be given subtitles by the player.
- A persistent upstream 502 means the provider could not resolve that title/episode; a retry cannot guarantee availability.
- My List, Continue Watching and the selected theme are browser-local. They are not synced between different devices or users.
- Poppins and the player libraries load from CDNs, so users need internet access.
