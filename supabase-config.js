// Legend of Manda: online leaderboard settings for the GitHub Pages site.
//
// 1. Make a copy of this file named  supabase-config.js  (same folder as index.html).
// 2. Paste your Supabase Project URL and anon public key below
//    (Supabase -> Project Settings -> API Keys: the Publishable key, or the older anon public key; the URL is on
//    Project Settings -> Data API or on the project's home page). Both keys are meant to be public: every player's browser uses one.
//    Never put the database password, a secret key (sb_secret_...) or the service_role key here.
// 3. Commit and push. The game finds this file on its own; without it, scores stay on each device.
//
// The zip from Claude never includes supabase-config.js, so updating the game won't overwrite yours.

window.MANDA_SUPABASE = {
  url: 'https://dnobgshlmvzqmsneable.supabase.co',
  key: 'sb_publishable_5K3XlUzsHB4n-qivtZFdJA_yH4DjdII'
};
