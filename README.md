![Varient: one document branches into two versions, then merges back into one](docs/readme/hero.svg)

Varient is a version control app for Markdown writing. Keep a history of each document, explore a second idea without risking the first, and merge the parts you like.

[How it works](#how-it-works) · [Features](#features) · [What we changed](#what-we-changed) · [Run it](#run-it-locally) · [Deploy](#deploy-to-vercel)

## How it works

![Write, commit, branch, compare, merge](docs/readme/workflow.svg)

| Term | In plain words |
| --- | --- |
| Draft | The text you are editing. Autosave is optional; you can also save manually. |
| Commit | A named version that never changes. |
| Branch | A separate line of work on the same document. |
| Merge | Bringing one branch's changes into another. |
| Restore | Bringing back an old version as a new commit. |

## Features

### Writing
- Markdown editor built on CodeMirror, with autosave, local recovery and conflict detection.
- Notion-style tools: live preview, slash menu, selection toolbar, block handles, checkboxes, tables, find and replace, outline and focus mode.

### Versioning
- Commits, history graph and restore.
- Branches with status, archiving and changes since the last commit.
- Word-level diffs in unified and side-by-side views.
- Sentence-aware merging with one-click conflict choices and a live result.

### Keeping things organised
- Projects and documents with search and sorting.
- Trash, `.md` and `.txt` import, and project ZIP export.

### Catch
Paste a link or note on one device and pick it up on another. Each item is private to you and expires after one hour.

### Install as an app
Install Varient on Android or add it to your iPhone home screen, with a shortcut to Catch. On supported Android browsers, share text or links straight into Catch and confirm before saving.

## Design

NeoPOP-inspired and neobrutalist: flat colour, hard edges, raised buttons and solid shadows. Bold on the way in, calm where you read and write. The login artwork tells the product's story: one page splits, then merges.

| Colour | Hex | Used for |
| --- | --- | --- |
| Ink | `#0c0c0d` | Background |
| Paper | `#f5f5f2` | Text and pages |
| Lime | `#eeff52` | Main actions |
| Violet | `#7c4dff` | Artwork panel |
| Green | `#63e699` | Additions |
| Coral | `#ff8a8f` | Removals and second branch |

## What we changed

| Area | Before | After |
| --- | --- | --- |
| Restore | Could overwrite uncommitted text | Protects it first |
| Branch rename | Always failed | Works |
| History | Hid inherited commits | Shows everything reachable from the branch |
| Merge | Unsaved work caused late failures | Warns in the preview |
| Commits | Accepted with no changes | Blocked |
| Code | One very large `App.jsx` | Separate screens and components |
| Interface | Plain forms and long pages | Focused screens in a new design |
| Login | Scrolled | Fits one screen |

## Architecture

![React talks to the Express API, which uses Postgres and Supabase Auth](docs/readme/architecture.svg)

JavaScript and JSX throughout: React and Vite, Express, Prisma, PostgreSQL, Supabase Auth and CodeMirror 6. Each branch has its own draft and a pointer to its latest commit. History belongs to a single document.

## Run it locally

You need Node.js 20.19 or newer and a Supabase project.

```sh
npm install
cp -n .env.example .env.local   # then fill in your values
npx prisma migrate deploy --schema server/prisma/schema.prisma
npm run dev
```

Open <http://localhost:5173>. Back up your database before applying migrations to real data.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled database connection for the app |
| `DIRECT_URL` | Direct connection for migrations |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Sign-in checks on the server |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only access to private Storage and Supabase Auth administration |
| `SUPABASE_STORAGE_BUCKET` | Private Storage bucket name (defaults to `varient-content`) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Sign-in and owner-scoped avatar upload in the browser |
| `VITE_SUPABASE_STORAGE_BUCKET` | Browser avatar bucket (must match `SUPABASE_STORAGE_BUCKET`; defaults to `varient-content`) |

## Move document content to Supabase Storage

Create a private Storage bucket named `varient-content` in Supabase. Set `SUPABASE_SERVICE_ROLE_KEY` in the project root `.env.local`; never use a `VITE_` prefix for this key.

The database migration also enforces that the default bucket is private and grants authenticated users access only to objects under their own user-ID folder. If the bucket name is changed, update the bucket ID in that migration and set both storage bucket variables to the same value. Avatars use the same private bucket at `<user-id>/avatar`; browser uploads are restricted by Storage RLS, and the server returns short-lived signed URLs for display. The server uses the service-role key, which bypasses Storage RLS, so API ownership checks remain mandatory and are performed before content is read or written.
 
For a database that already has content, stop the app, back up the database, then run `npm run storage:migrate`. The script uploads and SHA-256 verifies all document drafts, branch drafts, and commit snapshots before replacing each legacy text value with its hash. It is safe to rerun after an interrupted backfill. Once it completes, apply the schema rename with `npm run prisma:migrate:deploy`, then restart the app. Do not deploy the new app schema before the backfill has completed.

In Supabase, require email confirmation and add `/auth/callback` and `/reset-password` on your site's address to the redirect URLs. Email to people outside your Supabase team needs custom SMTP.

Existing accounts without separate first and last names are asked once to complete those fields and acknowledge the profile update before accessing the app. New signups provide both fields during registration. Profile completion is stored in the application database by update version; future mandatory profile changes should bump that version and explicitly list the newly required fields.

The Profile page can export the account profile, uploaded avatar, owned projects, documents, branch drafts and commit snapshots, and Catch items stored in the database or active in Redis as JSON. Account deletion requires typing `DELETE`; it removes app records, private Storage files, active Catch items, and the Supabase Auth account. Configure a server-only Supabase service-role key for Storage cleanup and Auth deletion. For legacy accounts whose application and Supabase Auth IDs differ, avatar files use the Supabase Auth ID while document data remains scoped to the application ID; account deletion cleans up both Storage folders.

Run the server tests with `npm test --workspace=@varient/server`.

## Deploy to Vercel

See [the Vercel and PWA setup guide](docs/VERCEL_SETUP.md) for project settings, environment variables, Supabase redirects, the migration command, and install checks.

## Security

Every request is limited to the signed-in user's own data. Never commit `.env` files or put a `service_role` key in a `VITE_` variable. Don't store passwords or OTPs in Catch.
