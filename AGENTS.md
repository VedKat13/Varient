# AGENTS.md — Varient routing context

## Stack & Commands

- Runtime: Node.js **>=20.19.0** (`package.json`, `client/package.json`, `server/package.json`). JavaScript/ESM/JSX only.
- Package manager: **npm**; npm workspaces `client` and `server`. Use `npm install`, never yarn/pnpm/bun. Lockfile: `package-lock.json`.
- Root scripts (`package.json`):
  - `npm run dev` — concurrently runs client and server.
  - `npm run dev:client` / `npm run dev:server` — one workspace.
  - `npm run build` — generate Prisma, then build Vite into `public/`.
  - `npm start` — run the server workspace.
  - `npm run prisma:validate|generate|migrate|migrate:deploy|migrate:status` — schema operations.
  - `npm run storage:migrate` — migrate document content to Supabase Storage.
- Client (`client/package.json`): `npm run dev --workspace=@varient/client`; `npm run build --workspace=@varient/client`; `npm run preview --workspace=@varient/client`.
- Server (`server/package.json`): `npm run dev --workspace=@varient/server`; `npm start --workspace=@varient/server`; `npm test --workspace=@varient/server` (`node --test`).
- Preferred test command is the server workspace script. Exact test files are under `server/test/`.
- Vite proxy: `/api` -> `http://localhost:4000`; Vite dev port `5173` (`client/vite.config.js`).
- Production/build: Vercel config uses `npm run build`, serves `public/`, and imports `src/server.js` (`vercel.json`).

## Folder & Module Map

```text
/
├── package.json                 npm workspaces/root commands
├── package-lock.json            authoritative dependency lock
├── .env.example                 non-secret env template
├── prisma.config.js             Prisma schema/migration/DIRECT_URL config
├── vercel.json                  Vercel build/function/spa config
├── src/server.js                Vercel Express entry (createApp(...serveClient=true))
├── public/                      generated client/PWA output; deploy artifact
├── client/
│   ├── src/main.jsx             browser entry
│   ├── src/App.jsx              app shell/session state
│   ├── src/routes/              route table and protected-route routing
│   ├── src/features/            feature screens (auth, dashboard, documents, branches, versions, profile)
│   ├── src/components/          shared/layout/editor/UI components
│   ├── src/services/api.js      bearer API calls/cache/deduplication
│   ├── src/lib/                 Supabase/auth/editor/diff/zip/storage helpers
│   ├── src/hooks/               Supabase session hook
│   ├── vite.config.js           dev proxy/PWA/build output
│   └── test/                    client helper tests
├── server/
│   ├── src/app.js               Express middleware/router composition
│   ├── src/server.js            standalone process entry/listener
│   ├── src/routes/              HTTP route definitions
│   ├── src/controllers/         request/response adapters
│   ├── src/services/            ownership, transactions, merge/commit/storage logic
│   ├── src/middleware/          auth/error handling
│   ├── src/config/              env/Prisma/Supabase setup
│   ├── src/lib/                 HTTP validation/errors/timing/Redis
│   ├── src/vcs/                 pure diff/merge/commit graph helpers
│   ├── prisma/schema.prisma     implemented Prisma data model
│   ├── prisma/migrations/       ordered schema/storage/auth migrations
│   ├── scripts/                 operational migration scripts
│   └── test/                   Node test suites
└── docs/                        human architecture/database/setup notes (not all authoritative)
```

## Task-to-File Routing Table

| Task | Inspect first (1–3 files) |
|---|---|
| App startup/dev or production SPA | `package.json`, `client/vite.config.js`, `src/server.js` |
| Route/URL or protected page | `client/src/routes/router.jsx`, `client/src/components/layout/ProtectedRoute.jsx` |
| Sign-in/session/auth callback | `client/src/lib/supabase.js`, `client/src/hooks/useSupabaseSession.js`, `client/src/features/auth/AuthForm.jsx` |
| Server auth/session identity | `server/src/middleware/requireAuth.js`, `server/src/config/supabase.js`, `server/src/config/env.js` |
| API request behavior/client cache | `client/src/services/api.js`, `client/src/lib/supabase.js` |
| Express endpoints/middleware | `server/src/app.js`, `server/src/routes/*.js`, `server/src/middleware/errorHandler.js` |
| Projects/trash | `server/src/routes/projects.js`, `server/src/services/projects.js`, `server/src/controllers/projects.js` |
| Documents/editor/drafts | `server/src/routes/documents.js`, `server/src/services/documents.js`, `client/src/features/documents/DocumentPage.jsx` |
| Branches | `server/src/services/branches.js`, `server/src/routes/documents.js`, `client/src/features/branches/BranchesPage.jsx` |
| Commits/history/restore | `server/src/services/commits.js`, `client/src/features/versions/HistoryPage.jsx`, `client/src/features/versions/ComparePage.jsx` |
| Merge/compare/conflicts | `server/src/services/merges.js`, `server/src/vcs/mergeText.js`, `client/src/features/branches/MergePage.jsx` |
| Diff/merge pure logic | `server/src/vcs/mergeBase.js`, `server/src/vcs/mergeText.js`, `server/test/merge.test.js` |
| Catch | `server/src/routes/catch.js`, `server/src/services/catch.js`, `client/src/features/dashboard/CatchPanel.jsx` |
| DB/Prisma model | `server/prisma/schema.prisma`, `server/src/config/database.js`, `server/prisma/migrations/` |
| Private document content storage | `server/src/services/contentStore.js`, `server/scripts/migrate-content-to-storage.js`, `server/prisma/migrations/20261231120000_move_document_content_to_storage/migration.sql` |
| Deployment/PWA | `vercel.json`, `client/vite.config.js`, `public/manifest.webmanifest` |
| Tests | `server/test/api.test.js`, `server/test/commit-engine.test.js`, `server/test/merge.test.js`, `server/test/db.integration.test.js` |
| Setup/deploy documentation | `README.md`, `docs/VERCEL_SETUP.md` (verify existence before relying on it) |

## Key Contracts & Invariants

- API auth: bearer Supabase access token required by protected routes. `requireAuth` validates it, requires confirmed email, maps verified legacy email identities or upserts a Supabase user, and sets `request.user` (`server/src/middleware/requireAuth.js`). `/api/v1/me` and project/document/catch routers use auth middleware.
- Ownership: mutations and reads must remain scoped to `request.user.id` and project/document relations. `server/src/services/projects.js` is the ownership boundary entry point.
- API JSON: standard body limit `1mb`; merge submission `8mb` (`server/src/app.js`). Route errors use `{ error: { code, message } }` (`server/src/middleware/errorHandler.js`).
- Data model: implemented Prisma entities are `User`, `Project`, `Document`, `Branch`, `Commit`, and `CatchItem` (`server/prisma/schema.prisma`). Projects belong to a user; documents belong to projects; branches and commits belong to documents/branches.
- Document storage: branch/document/commit content is content-addressed in private Supabase Storage; hashes are SHA-256 strings. `contentStore` verifies downloaded bytes against the hash and requires server-only `SUPABASE_SERVICE_ROLE_KEY` (`server/src/services/contentStore.js`).
- Draft/commit behavior: branch drafts and immutable commit snapshots are enforced in services/migrations; inspect `server/src/services/branches.js`, `server/src/services/commits.js`, and `server/prisma/migrations/20261231120000_move_document_content_to_storage/migration.sql`.
- Shared env names (names only):
  - DB: `DATABASE_URL`, `DIRECT_URL`, `TEST_DATABASE_URL` (optional integration test).
  - Server: `PORT`, `NODE_ENV`, `LOG_LEVEL`.
  - Supabase: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`.
  - Browser: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`, `VITE_APP_NAME`.
  - Optional Redis: `VARIENT_REDIS_URL` (`server/src/lib/redis.js`).
- Env loading: server loads `.env.local` then `.env`; `prisma.config.js` loads `.env.local` then `.env` (`server/src/config/env.js`, `prisma.config.js`).
- Browser API origin: relative `/api` fetches; Vite proxy handles local development (`client/src/services/api.js`, `client/vite.config.js`).

## Boundaries & Gotchas

- Ignore generated/vendored: `node_modules/`, `public/`, `client/dist/`, `.vercel/`. `public/` is generated and overwritten by `npm run build` (`client/vite.config.js`).
- Ignore dependency/lock churn: do not edit `package-lock.json` manually; use npm.
- Generated Prisma client and migration lock are operational artifacts; source truth is `server/prisma/schema.prisma` and `server/prisma/migrations/`.
- Never commit `.env`, `.env.local`, or `.env.development.local`; never expose `SUPABASE_SERVICE_ROLE_KEY` via a `VITE_` variable (`README.md`).
- Destructive commands: back up before `prisma migrate deploy`, `prisma migrate dev`, `storage:migrate`, permanent project deletion, or purge operations. `README.md` explicitly says stop the app/backup before storage migration.
- Migration order for storage: migrate existing content first, verify it, deploy the storage migration/schema second (`README.md`, `server/scripts/migrate-content-to-storage.js`).
- Standalone server may serve the client in production; Vercel entry uses `src/server.js` and `public/index.html` (`server/src/app.js`, `vercel.json`).
- PWA service worker navigates fallback to `/index.html` but excludes `/api` routes (`client/vite.config.js`).
- Browser API cache: `client/src/services/api.js` stores successful GET data in memory/localStorage, deduplicates pending requests, and clears on writes/sign-out. Account for cache invalidation when changing API data shapes.
- DB integration test is skipped unless `TEST_DATABASE_URL` is set (`server/test/db.integration.test.js`).
- Design docs vs. implementation: `docs/ARCHITECTURE.md` and `docs/DATABASE.md` are explicitly marked drafts/design proposals. Prefer `server/prisma/schema.prisma` and source code for current behavior.
- `docs/VERCEL_SETUP.md` is referenced by `README.md` but was not verified in the repository scan. `TODO: verify docs/VERCEL_SETUP.md exists before citing setup details.`

## Progressive Disclosure

No subsystem currently has a scoped context note. For this repository, start with the routing table above; add `docs/context/<area>.md` only if a future subsystem becomes too large to represent here.
