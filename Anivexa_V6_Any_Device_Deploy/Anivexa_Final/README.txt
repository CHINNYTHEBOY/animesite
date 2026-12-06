ANIVEXA — LOCAL RUN + PUBLIC DEPLOYMENT

LOCAL SETUP
1. Install Node.js 20 or newer.
2. Open a terminal in this folder.
3. Run: npm install
4. Copy .env.example to .env.
5. Put your EmnexAnime API key after EMNEX_API_KEY= in .env.
6. Run: npm start
7. Open http://localhost:3000

PUBLISH ANIVEXA SO IT WORKS ON ANY DEVICE
This project includes render.yaml for a Render web service.

1. Create a private GitHub repository named Anivexa.
2. Upload the CONTENTS of this folder to the repository root:
   package.json, server.js, public/, render.yaml, README.txt, etc.
3. Do NOT upload .env, node_modules, or your API key.
4. Create/sign in to a Render account and choose New > Blueprint.
5. Connect the GitHub repository you just created. Render detects render.yaml.
6. When prompted, enter your EmnexAnime key as EMNEX_API_KEY.
7. Deploy. Wait for the service to finish deploying successfully.
8. Open the public https://...onrender.com URL Render gives you on any phone, tablet, or PC.

If Render does not prompt for the key, open the service's Environment page and add:
Key: EMNEX_API_KEY
Value: your private EmnexAnime API key
Then save and redeploy.

IMPORTANT
- Never put the API key in public/index.html, GitHub, screenshots, or a public message.
- The Node server keeps the API key on the server and proxies catalogue/source requests.
- Render's free web services sleep after 15 minutes without traffic; the first visit after sleep can take about a minute to wake up.
- Free service files are temporary. This app currently stores My List and Continue Watching in each browser's localStorage, so they do not sync between devices.
- A public website means anyone with the URL can visit it. Keep your API key private and monitor your provider's usage/limits.
- Poppins is loaded from Google Fonts, so visitors need internet access for that font.

HEALTH CHECK
Render checks /health to confirm the Node server is running.
