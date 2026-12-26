# Varient

Varient is a full-stack web application for organizing projects and writing Markdown documents with Git-inspired version history. Create and edit documents, save drafts, commit snapshots, branch from earlier commits, compare versions, restore snapshots, and preview or merge branch changes.

The application is written in JavaScript and JSX. The browser client is React with Vite; the API is Express; PostgreSQL is accessed through Prisma; Supabase provides authentication and the hosted database.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Installation and local setup](#installation-and-local-setup)
- [Supabase configuration](#supabase-configuration)
- [Email delivery](#email-delivery)
- [Using Varient](#using-varient)
- [REST API overview](#rest-api-overview)
- [Development commands](#development-commands)
- [Database and migrations](#database-and-migrations)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)

## Features

- **Authentication:** email/password signup, email confirmation, sign-in/sign-out, resend confirmation, and password recovery through Supabase Auth.
- **Projects:** create, list, rename, describe, and move projects to Trash. Restore them within 30 days or delete them permanently at any time; expired projects are purged automatically.
- **Documents:** create, list, view, rename, duplicate, download as Markdown, search, sort, and delete documents.
- **Draft editing:** edit Markdown with CodeMirror, save drafts manually or enable autosave in editor settings, recover local drafts, and detect conflicting edits.
- **Version history:** create immutable commits, inspect snapshots, compare commits, and restore an earlier snapshot by creating a new commit.
- **Branches:** create a branch from a reachable commit, switch branches, rename or delete eligible branches, and inspect branch history.
- **Merges:** preview branch changes, resolve conflicting edits, review the exact proposed result, and create a merge commit.
- **Convenience controls:** editor keyboard shortcuts and copy-to-clipboard controls for commit hashes.
- **Ownership protection:** API requests are scoped to the authenticated user. Users cannot view or modify another user’s projects or their child records.

## How it works

1. Supabase Auth manages account credentials and browser sessions.
2. The React client sends the Supabase access token as a bearer token when calling protected API routes.
3. Express validates the token with Supabase, requires a verified email, and resolves a Varient application identity.
4. Prisma reads and writes projects, documents, branches, and commits in PostgreSQL.
5. A document has a `main` branch by default. Each branch has a working draft and a pointer to its latest commit. Commits are immutable snapshots; restore and merge create new commits instead of rewriting history.

When a verified Supabase email matches a previous Varient account, Varient reuses that application identity so its existing projects and history stay owned by the same user. The email comparison is case-insensitive. If an email matches more than one legacy user record, access is blocked rather than choosing an identity ambiguously.

## Requirements

- Node.js 20.19 or newer
- npm 10 or newer
- A Supabase project with PostgreSQL and Supabase Auth enabled
- A working email sender for signup confirmation and password recovery (see [Email delivery](#email-delivery))

## Installation and local setup

Run commands from the repository root.

### 1. Install packages

```sh
npm install
```

### 2. Create the local environment file

```sh
cp -n .env.example .env.local
```

Edit `.env.local` and fill in the required values:

```dotenv
# Supabase PostgreSQL connection strings
DATABASE_URL=postgresql://...
DIRECT_URL=postgresql://...

# Supabase project URL and public anon/publishable key
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<public-anon-or-publishable-key>
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<same-public-anon-or-publishable-key>
```

- Get the database connection strings from your Supabase project. `DATABASE_URL` is used by the running API; `DIRECT_URL` is used by Prisma commands when available.
- Get the project URL and public anon/publishable key from Supabase project settings. `SUPABASE_URL` must be the base project URL only—do not append `/auth/v1`, `/rest/v1`, a query string, or another path.
- Use the same project URL and public key for the server and browser variables.
- `PORT`, `NODE_ENV`, and `LOG_LEVEL` are optional; defaults are `4000`, `development`, and `debug`.
- Never put a Supabase `service_role` or secret key in a `VITE_` variable. Never commit `.env.local` or paste credentials into issues or chat.

The server loads `.env.local` before `.env`. Vite is configured to read root-level environment files as well.

### 3. Configure Supabase Auth

In the Supabase dashboard:

1. Enable the Email provider and require email confirmation.
2. Under **Authentication → URL Configuration**, set the local Site URL to `http://localhost:5173`.
3. Add these local redirect URLs:
   - `http://localhost:5173/auth/callback`
   - `http://localhost:5173/reset-password`
4. Check **Authentication → Emails → Confirm signup** and **Reset password**. The links should use Supabase’s `{{ .ConfirmationURL }}` variable.
5. Configure a custom SMTP sender if you need to deliver to recipients outside the Supabase project team. See [Email delivery](#email-delivery).

For a deployed client, update the Site URL and allowlist the deployed `/auth/callback` and `/reset-password` URLs too.

### 4. Back up, then apply database migrations

Back up the database before applying migrations. Then run:

```sh
npx prisma migrate deploy --schema server/prisma/schema.prisma
```

The Supabase Auth migration drops the former Better Auth `sessions`, `accounts`, and `verifications` tables. It retains Varient’s `users` application records and project ownership. Old Better Auth passwords and sessions do not transfer. Do not remove the `users` records if you want to preserve ownership.

Check migration state with:

```sh
npm run prisma:migrate:status
```

### 5. Start the app

```sh
npm run dev
```

Open <http://localhost:5173>. Vite proxies `/api` requests to Express at <http://localhost:4000>.

Health checks:

- <http://localhost:4000/api/health> — API process status
- <http://localhost:4000/api/health/database> — API-to-database connectivity

## Supabase configuration

The browser Supabase client is used for authentication. Project/document data is accessed through Varient’s Express API and Prisma.

### Email delivery

Supabase’s built-in email sender is rate-limited and, by default, can only send to members of the Supabase project team. For signup confirmation and password recovery to other addresses, configure **Authentication → SMTP Settings** with a provider that accepts your sender address.

#### Resend

For Resend Custom SMTP, use:

| Supabase SMTP setting | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | Your Resend API key |
| Sender name | `Varient` |
| Sender email | An address permitted by Resend |

Keep the Resend API key in Supabase’s SMTP password field, never in this repository. For general delivery, Resend requires a domain you control and have verified; use a sender address on that domain.

**Testing without a domain:** Resend’s `onboarding@resend.dev` sender is restricted to the email address associated with your Resend account. Set it as the Supabase sender and use that same address as the signup recipient when testing. This account will only inherit old Varient projects if its verified email matches the old account email.

If you cannot use Resend for your desired recipient, use another SMTP provider that authorizes a sender address you control. Do not use a mailbox’s normal login password as SMTP credentials; use a provider-specific app password or SMTP credential.

References: [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Resend SMTP](https://resend.com/docs/send-with-smtp) · [Resend domain verification](https://resend.com/docs/add-a-domain).

## Using Varient

### Create an account and sign in

1. Open `/signup`, enter your name, email, and password, then submit.
2. Open the confirmation email and follow its link back to Varient.
3. Sign in with the confirmed email and password.
4. If you already had a Varient account, use the same email address as before to retain access to its projects. A different email creates a separate Varient identity.
5. Use **Forgot password?** on the sign-in page to request a reset email if needed.

Unverified accounts cannot use protected pages or API routes.

### Projects and documents

- Create a project from the Projects page. Open a project to manage its documents.
- Create a document with a name and Markdown content. Project and document names are limited to 100 characters.
- Use the document list’s search, sort, and Actions menu to find, rename, duplicate, download, or delete documents.
- Moving a project to Trash preserves it for 30 days; restore it during that period or delete it forever from Trash. Deleting a document removes its associated child data immediately.

### Edit, save, and commit

- Drafts do not save to the server automatically by default. Use **Save now** or enable autosave with the editor’s gear button; the local recovery copy helps restore edits after a refresh if a server save has not completed.
- Resolve any version conflict by choosing whether to keep the latest server version or overwrite it with your preserved local draft.
- Enter a commit message and create a commit when you want a durable history snapshot.
- Restore is non-destructive: it previews the selected snapshot and creates a new commit with that content.
- Download Markdown from either a document’s Actions menu or the editor.

Keyboard shortcuts in the editor:

| Shortcut | Action |
|---|---|
| `Ctrl+S` / `⌘+S` | Save the current draft |
| `Ctrl+Enter` / `⌘+Enter` | Submit a commit when a commit message is present |
| `Alt+Shift+H` | Jump to commit history |

### Branches and merges

- Create a branch from a commit reachable from the selected source branch.
- Drafts and commit history are branch-specific. Switching branches is disabled while edits are saving or unresolved.
- `main` cannot be renamed or deleted. Branch deletion is also rejected when another branch depends on that branch’s history.
- Preview a merge before applying it. Resolve each conflict, review the proposed merged content, then create the merge commit.

## REST API overview

All API routes are served by Express. Protected `/api/v1` routes require:

```http
Authorization: Bearer <supabase-access-token>
```

The API validates tokens with Supabase and enforces ownership on the server. The following table summarizes the implemented routes; request bodies are JSON unless noted.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | API health |
| `GET` | `/api/health/database` | Database connectivity |
| `GET` | `/api/v1/me` | Resolve the authenticated Varient identity |
| `GET`, `POST` | `/api/v1/projects` | List or create owned projects |
| `GET`, `PATCH`, `DELETE` | `/api/v1/projects/:projectId` | View, update, or move an owned project to Trash |
| `GET` | `/api/v1/projects/trash` | List trashed projects with their permanent-deletion dates |
| `POST` | `/api/v1/projects/:projectId/restore` | Restore a trashed project within its 30-day retention period |
| `DELETE` | `/api/v1/projects/:projectId/permanent` | Permanently delete a trashed project and all its data |
| `GET`, `POST` | `/api/v1/projects/:projectId/documents` | List or create project documents |
| `GET`, `PATCH`, `DELETE` | `/api/v1/documents/:documentId` | View, rename, or delete an owned document |
| `GET`, `POST` | `/api/v1/documents/:documentId/branches` | List or create branches |
| `GET`, `PATCH` | `/api/v1/documents/:documentId/branches/:branchName` | Read or save a branch draft |
| `PATCH`, `DELETE` | `/api/v1/documents/:documentId/branches/:branchName/name` or `.../:branchName` | Rename or delete a branch |
| `POST` | `/api/v1/documents/:documentId/commits` | Commit the selected branch draft |
| `GET` | `/api/v1/documents/:documentId/commits` | List document commits |
| `GET` | `/api/v1/documents/:documentId/commits/:commitId` | Read a commit snapshot |
| `GET` | `/api/v1/documents/:documentId/compare?fromCommitId=…&toCommitId=…` | Compare two commits |
| `POST` | `/api/v1/documents/:documentId/commits/:commitId/restore` | Restore a snapshot as a new commit |
| `POST` | `/api/v1/documents/:documentId/merge-preview` | Preview a branch merge |
| `POST` | `/api/v1/documents/:documentId/merges` | Complete a validated merge |

IDs in path parameters are UUIDs. Draft saves and commit/merge operations use expected-version/head fields to detect stale edits and concurrent changes. The API returns structured JSON errors; a `409` commonly indicates a version conflict or a name already in use.

## Development commands

| Command | Description |
|---|---|
| `npm run dev` | Start Vite and Express together |
| `npm run dev:client` | Start only Vite |
| `npm run dev:server` | Start only Express |
| `npm run build` | Create the client production build |
| `npm start` | Start the API |
| `npm test --workspace=@varient/server` | Run server and API tests |
| `npm run prisma:validate` | Validate the Prisma schema |
| `npm run prisma:migrate:status` | Check migration state |
| `npx prisma migrate deploy --schema server/prisma/schema.prisma` | Apply committed migrations |

## Database and migrations

The Prisma schema is in `server/prisma/schema.prisma`; migrations are under `server/prisma/migrations/`. The primary application records are:

- `users`: stable Varient identities, linked to projects.
- `projects`: user-owned projects.
- `documents`: named documents in projects, with a saved main-branch draft.
- `branches`: per-document branch drafts, heads, and fork origin.
- `commits`: immutable content snapshots, authors, hashes, and parent links.

Use the Supabase pooled connection (`DATABASE_URL`) for normal application traffic. Prisma migration commands use `DIRECT_URL` when present, otherwise `DATABASE_URL`. Keep both URLs private.

Before any production migration:

1. Make and verify a restorable database backup.
2. Review the migration SQL, especially migrations that drop or transform tables.
3. Apply with `prisma migrate deploy`.
4. Check status and the app’s database health endpoint.

## Project structure

```text
client/
  src/
    App.jsx                 React pages, auth flows, project/document UI
    components/             Markdown editor and reusable UI pieces
    lib/supabase.js         Browser Supabase Auth client
    styles.css              Application styles
  vite.config.js            Vite configuration and /api development proxy
server/
  prisma/
    schema.prisma           PostgreSQL data model
    migrations/             Versioned SQL migrations
  src/
    app.js                  Express application and health routes
    config/                 Environment, database, and Supabase clients
    controllers/            HTTP request/response handlers
    middleware/             Authentication and error handling
    routes/                 REST route registration
    services/                Project, document, branch, commit, and merge logic
    vcs/                     Commit and merge algorithms
  test/                      API and service tests
```

## Troubleshooting

### Server exits with a Supabase URL validation error

Set `SUPABASE_URL` and `VITE_SUPABASE_URL` to the base project URL, for example `https://<project-ref>.supabase.co`. Do not add `/auth/v1`, `/rest/v1`, or a trailing path. Restart `npm run dev` after editing `.env.local`.

### Browser reports a Vite proxy connection error

The Express API may not have started. Check the `server` output in the terminal running `npm run dev` first. Fix its startup error, then reload the browser.

### Signup says it could not send a confirmation email

Check Supabase **Authentication logs** and your SMTP provider’s email activity. Verify SMTP credentials, sender address authorization, email templates, and Supabase redirect allowlist. Resend’s `onboarding@resend.dev` test sender can only deliver to the Resend account email.

### Sign-in works, but no old projects are listed

Varient only reuses an existing application identity when the verified Supabase email matches the old Varient account email. Signing up with a different email creates a separate identity; it does not transfer projects.

### Database migration or connection fails

Check that `DATABASE_URL` and `DIRECT_URL` belong to the intended Supabase project and that the database is reachable. Do not post connection URLs or passwords in logs or support requests. Use `npm run prisma:migrate:status` and `/api/health/database` to diagnose migration and connectivity state.

## Security notes

- `.env.local` and `.env` are ignored by Git. Keep credentials there and out of screenshots, commits, issue trackers, and chat.
- The browser needs only the public Supabase anon/publishable key. Never expose a Supabase service-role or secret key in client code or a `VITE_` variable.
- Express validates Supabase access tokens and email verification before serving protected API routes.
- Ownership checks are enforced by the API; hiding UI controls is not an authorization boundary.
- A database backup is essential before running migrations that remove legacy authentication tables.
