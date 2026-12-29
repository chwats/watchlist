# Movie Watchlist

A personal watchlist in the spirit of Letterboxd and JustWatch. Add films, see posters and where they stream (TMDB, with data from JustWatch), mark them watched and rate them. Hosted on GitHub Pages, stored in Firebase Firestore, sign-in with Google.

No build step: `docs/` is plain HTML, CSS and ES modules.

## Set up

### 1. Firebase
1. Create a project at https://console.firebase.google.com.
2. Build > Authentication > Get started > enable the **Google** provider.
3. Build > Firestore Database > Create database (production mode).
4. Firestore > Rules: paste the contents of `firestore.rules` and publish.
5. Project settings > Your apps > Web (`</>`): register an app and copy the config into `docs/config.js`.
6. After the site is live, Authentication > Settings > Authorized domains: add `YOUR-USERNAME.github.io`.

### 2. TMDB (optional but recommended)
Free key at https://www.themoviedb.org/settings/api. Put the v3 API key in `TMDB_API_KEY` in `docs/config.js`. It powers film search, posters, and streaming availability. Without it you can still add films by hand.

### 3. GitHub Pages
1. Push this folder to a GitHub repository.
2. Settings > Pages > Source: **Deploy from a branch**, branch `main`, folder `/docs`.
3. Open `https://YOUR-USERNAME.github.io/REPO-NAME/`.

## Data layout
- `users/{uid}`: `{ region, myServices }`
- `users/{uid}/movies/{id}`: title, year, director, runtime, genres, synopsis, posterPath, tmdbId, services, rentBuy, checked, notes, next, watched (YYYY-MM-DD), rating (0 to 5), added (ms)

Rules limit every user to their own documents. The Firebase config and TMDB key are visible in the browser; that is expected for both.

## Attribution
Film data and posters: TMDB (not endorsed or certified by TMDB). Streaming availability: JustWatch via TMDB. Both credits are shown in the page footer.

## IMDb score filter

The Discover page's "IMDb score" filter reads `docs/imdb-index.json`, a file of every movie with 1,000+ IMDb votes and its score. IMDb publishes these scores as free datasets for personal, non-commercial use. The GitHub Action "Update IMDb ratings file" rebuilds it every Monday and saves it to the repository. It reuses the `TMDB_API_KEY` secret.

Run it once by hand to create the file: **Actions > Update IMDb ratings file > Run workflow**. The first run matches about 40,000 films to TMDB and takes roughly 30 to 60 minutes. Later runs only look up new films. Until the file exists, the filter falls back to slower film-by-film lookups through OMDb.

## New on… page (every movie that just arrived on a service)

The page lists any movie that arrived on a streaming service in the last 14 days, not only the ones on your watchlist.
TMDB can't say when a movie was added to a service, so the list comes from [Watchmode](https://api.watchmode.com/) (free plan, non-commercial use, 2,500 requests a month).
A daily GitHub job (`.github/workflows/new-on.yml`) makes one Watchmode request, adds posters from TMDB and saves `docs/new-on.json`.

1. Create a free account at watchmode.com and copy your API key from the dashboard.
2. In this repository open **Settings > Secrets and variables > Actions > New repository secret**, name it `WATCHMODE_API_KEY` and paste the key. Don't put the key in any file.
3. Open **Actions > Update New on file > Run workflow** once. After that it runs by itself every day.

Until the file exists, the page shows only the movies on your watchlist. The list is for the United States.

## Install on your phone

The site is an installable app (a PWA). Open https://chwats.github.io/watchlist/ on your phone, then:
- **iPhone (Safari):** Share button, then **Add to Home Screen**.
- **Android (Chrome):** menu, then **Install app** (or **Add to Home screen**).

It opens full screen with its own icon. It always loads the newest version when you're online and falls back to the last copy when you're not (your movies still need a connection to load).
