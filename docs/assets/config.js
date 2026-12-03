/**
 * Where the atlas reads its data from.
 *
 * Point it at the Cloudflare Worker that serves the private fha-loan-data repo
 * behind a Microsoft Entra sign-in. No trailing slash.
 *
 * For local testing against files on disk, set it to "data" and put the built
 * files in docs/data/ (never commit them: .gitignore keeps them out).
 */
window.ATLAS_DATA_BASE = "https://fha-loan-data.clederberg.workers.dev";
