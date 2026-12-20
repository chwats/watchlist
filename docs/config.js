// Fill these in. Both are safe to publish in a browser app:
// - Firebase web config identifies your project; access is controlled by firestore.rules.
// - A TMDB v3 API key is read-only. Leave it empty to add films by hand without search.

export const firebaseConfig = {
  apiKey: "AIzaSyAVjTn1Fy_sNL-M3N4EkWuA9PACTaRNjeA",
  authDomain: "watchlist-hub.firebaseapp.com",
  projectId: "watchlist-hub",
  appId: "1:853366900722:web:a05f93b17559033ed38d6b"
};

export const TMDB_API_KEY = "2a265f3c6615b15d3a4fa487d4112f71";

// Free key from https://www.omdbapi.com/apikey.aspx. Adds IMDb, Rotten Tomatoes and Metacritic scores to film pages.
export const OMDB_API_KEY = "b208f2b8";
