# Vercel and PWA setup

Varient builds from the repository root. Vercel serves the Vite build in `public/` and runs the Express app from `src/server.js`, so the client and `/api/v1/*` endpoints share one origin. Refreshing a client route returns the app shell.

## Vercel project settings

1. Push the repository to GitHub and import it in Vercel.
2. Set **Root Directory** to the repository root (`./`).
3. Set **Framework Preset** to **Other**.
4. Use **Install Command** `npm install`, **Build Command** `npm run build`, and **Output Directory** `public`.
5. Use Node.js 20.19 or newer. The build generates Prisma Client before Vite creates the static app and service worker.
6. Add the environment variables below for Production, Preview, and Development as appropriate. Redeploy after changing environment variables.

The repository's `vercel.json` already sets the build command, output directory, and the HTML file needed by the Express SPA fallback.

## Environment variables

Set these in Vercel Project Settings → Environment Variables:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Supabase **transaction pooler** connection string, port `6543`, with `?pgbouncer=true`; used by the API at runtime. |
| `DIRECT_URL` | Supabase direct or **session pooler** connection string suitable for Prisma migrations. Keep this out of the browser. |
| `SUPABASE_URL` | Supabase project URL, such as `https://<project-ref>.supabase.co`. |
| `SUPABASE_ANON_KEY` | Supabase publishable/anon key used by the API to validate sessions. Do not use the service-role key. |
| `VITE_SUPABASE_URL` | The same Supabase project URL; embedded in the browser app. |
| `VITE_SUPABASE_ANON_KEY` | The same publishable/anon key; embedded in the browser app. |

The client calls relative `/api/v1/...` paths, so no production `VITE_API_URL` is needed. Keep `.env` and `.env.local` local; `.env.example` is the safe template.

## Supabase Auth redirect URLs

In Supabase Dashboard → Authentication → URL Configuration:

1. Set **Site URL** to the canonical production origin, for example `https://your-project.vercel.app` (or your custom domain once configured).
2. Add these exact production paths to **Redirect URLs**:
   - `https://your-project.vercel.app/auth/callback`
   - `https://your-project.vercel.app/reset-password`
3. Add `http://localhost:5173/auth/callback` and `http://localhost:5173/reset-password` for local development.
4. If you use Vercel preview deployments, add a redirect pattern matching your account/team's preview host, such as `https://*-<team-slug>.vercel.app/**`. Keep the production URLs exact.

## Apply the database migrations

Do this only after checking that `DIRECT_URL` points at the intended Supabase project. From the repository root, set `DIRECT_URL` to the migration connection and run:

```sh
npm run prisma:migrate:deploy
```

This applies the new Catch table/RLS migration and the following `pg_cron` cleanup migration. The cleanup job is scheduled in Postgres for every minute and deletes rows whose `expires_at` has passed. The Vercel build does **not** apply database migrations.

For local use, the repository's Prisma config reads `DIRECT_URL` from `.env.local` or `.env`. Never point this command at a database you do not intend to change.

## Install and share checks

After a successful HTTPS deployment:

### Android

1. Open the site in Chrome and sign in.
2. Tap **Install app** in the top bar, or use Chrome's menu → **Install app** / **Add to Home screen**.
3. Open the installed app and check that it launches in standalone mode.
4. From another app, share a link or text to Varient. Review the content in Catch and tap **Confirm and save**; sharing never saves automatically.

### iPhone

1. Open the site in Safari and sign in.
2. Tap **Install app** in the top bar for the short instruction, then tap Safari's **Share** button → **Add to Home Screen**.
3. Open Varient from the Home Screen and check that it launches without browser chrome.

On desktop, open DevTools → Application → Manifest/Service Workers. Confirm the Varient manifest and icons load and that the service worker caches only the static app shell and assets. API responses are not cached; the app displays an offline banner when disconnected.
