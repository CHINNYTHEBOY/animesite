ANIVEXA V8

Changes:
- Catalogue and search metadata now come from AniList GraphQL.
- Home sections: Trending Now, Popular Anime, Top Rated, Fan Favourites.
- Every title is filtered through EmnexAnime's episode-list endpoint before it is displayed.
- Search results also pass the episode availability check.
- Added MAL-style personal statuses: Watching, Plan to Watch, Completed, On Hold, Dropped.
- Subtitle tracks are routed through the EmnexAnime /sub proxy endpoint to help with CORS and SRT-to-WebVTT conversion.
- Leaving the watch view saves progress and stops/destroys the active stream.

Important:
- The personal status lists are MAL-style local lists saved in that browser. They do NOT sync to an actual MyAnimeList account. Official MAL account sync requires a MAL Client ID and OAuth setup.
- Subtitles only appear if the selected stream resolver returns subtitle tracks. Some sources do not supply subtitles; Anivexa cannot create missing subtitle files.
- AniList provides catalogue metadata; EmnexAnime remains responsible for episode lists and streams.
- Search and homepage catalogue can take longer because each title is checked for available episodes. Results are cached by the server.

Deploy:
1. Replace the old repository files with the contents of this project.
2. Keep the Render environment variable EMNEX_API_KEY configured.
3. Do not upload .env or API keys to GitHub.
4. Render will redeploy after the GitHub commit.

Local:
npm install
copy .env.example .env
edit .env and set EMNEX_API_KEY
npm start
Open http://localhost:3000
