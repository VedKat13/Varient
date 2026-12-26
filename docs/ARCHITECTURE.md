# Varient — System Architecture

| | |
|---|---|
| **Status** | Draft for review (derived from the Varient MVP PRD v1.0) |
| **Scope** | MVP: Markdown (`.md`) and plain text (`.txt`) documents only |
| **Language rule** | JavaScript and JSX only. No TypeScript anywhere in the codebase |
| **Stack** | React, Vite, Tailwind CSS, shadcn/ui, React Router, TanStack Query, CodeMirror 6, Node.js, Express, PostgreSQL, Prisma, Supabase Auth |

> This document is a design, not code. Every file path, package, and endpoint below is a **proposal** until the task that builds it is verified against your local project. Library APIs that must be confirmed against current documentation at implementation time are marked **[verify]**.

---

## 1. Purpose and Scope

Varient gives writers Git-style version control (commits, branches, diffs, merges, history) in the browser, for Markdown and text documents.

This document defines:

- How responsibilities split between frontend and backend.
- The major modules on each side.
- How data and requests flow through the system.
- The REST API conventions and endpoint surface.
- The version-control model: how commits, branches, working copies, diffs, and merges are represented and computed.

It does not define UI visuals, final Prisma schema text, or implementation code. Those belong to later tasks.

---

## 2. Key Architectural Decisions

These decisions resolve the PRD's open questions so the design is concrete. **Each one should be confirmed or changed before the data model task starts**, because they shape the schema.

| # | Decision | Rationale | Cost of changing later |
|---|---|---|---|
| D1 | **Flat document list**, no folders in the MVP | Matches the PRD's FR-3.5. Removes tree objects and path-nesting complexity | Moderate: would require tree objects or path-prefix handling |
| D2 | **No staging area.** A commit captures all working changes on the branch | Simplest mental model for non-engineers. PRD assumption | Low: add a `staged` flag to working changes |
| D3 | **Snapshot commits**: each commit stores a full file listing (path → content hash), not deltas | Fast reads, trivial restore, trivial integrity checks. Content is deduplicated by hash | Low |
| D4 | **Content-addressed blobs**, deduplicated per project | Storage efficiency without cross-user data leakage | Low |
| D5 | **Per-branch working copy stored on the server** (draft overlay on the branch head) | Satisfies "drafts survive refresh and device changes" (FR-4.3) | Moderate |
| D6 | **Branch from the tip of a branch only** in the MVP | PRD marks branching from an arbitrary commit as Should. The model already supports it later, since a branch is only a pointer to a commit | Low |
| D7 | **Line-based three-way merge** against the nearest common ancestor | Adequate for Markdown and text per PRD assumption | Low |
| D8 | **Renames are not tracked as first-class events.** Stored as delete plus add; the UI may pair them by identical content for display | Avoids similarity-detection complexity | Low |
| D9 | **Merge, revert, and fast-forward require the target branch to have a clean working copy** | Prevents ambiguous interactions between drafts and merges | Low |
| D10 | **Line endings normalized to LF on ingest** (upload, create, save) | Makes diffs and merges deterministic across operating systems | Low, but changes stored bytes |
| D11 | **Server is the single source of truth for diffs and merges** | One implementation, one set of tests, consistent results | Low |
| D12 | **Same-origin deployment**: the browser talks to one origin. Vite dev proxy forwards `/api` to Express in development; a reverse proxy does it in production | Supabase access tokens are sent as bearer tokens to the API | Low |

---

## 3. System Overview

```
┌────────────────────────────── Browser ──────────────────────────────┐
│  React SPA (Vite)                                                   │
│  ┌──────────┐ ┌───────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐  │
│  │  Router  │ │ TanStack  │ │CodeMirror│ │  shadcn/ │ │  Auth    │  │
│  │ (pages)  │ │  Query    │ │  editor  │ │ Tailwind │ │ client   │  │
│  └──────────┘ └─────┬─────┘ └──────────┘ └──────────┘ └────┬─────┘  │
└─────────────────────┼─────────────────────────────────────┼─────────┘
                      │  JSON over HTTPS (bearer token)       │
                      ▼                                      ▼
┌───────────────────────────── Express API ───────────────────────────┐
│  Middleware: request-id · logging · security headers · rate limit   │
│                                                                     │
│  /api/v1/*    ──► requireAuth ──► validate ──► routes               │
│                                        │                            │
│                       controllers (HTTP in/out only)                │
│                                        │                            │
│                       services (use cases, transactions)            │
│                          │                         │                │
│                 repositories (Prisma)      vcs core (pure JS:       │
│                          │                 hash, diff, merge,       │
│                          │                 merge-base, path rules)  │
└──────────────────────────┼──────────────────────────────────────────┘
                           ▼
                    ┌─────────────┐
                    │ PostgreSQL  │  app users · projects · branches
                    │  (Prisma)   │  commits · blobs · working changes
                    └─────────────┘  merge sessions
```

### 3.1 Guiding principles

1. **Thin transport, thick services.** Controllers only translate HTTP to service calls. All business rules live in services.
2. **A pure version-control core.** The `vcs/` module has no dependency on Express, Prisma, or the network. It takes plain objects in and returns plain objects out, so the riskiest logic is unit-testable in milliseconds.
3. **Immutable history.** Commits, blobs, and commit entries are insert-only. The application exposes no operation that updates or deletes them (except cascading project deletion).
4. **Every mutation is a transaction.** A commit, merge, or revert either fully succeeds or leaves no trace (NFR-5, NFR-6).
5. **Authorization by ownership, everywhere.** Every query is scoped to the authenticated user's projects.
6. **Server state lives in TanStack Query.** No global client store for server data.

---

## 4. Responsibilities: Frontend vs Backend

| Concern | Frontend (React) | Backend (Express) |
|---|---|---|
| **Authentication** | Supabase Auth signup, confirmation, login, reset, session-aware guards, logout | `requireAuth` validates Supabase access tokens and resolves the verified app identity |
| **Authorization** | Hides unavailable actions (UX only) | **Enforces** ownership on every request. Never trusts the client |
| **Validation** | Immediate field feedback (name length, file type, size) | **Authoritative** validation of every input, limit, and path rule |
| **Editing** | CodeMirror 6 editor, Markdown preview, debounced autosave, save-status indicator | Stores the draft (working change), enforces size limits, normalizes line endings |
| **Versioning logic** | None. Calls the API | Hashing, commits, branching, merge-base, three-way merge, revert, restore |
| **Diffs** | Renders server-provided hunks in unified or side-by-side layout | Computes diffs and returns structured hunks |
| **Merge conflicts** | Conflict resolution UI: choose ours, theirs, or edit manually | Computes conflicts, persists resolution state, validates completeness, creates the merge commit |
| **Data fetching** | TanStack Query: caching, invalidation, loading and error states | Stateless JSON API |
| **Markdown rendering** | Renders preview with raw HTML disabled | Never renders Markdown. Stores text only |
| **Export** | Triggers download | Builds file or ZIP stream |
| **Error handling** | Maps API error codes to messages, toasts, and recovery actions | Consistent error envelope, no stack traces to clients |
| **Limits** | Soft checks | **Hard** enforcement (1 MB per document, 100 documents per project, 50 projects per user) |

**Rule of thumb:** if a rule protects data integrity or security, it lives on the backend. The frontend may duplicate it only to improve UX.

---

## 5. Repository Layout

Two independent npm packages in one repository, plus documentation. Separate `package.json` files keep client and server dependencies cleanly apart.

```
varient/
├── ARCHITECTURE.md
├── docs/
│   └── PRD.md
├── client/
│   ├── package.json
│   ├── vite.config.js                 # dev proxy: /api → http://localhost:4000
│   ├── jsconfig.json                  # path alias "@/" → src/ (editor tooling, not TypeScript)
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       ├── routes/                    # route table, route guards, layouts
│       ├── lib/
│       │   ├── api.js                 # fetch wrapper, error normalization
│       │   ├── queryClient.js
│       │   ├── queryKeys.js
│       │   └── supabase.js            # Supabase Auth client
│       ├── components/ui/             # shadcn/ui generated components
│       ├── components/shared/         # app-level shared components
│       └── features/
│           ├── auth/
│           ├── projects/
│           ├── documents/             # file list, create, upload, rename, delete
│           ├── editor/                # CodeMirror wrapper, preview, autosave
│           ├── commits/               # change summary, commit dialog
│           ├── history/               # log, commit detail, version viewer
│           ├── diff/                  # diff viewer (unified, side-by-side)
│           ├── branches/              # list, create, switch, delete
│           ├── merge/                 # preview, conflict resolution
│           └── export/
└── server/
    ├── package.json
    ├── prisma/
    │   ├── schema.prisma
    │   └── migrations/
    ├── src/
    │   ├── server.js                  # process entry: listen, graceful shutdown
    │   ├── app.js                     # builds the Express app (importable by tests)
    │   ├── config/env.js              # validated environment variables
    │   ├── config/supabase.js         # Supabase Auth client
    │   ├── lib/
    │   │   ├── prisma.js
    │   │   ├── logger.js
    │   │   └── errors.js              # AppError and error code catalogue
    │   ├── middleware/
    │   │   ├── requestId.js
    │   │   ├── requireAuth.js
    │   │   ├── validate.js
    │   │   ├── rateLimit.js
    │   │   └── errorHandler.js
    │   ├── modules/
    │   │   ├── projects/              # routes · controller · service · repository · schemas
    │   │   ├── branches/
    │   │   ├── files/                 # working copy: drafts, create, rename, delete, restore
    │   │   ├── commits/               # create, history, commit detail, version tree
    │   │   ├── diff/
    │   │   ├── merges/                # merge and revert sessions
    │   │   └── export/
    │   └── vcs/                       # PURE core. No Express or Prisma imports
    │       ├── hash.js                # blob hash, commit hash
    │       ├── normalize.js           # line endings, UTF-8 checks
    │       ├── paths.js               # document name rules
    │       ├── tree.js                # tree maps, tree diff, applying changes
    │       ├── diff.js                # line diff → hunks
    │       ├── mergeBase.js           # nearest common ancestor on a commit graph
    │       └── merge.js               # tree-level and text-level three-way merge
    └── tests/
        ├── unit/vcs/
        └── integration/
```

**Module convention** (each folder under `modules/`):

| File | Responsibility |
|---|---|
| `*.routes.js` | Express router: path, middleware, controller binding |
| `*.controller.js` | Reads the request, calls one service function, shapes the response |
| `*.service.js` | Business rules, authorization checks, transactions, orchestration |
| `*.repository.js` | All Prisma queries for the module. No other layer imports Prisma |
| `*.schemas.js` | Request validation schemas |

---

## 6. Backend Architecture

### 6.1 Request pipeline

```
request
  → requestId        (attach/propagate an ID; used in logs and error responses)
  → logger           (structured request log)
  → security headers (helmet) · body parsing with size limits
  → /api/v1/*        → requireAuth → validate(params/query/body) → route → controller → service
  → notFound
  → errorHandler     (AppError → JSON envelope; unknown errors → 500, logged with request ID)
```

### 6.2 Layer rules

| Layer | May call | Must not |
|---|---|---|
| Controller | Service, `validate` output | Touch Prisma, contain business rules |
| Service | Repositories, `vcs/`, other services | Read `req`/`res`, build HTTP responses |
| Repository | Prisma only | Contain business rules or call services |
| `vcs/` | Itself only | Import Express, Prisma, or anything with I/O |

### 6.3 Authorization

- `requireAuth` validates the bearer token with Supabase Auth, rejects unverified email addresses, and sets `req.user`. Verified email matching maps legacy Better Auth identities to their existing application user IDs.
- Every project-scoped service call starts with `projectsService.getOwnedProject(userId, projectId)`.
- A project that exists but belongs to someone else returns **404**, not 403, so project IDs cannot be probed.
- Child resources (branches, commits, merge sessions) are always queried with `projectId` in the `where` clause, never by ID alone.

### 6.4 Transactions and concurrency

All state-changing version-control operations (commit, merge completion, revert completion, fast-forward, branch deletion) run inside a single Prisma interactive transaction and follow this pattern:

1. Lock the target branch row (`SELECT ... FOR UPDATE` via `$queryRaw`, parameterized).
2. Verify the branch head equals the head the client expected (`expectedHeadCommitId`). If not, abort with `409 STALE_HEAD`.
3. Perform all inserts.
4. Move the branch pointer.
5. Clear the working copy if the operation consumed it.

Two browser tabs committing at once therefore cannot create a forked or corrupted branch. The loser receives a clear conflict response and refetches.

Drafts (working changes) use last-write-wins by default. The client may send `baseUpdatedAt` on a draft save; the server rejects with `409 STALE_DRAFT` if it does not match, so a second tab cannot silently overwrite the first.

### 6.5 Error model

All errors use one envelope:

```json
{
  "error": {
    "code": "STALE_HEAD",
    "message": "The branch changed since you opened it. Refresh and try again.",
    "details": {},
    "requestId": "b7c1..."
  }
}
```

| HTTP | Codes |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `UNAUTHENTICATED` |
| 404 | `NOT_FOUND` |
| 409 | `NAME_TAKEN`, `STALE_HEAD`, `STALE_DRAFT`, `WORKING_COPY_DIRTY`, `MERGE_IN_PROGRESS`, `MERGE_UNRESOLVED`, `STALE_MERGE`, `ALREADY_UP_TO_DATE` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | `UNSUPPORTED_FILE_TYPE`, `INVALID_ENCODING`, `NOTHING_TO_COMMIT`, `LIMIT_EXCEEDED`, `PROTECTED_BRANCH` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL` |

Clients branch on `code`, never on `message`.

### 6.6 Validation

Request validation uses a schema library at the route boundary (proposed: **Zod**; a new dependency that needs your approval, see §14). Validation covers shape and format only. Rules that depend on database state (uniqueness, limits, ownership) are enforced in services.

### 6.7 Configuration

Environment variables, validated at startup. The process refuses to start if any required value is missing.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `SUPABASE_URL` | Supabase project URL for API token validation |
| `SUPABASE_ANON_KEY` | Supabase public anon/publishable key for API token validation |
| `VITE_SUPABASE_URL` | Supabase project URL exposed to the browser client |
| `VITE_SUPABASE_ANON_KEY` | Supabase public anon/publishable key exposed to the browser client |
| `PORT` | API port (default `4000`) |
| `NODE_ENV` | `development`, `test`, or `production` |
| `LOG_LEVEL` | Logging verbosity |

---

## 7. Frontend Architecture

### 7.1 Routing

Branch names are restricted to URL-safe characters (`a-z A-Z 0-9 . _ -`), so a branch can be a clean path segment.

| Route | Page |
|---|---|
| `/login`, `/signup` | Sign-in and signup |
| `/auth/callback`, `/verify-email` | Supabase signup confirmation |
| `/forgot-password`, `/reset-password` | Password recovery |
| `/projects` | Project list and creation |
| `/projects/:projectId/:branch/files` | Document list for the branch |
| `/projects/:projectId/:branch/files/:name` | Editor with preview |
| `/projects/:projectId/:branch/changes` | Working changes, diff, and commit form |
| `/projects/:projectId/:branch/history` | Commit log (optional `?path=` filter) |
| `/projects/:projectId/commits/:commitId` | Commit detail and read-only version browser |
| `/projects/:projectId/compare?base=&head=` | Compare any two commits |
| `/projects/:projectId/branches` | Branch management |
| `/projects/:projectId/merges/:mergeId` | Merge or revert session: conflict resolution and completion |

Unauthenticated users are redirected to `/login` by a route guard. The guard is a UX convenience only; the API enforces access.

### 7.2 Server state with TanStack Query

Query keys are centralized in `lib/queryKeys.js` so invalidation is predictable.

| Key | Data |
|---|---|
| `['projects']` | Project list |
| `['project', projectId]` | Project detail |
| `['branches', projectId]` | Branch list |
| `['files', projectId, branch]` | Document list with change status |
| `['file', projectId, branch, name]` | Document content (draft overlay applied) |
| `['status', projectId, branch]` | Working change summary |
| `['history', projectId, branch, filters]` | Commit log (infinite query, cursor pagination) |
| `['commit', projectId, commitId]` | Commit metadata and changes |
| `['diff', projectId, ...args]` | Diff result |
| `['merge', mergeId]` | Merge session |

**Invalidation matrix**

| Mutation | Invalidates |
|---|---|
| Save draft, create, rename, delete, restore document | `files`, `file`, `status` for that branch |
| Discard changes | `files`, `file`, `status`, working `diff` |
| Commit | Everything scoped to that branch: `files`, `file`, `status`, `history`, `branches`, `diff` |
| Create or delete branch | `branches` |
| Complete merge, revert, or fast-forward | All keys for the target branch, plus `branches` |
| Abort merge | `merge`, `status` |

### 7.3 Editor and autosave

- A thin in-house React wrapper around CodeMirror 6 (`features/editor/CodeEditor.jsx`) using `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/language`, and `@codemirror/lang-markdown`. A wrapper we own avoids depending on a third-party React binding. [verify exact packages when the editor task starts]
- Markdown files use Markdown language mode. `.txt` files use plain mode.
- **Autosave:** edits debounce (about 1 second), then `PUT` the draft. A status indicator shows `Saving…`, `Saved`, or `Failed. Retrying`.
- On `visibilitychange` and `pagehide`, the client flushes any pending draft using a `keepalive` request, so a refresh or tab close does not lose the last keystrokes.
- A `beforeunload` warning appears only while a save is pending or has failed.
- **Preview:** rendered with a Markdown renderer with raw HTML disabled (proposed: `react-markdown` with `remark-gfm`; needs your approval, see §14). This prevents XSS by construction (NFR-12).

### 7.4 Diff and merge UI

- The diff viewer renders **server-computed hunks** (§9.6). It does not compute diffs itself.
- Unified and side-by-side layouts are two renderings of the same hunk data.
- Conflict resolution presents, per conflicted document: ours, theirs, and the common ancestor, with actions "Use ours", "Use theirs", and "Edit manually" (a CodeMirror editor seeded with the merged text). Whether to use `@codemirror/merge` for any of this will be decided in the diff task. [verify]

### 7.5 UI conventions

- shadcn/ui components live in `components/ui/`. Application components compose them and never modify them.
- Every async view handles loading, empty, error, and success states.
- Version-control terms get plain-language helper text in the UI (NFR-15).
- Keyboard navigation and focus management are required for editor, commit, diff, and merge flows (NFR-16).

---

## 8. API Design

### 8.1 Conventions

- Base path: `/api/v1`. Supabase Auth endpoints are called directly by the browser SDK.
- JSON request and response bodies. File upload uses `multipart/form-data` or a JSON body with `name` and `content` (decided in the documents task).
- Supabase Auth owns browser sessions. API requests send the access token as a bearer token; the API verifies it with Supabase.
- Resources are nested under `/projects/:projectId`.
- Identifiers: projects, commits, and merge sessions by ID. Branches and documents by name within their project.
- Lists that can grow (history) use **cursor pagination**: `?limit=50&cursor=<opaque>`. Response: `{ "items": [...], "nextCursor": "..." | null }`.
- Successful creation returns `201` with the created resource.
- Every mutating version-control request that depends on branch state carries `expectedHeadCommitId`.

### 8.2 Endpoint surface

**Projects**

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects` | List the user's projects |
| POST | `/projects` | Create a project (creates the `main` branch) |
| GET | `/projects/:projectId` | Project detail |
| PATCH | `/projects/:projectId` | Rename or update the description |
| DELETE | `/projects/:projectId` | Delete the project and all of its data (client requires confirmation) |

**Branches**

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects/:projectId/branches` | List branches with head commit and ahead/behind summary |
| POST | `/projects/:projectId/branches` | Create `{ name, fromBranch }` |
| DELETE | `/projects/:projectId/branches/:branch` | Delete. Returns `422 PROTECTED_BRANCH` for `main`. Warns about unmerged commits via a `?force=true` handshake |

**Working copy and documents** (all scoped to a branch)

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects/:projectId/branches/:branch/files` | Documents with status: `unchanged`, `added`, `modified`, `deleted` |
| POST | `/projects/:projectId/branches/:branch/files` | Create or upload a document |
| GET | `/projects/:projectId/branches/:branch/files/:name` | Content (draft if present, otherwise committed) |
| PUT | `/projects/:projectId/branches/:branch/files/:name` | Save draft content |
| PATCH | `/projects/:projectId/branches/:branch/files/:name` | Rename |
| DELETE | `/projects/:projectId/branches/:branch/files/:name` | Mark deleted (a working change) |
| POST | `/projects/:projectId/branches/:branch/files/:name/restore` | Restore from `{ commitId }` into the working copy |
| GET | `/projects/:projectId/branches/:branch/status` | Working change summary |
| DELETE | `/projects/:projectId/branches/:branch/working` | Discard all working changes |
| DELETE | `/projects/:projectId/branches/:branch/working/files/:name` | Discard changes to one document |

**Commits and history**

| Method | Path | Purpose |
|---|---|---|
| POST | `/projects/:projectId/branches/:branch/commits` | Commit `{ message, expectedHeadCommitId }` |
| GET | `/projects/:projectId/branches/:branch/commits` | History (`?cursor&limit&path=`) |
| GET | `/projects/:projectId/commits/:commitId` | Commit metadata, parents, and change list |
| GET | `/projects/:projectId/commits/:commitId/files` | Document listing at that commit |
| GET | `/projects/:projectId/commits/:commitId/files/:name` | Document content at that commit |
| POST | `/projects/:projectId/commits/:commitId/revert` | Start a revert on `{ branch }` |

**Diffs**

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects/:projectId/commits/:commitId/diff` | Commit against its first parent (`?against=<commitId>` overrides) |
| GET | `/projects/:projectId/compare?base=<commitId>&head=<commitId>` | Any two commits |
| GET | `/projects/:projectId/branches/:branch/working/diff` | Working copy against branch head |

All three accept an optional `?path=` to limit the result to one document.

**Merges and reverts** (both use merge sessions)

| Method | Path | Purpose |
|---|---|---|
| POST | `/projects/:projectId/merges/preview` | `{ source, target }`. Returns kind (`up-to-date`, `fast-forward`, `clean`, `conflicts`) and the list of affected documents. Persists nothing |
| POST | `/projects/:projectId/merges` | Start a session `{ source, target, expectedHeadCommitId }` |
| GET | `/projects/:projectId/merges/:mergeId` | Session state, including conflicts |
| PUT | `/projects/:projectId/merges/:mergeId/files/:name` | Submit a resolution for one document |
| POST | `/projects/:projectId/merges/:mergeId/complete` | Finish: fast-forward or create the merge commit `{ message? }` |
| DELETE | `/projects/:projectId/merges/:mergeId` | Abort. No change to either branch |

**Export (Should)**

| Method | Path | Purpose |
|---|---|---|
| GET | `/projects/:projectId/commits/:commitId/files/:name/download` | Single document download |
| GET | `/projects/:projectId/commits/:commitId/export` | Project ZIP at a commit |

**Search (Could)** is deferred. The likely implementation is PostgreSQL full-text search over blob content for the branch head. It adds no new architecture.

---

## 9. Version-Control Architecture

This is the core of the product. The model borrows Git's ideas (content-addressed objects, commits that point to parents, branches that are movable pointers) and simplifies them for flat Markdown and text documents.

### 9.1 Object model

| Concept | Meaning | Mutable? |
|---|---|---|
| **Blob** | The text content of one document version, identified by `sha256(content)`. Deduplicated per project | No |
| **Commit** | A snapshot of the project: a list of `(path → blob hash)` entries, plus message, author, time, and parent commit(s) | No |
| **Commit parent** | Link from a commit to its parent(s). Zero parents for the first commit, two for a merge commit | No |
| **Commit change** | Precomputed list of what a commit changed relative to its first parent (added, modified, deleted) | No |
| **Branch** | A named pointer to a commit (`headCommitId`). A new empty project's `main` has no head until the first commit | **Yes** (the only mutable history pointer) |
| **Working change** | An uncommitted draft on a branch: add, modify, or delete of one document | **Yes** |
| **Merge session** | The persisted state of an in-progress merge or revert, including per-document conflict resolution | **Yes** until completed or aborted |

```mermaid
flowchart LR
    C1[Commit 1] --> C2[Commit 2] --> C3[Commit 3]
    C2 --> D1[Commit 4: draft-2]
    D1 --> D2[Commit 5: draft-2]
    C3 --> M[Merge commit]
    D2 --> M
    main((main)) -.-> M
    draft((draft-2)) -.-> D2
```

*Arrows point from parent to child for readability. In storage each commit references its parents.*

### 9.2 Schema sketch

> Illustrative only. Supabase owns authentication records in its `auth` schema. Varient keeps `public.users` as an application identity table so existing project ownership IDs remain stable.

```prisma
model Project {
  id          String   @id @default(cuid())
  ownerId     String
  name        String
  description String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  // relations: owner (User), branches, commits, blobs, mergeSessions
  @@unique([ownerId, name])            // FR-2.4
}

model Blob {                           // insert-only
  projectId String
  hash      String                     // sha256 hex of normalized content
  content   String                     // TEXT; max 1 MB enforced in the service
  size      Int
  @@id([projectId, hash])              // dedup scope: per project (D4)
}

model Commit {                         // insert-only
  id        String   @id @default(cuid())
  projectId String
  hash      String                     // integrity hash, see §9.3
  message   String
  authorId  String
  createdAt DateTime
  // relations: parents, children, entries, changes
  @@unique([projectId, hash])
  @@index([projectId, createdAt])
}

model CommitParent {                   // insert-only
  commitId String
  parentId String
  position Int                         // 0 = first parent (the branch that was merged INTO)
  @@id([commitId, parentId])
  @@index([parentId])
}

model CommitEntry {                    // insert-only: the snapshot (flat, per D1 and D3)
  commitId  String
  projectId String
  path      String                     // document name, e.g. "intro.md"
  blobHash  String
  @@id([commitId, path])               // FK (projectId, blobHash) → Blob
}

model CommitChange {                   // insert-only: diff vs first parent, for fast history
  commitId    String
  projectId   String
  path        String
  kind        ChangeKind               // ADDED | MODIFIED | DELETED
  oldBlobHash String?
  newBlobHash String?
  @@id([commitId, path])
  @@index([projectId, path])           // document history (FR-6.2)
}

model Branch {
  id           String  @id @default(cuid())
  projectId    String
  name         String
  headCommitId String?                 // null until the first commit
  isDefault    Boolean @default(false)
  createdAt    DateTime @default(now())
  @@unique([projectId, name])
}

model WorkingChange {                  // the per-branch draft overlay (D5)
  branchId  String
  path      String
  kind      ChangeKind                 // ADDED | MODIFIED | DELETED
  content   String?                    // null when DELETED
  updatedAt DateTime @updatedAt
  @@id([branchId, path])
}

model MergeSession {
  id             String   @id @default(cuid())
  projectId      String
  kind           MergeKind              // MERGE | REVERT
  status         MergeStatus            // IN_PROGRESS | COMPLETED | ABORTED
  targetBranchId String
  sourceBranchId String?                // null for REVERT
  revertCommitId String?                // set for REVERT
  baseCommitId   String?                // merge base (null if none)
  targetHeadId   String?                // target head when the session started
  sourceHeadId   String?                // source head when the session started
  createdAt      DateTime @default(now())
  // relations: files (MergeFile[])
}

model MergeFile {
  sessionId       String
  path            String
  state           MergeFileState        // CLEAN | CONFLICT | RESOLVED
  baseHash        String?
  oursHash        String?
  theirsHash      String?
  mergedContent   String?               // result for CLEAN files
  conflictRegions Json?                 // structured diff3 regions for CONFLICT files
  resolvedContent String?               // user's choice for RESOLVED files
  resolvedDeleted Boolean @default(false)
  @@id([sessionId, path])
}
```

**Schema notes**

- Table and column naming (`@@map`, snake case) will be decided in the data model task. History queries below use raw SQL via `$queryRaw`, so predictable names matter.
- Prisma cannot express a *partial unique index*. "At most one `IN_PROGRESS` merge session per target branch" is added as raw SQL in the migration.
- `Branch.headCommitId → Commit` should use `onDelete: NoAction` (not `Restrict`), so project-level cascade deletes do not trip foreign key ordering. Confirm with a migration test.
- Optional hardening: database triggers that reject `UPDATE` and `DELETE` on `Commit`, `CommitParent`, `CommitEntry`, `CommitChange`, and `Blob` outside of project cascade deletion.
- If folders are added later (D1), `CommitEntry` becomes Git-style tree objects. This is a contained change in `vcs/tree.js` and the repository layer.

### 9.3 Hashing and integrity

- **Blob hash:** `sha256` of the normalized UTF-8 content.
- **Commit hash:** `sha256` of a canonical text serialization:

```
parents:   <parent commit hash>,<parent commit hash>     (in position order)
author:    <userId>
timestamp: <ISO-8601 UTC, millisecond precision>
message:   <byte length>:<message>
entries:
<path>\t<blobHash>
<path>\t<blobHash>                                       (sorted by path)
```

Parents are referenced by **hash**, not database ID, so history forms a hash chain: altering any past commit would change every descendant's hash. A `vcs:verify` maintenance script (a later task) can recompute and compare to detect corruption.

- Hashing uses Node's built-in `crypto` module. No dependency.

### 9.4 Working copy

A branch's working copy is the set of `WorkingChange` rows for that branch, layered on the branch head's tree. The **current state of a branch** is:

```
current(branch) = apply(headTree(branch), workingChanges(branch))
```

Rules, applied after every working-copy mutation (the "collapse" step):

1. Saving a document whose content hash equals the head's blob for that path **removes** the working change. The document is `unchanged` again.
2. Deleting a document that exists only as an uncommitted `ADDED` change **removes** the change entirely.
3. Deleting a committed document records a `DELETED` change.
4. Renaming = delete old path plus add new path (D8), with the collapse rules applied. Renaming an uncommitted `ADDED` document just changes its path.
5. Restoring a document to an earlier version writes a `MODIFIED` (or `ADDED`, if the document no longer exists) change with that blob's content.

Because the working copy is per branch, **switching branches is a pure navigation action**. Each branch keeps its own drafts. The branch-switch prompt required by FR-8.3 offers *Commit*, *Keep as draft* (the default, a no-op on the server), and *Discard*.

Uncommitted changes never block *creating* a branch, because a new branch starts from the committed tip (D6) and the draft remains on the original branch.

### 9.5 Commit algorithm

Inside one transaction (§6.4):

1. Lock the branch row. Verify `headCommitId === expectedHeadCommitId`, else `409 STALE_HEAD`.
2. Load the head tree and the working changes. Build the new tree. If it equals the head tree, return `422 NOTHING_TO_COMMIT`.
3. Insert any new blobs (`createMany` with `skipDuplicates`).
4. Compute the commit hash (§9.3). Insert `Commit`, `CommitParent` (zero or one rows), `CommitEntry` (full snapshot), and `CommitChange` (diff against parent tree).
5. Move `Branch.headCommitId` to the new commit.
6. Delete the branch's `WorkingChange` rows.
7. Return the commit.

### 9.6 History and diff

**History** lists commits reachable from the branch head, newest first. It uses a recursive CTE (parameterized `$queryRaw`) with keyset pagination on `(createdAt, id)`:

```sql
WITH RECURSIVE reachable(id) AS (
  SELECT $1::text                                   -- branch head commit id
  UNION
  SELECT cp.parent_id
  FROM commit_parent cp
  JOIN reachable r ON cp.commit_id = r.id
)
SELECT c.*
FROM commit c
JOIN reachable r ON r.id = c.id
WHERE (c.created_at, c.id) < ($2, $3)               -- cursor
ORDER BY c.created_at DESC, c.id DESC
LIMIT $4;
```

The per-document history filter (FR-6.2) joins `CommitChange` on `path`. Table names above are illustrative and will match the final `@@map` names.

**Diff** is computed on the server in two layers:

1. **Tree diff** (`vcs/tree.js`): compare two `path → blobHash` maps and classify each path as added, modified, deleted, or unchanged.
2. **Line diff** (`vcs/diff.js`): for each changed path, run a line-based diff on the two blobs and group the result into hunks with three lines of context. The implementation is expected to wrap an established diff library rather than a hand-written algorithm (proposed: `diff`, see §14). [verify]

Response shape (stable contract for the frontend):

```json
{
  "base": { "type": "commit", "id": "..." },
  "head": { "type": "working", "branch": "main" },
  "files": [
    {
      "path": "intro.md",
      "status": "modified",
      "stats": { "added": 4, "deleted": 2 },
      "hunks": [
        {
          "oldStart": 10, "oldLines": 5, "newStart": 10, "newLines": 7,
          "lines": [
            { "type": "context", "oldNo": 10, "newNo": 10, "text": "..." },
            { "type": "delete",  "oldNo": 11, "newNo": null, "text": "..." },
            { "type": "add",     "oldNo": null, "newNo": 11, "text": "..." }
          ]
        }
      ]
    }
  ]
}
```

Added and deleted files return a single hunk covering the whole file (FR-7.4). Identical versions return an empty `files` array. Very large diffs are capped per file with a `truncated: true` flag so the response and UI stay responsive (NFR-3).

### 9.7 Branching

- **Create:** insert a `Branch` whose `headCommitId` equals the source branch's head. No data is copied. Branch creation is O(1), which satisfies NFR-4. A branch created from an empty project starts with a null head.
- **Names:** `^[A-Za-z0-9._-]{1,64}$`, unique per project, not starting with `.` or `-`.
- **Delete:** `main` (the default branch) cannot be deleted. If the branch has commits not reachable from any other branch, the first request returns a warning payload and a second request with `?force=true` deletes it (FR-8.5). Commits are never deleted, only the pointer. Orphaned commits remain in storage until the project is deleted. A garbage collector is out of scope for the MVP.

### 9.8 Merging

**Merge base.** `vcs/mergeBase.js` takes the commit graph (ancestor sets for both heads, loaded via the same recursive CTE as history) and finds the nearest common ancestor. If multiple candidates exist (criss-cross history), it excludes any candidate that is an ancestor of another candidate, then picks the most recent. This single-base approach is sufficient for the MVP. Git's recursive strategy is out of scope.

**Preview classification** (`POST /merges/preview`):

| Condition | Result |
|---|---|
| Source head is an ancestor of target head (or equal) | `up-to-date` (nothing to merge) |
| Target head is an ancestor of source head | `fast-forward` |
| Otherwise, three-way merge produces no conflicts | `clean` |
| Otherwise | `conflicts` |

**Tree-level merge** (`vcs/merge.js`), per path across `base`, `ours` (target), and `theirs` (source):

| Situation | Result |
|---|---|
| `ours == theirs` | Take it (including both sides deleting) |
| `base == ours`, `theirs` differs | Take `theirs` |
| `base == theirs`, `ours` differs | Take `ours` |
| Both changed differently, both sides have content | **Text-level three-way merge** (below) |
| One side deleted, the other modified | **Conflict** (`modify/delete`): user chooses keep or delete |
| Both added the same path with different content | Text-level merge with an empty base. Overlap becomes a conflict |

**Text-level merge:** a line-based three-way merge (diff3). The implementation is expected to wrap an established library (proposed: `node-diff3`, see §14) and normalize its output into `{ type: "ok" | "conflict", ours, theirs, base }` regions. [verify the library's current API at implementation time]

**Session lifecycle**

```
POST /merges ──► compute tree merge
                   ├─ all CLEAN      → session READY (all files CLEAN)
                   └─ any CONFLICT   → session with unresolved files
PUT  /merges/:id/files/:name  → store resolution; file becomes RESOLVED
POST /merges/:id/complete     → blocked with MERGE_UNRESOLVED while any file is CONFLICT
DELETE /merges/:id            → status ABORTED; branches untouched
```

**Completion** (one transaction):

1. Lock the target branch row. If its head differs from `targetHeadId`, return `409 STALE_MERGE`. The user restarts the merge.
2. Require a clean working copy on the target (D9), else `409 WORKING_COPY_DIRTY`.
3. Assemble the final tree from CLEAN merged results and RESOLVED choices.
4. For a fast-forward: move the branch pointer only. No new commit.
5. Otherwise insert blobs, a merge commit with parents `[targetHead, sourceHead]` (position 0 is the target), entries, and changes (against the first parent), then move the branch pointer.
6. Mark the session `COMPLETED`.

Pending merge state is stored in the database, so a page refresh or browser crash does not lose conflict-resolution progress.

**Known MVP limitations** (documented, not hidden): renames are seen as delete plus add, so a rename on one side combined with an edit on the other surfaces as a `modify/delete` conflict. Merges are line-based, so prose with very long single-line paragraphs produces coarse conflicts.

### 9.9 Restore and revert

- **Restore** (FR-10.1): copies a blob from any past commit into the branch's working copy as a draft. It is committed like any other change. History is never rewritten.
- **Revert** (FR-10.2): equivalent to Git's revert, implemented with the same merge engine:
  - `base` = the commit being reverted, `ours` = current branch head, `theirs` = the reverted commit's first parent.
  - Clean result: create a single-parent commit with the message `Revert "<original message>"`.
  - Conflicts: same session and conflict UI as merges (`kind = REVERT`).
  - Reverting a merge commit or a root commit is rejected in the MVP (`422`), because the correct baseline is ambiguous.

---

## 10. Data Flows

### 10.1 Editing and autosave

```mermaid
sequenceDiagram
    participant U as User
    participant E as CodeMirror
    participant Q as TanStack Query
    participant A as Express API
    participant D as PostgreSQL

    U->>E: types
    E->>Q: debounce (about 1s) then save mutation
    Q->>A: PUT /branches/main/files/intro.md { content }
    A->>A: auth, ownership, validate, normalize, size check
    A->>D: upsert WorkingChange (collapse if equal to head)
    D-->>A: ok
    A-->>Q: 200 { status, updatedAt }
    Q->>Q: invalidate files, status
    Q-->>E: save indicator: Saved
```

### 10.2 Commit

```mermaid
sequenceDiagram
    participant U as User
    participant C as Commit dialog
    participant A as Express API
    participant V as vcs core
    participant D as PostgreSQL

    U->>C: reviews change summary, enters message
    C->>A: POST /branches/main/commits { message, expectedHeadCommitId }
    A->>D: BEGIN, lock branch row
    A->>D: read head tree and working changes
    A->>V: build new tree, compute hashes and changes
    V-->>A: tree, commit hash, changes
    A->>D: insert blobs, commit, parents, entries, changes
    A->>D: move branch head, delete working changes
    A->>D: COMMIT
    A-->>C: 201 commit
    C->>C: invalidate branch queries
```

### 10.3 Merge with conflicts

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Merge UI
    participant A as Express API
    participant V as vcs core
    participant D as PostgreSQL

    U->>UI: choose source and target
    UI->>A: POST /merges/preview
    A->>D: load commit graph and both trees
    A->>V: mergeBase, three-way merge
    V-->>A: classification, affected files
    A-->>UI: kind = conflicts
    U->>UI: confirm
    UI->>A: POST /merges
    A->>D: insert MergeSession and MergeFile rows
    A-->>UI: session with conflict regions
    loop each conflicted document
        U->>UI: ours, theirs, or manual edit
        UI->>A: PUT /merges/:id/files/:name
        A->>D: store resolution
    end
    UI->>A: POST /merges/:id/complete
    A->>D: BEGIN, lock, verify heads, write merge commit, move pointer
    A-->>UI: 200 merge commit
```

---

## 11. Security

| Area | Design |
|---|---|
| Passwords and sessions | Handled by Supabase Auth. The app never stores or logs plain-text passwords. API bearer tokens are validated by Supabase; only public Supabase keys may be used in the client. |
| Transport | HTTPS only in production. Enforced at the reverse proxy. HSTS enabled |
| Authorization | Ownership checked in services, queries always scoped by `projectId` and owner (§6.3). Unknown or foreign resources return 404 |
| Input validation | Server-side validation on every route: params, query, and body. Document names validated by `vcs/paths.js` |
| Document name rules | Flat names only: no `/`, `\`, NUL, or control characters. `.md` or `.txt` extension. NFC-normalized. Case-insensitive uniqueness per branch. Max 100 characters. This also prevents path traversal in ZIP export |
| Content rules | Valid UTF-8 only, max 1 MB, NUL bytes rejected, line endings normalized to LF |
| Markdown / XSS | Preview renders with raw HTML disabled. User content is never injected as HTML |
| SQL injection | Prisma parameterization. Raw queries use tagged `$queryRaw` with parameters only. No string concatenation |
| Rate limiting | Auth email delivery and password flows use Supabase Auth limits; API endpoints may add a looser global limit |
| Body limits | `express.json({ limit })` slightly above 1 MB. Multipart limits for uploads |
| Headers | `helmet` defaults. CORS disabled by default (same-origin, D12) |
| Logging | Structured logs with request IDs. Never log document content, passwords, or session tokens |
| Secrets | Environment variables only. `.env` is git-ignored. `.env.example` is committed |

---

## 12. Non-Functional Requirements Mapping

| NFR | How the architecture addresses it |
|---|---|
| NFR-1 Editor latency | Editing is entirely local in CodeMirror. The server is not in the keystroke path |
| NFR-2 Page loads | Indexed queries. Cursor pagination. Document lists read one snapshot's rows (at most 100) |
| NFR-3 Diff speed | Server-side line diff with hunk output, per-file cap, only changed paths diffed |
| NFR-4 Commit and branch speed | Branch creation is O(1). Commit cost is proportional to changed documents (blob dedup skips unchanged content) |
| NFR-5, NFR-6 Atomicity | Interactive transactions with row locking (§6.4) |
| NFR-7 Immutability and verifiability | Insert-only history, content hashes, hash-chained commits, optional DB triggers |
| NFR-8 Backups | PostgreSQL scheduled dumps and a documented restore procedure (ops task) |
| NFR-9 to NFR-13 Security | See §11 |
| NFR-14, NFR-15 Usability | Plain-language UI copy, a short guided first run, sensible defaults (no staging area) |
| NFR-16, NFR-17 Accessibility and responsive | shadcn/ui (Radix primitives) baseline, keyboard flows verified per feature |
| NFR-19 Limits | Enforced in services, covered by integration tests |
| NFR-20 Extensibility | Flat snapshot model with a clear path to tree objects. Blob store is format-agnostic. Collaboration would add sharing tables without touching the commit model |
| NFR-21 Observability | Request IDs, structured logs, consistent error envelope |
| NFR-22 Tested core | `vcs/` is pure and gets exhaustive unit tests (§13) |

---

## 13. Testing Strategy

| Level | Scope | Tooling (proposed, needs approval) |
|---|---|---|
| **Unit (highest priority)** | Everything in `server/src/vcs/`: hashing determinism, path rules, tree diff, line diff and hunks, merge-base (linear, branching, criss-cross), three-way merge (clean, conflicts, modify/delete, add/add), revert baseline logic | Vitest |
| **Integration** | API with a real PostgreSQL test database: auth guard, ownership isolation, commit/branch/merge/revert flows, stale-head and stale-merge handling, limits and validation errors, transaction rollback on injected failure | Vitest and Supertest |
| **Component** | Editor autosave states, commit dialog, diff renderer, conflict resolver | Vitest and React Testing Library |
| **End-to-end (later)** | Signup → project → document → commit → branch → conflicting merge → resolve → history | Playwright (final hardening task) |

**Test database:** a separate database (or schema) reset between test files, never the development database.

**Required invariants to test**

1. A committed blob's stored content always hashes to its recorded hash.
2. Committing then restoring produces the identical tree.
3. Merging a branch into itself or into an ancestor is a no-op or fast-forward, never a corrupt commit.
4. A failed merge or commit leaves branch heads and commits unchanged.
5. A user can never read or mutate another user's project through any endpoint.

---

## 14. Dependencies Requiring Approval

Nothing here is installed by this document. Each addition is proposed for the task that first needs it, with the exact install command given in that task. Versions are pinned at install time.

| Package | Where | Purpose |
|---|---|---|
| `express`, `cors` (only if cross-origin), `helmet`, `express-rate-limit` | server | HTTP server, headers, rate limiting |
| `prisma`, `@prisma/client` | server | ORM and migrations |
| `@supabase/supabase-js` | server and client | Supabase Auth and access-token validation |
| `zod` | server (optionally client) | Request validation |
| `pino` (and `pino-http`) | server | Structured logging |
| `diff` | server | Line diff for hunks |
| `node-diff3` | server | Three-way text merge |
| `archiver` (or equivalent) | server | ZIP export |
| `dotenv` | server | Env loading (or Node's `--env-file`) |
| `vitest`, `supertest` | server dev | Tests |
| `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query` | client | Core |
| `tailwindcss`, shadcn/ui and its dependencies | client | Styling and components |
| `@codemirror/*` packages | client | Editor |
| `react-markdown`, `remark-gfm` | client | Safe Markdown preview |
| `vitest`, `@testing-library/react`, `jsdom` | client dev | Component tests |

---

## 15. Environments and Operations

| Environment | Notes |
|---|---|
| **Development** | Vite dev server on one port proxying `/api` to Express on `4000`. Local PostgreSQL (installed or via Docker). `prisma migrate dev` |
| **Test** | Dedicated test database. `prisma migrate deploy` before the suite |
| **Production** | Static client build served by a reverse proxy that also forwards `/api` to the Node process. Managed PostgreSQL with daily backups. `prisma migrate deploy` in the release step. Graceful shutdown on `SIGTERM` |

A health endpoint (`GET /api/health`) will report process and database connectivity for deployment checks.

---

## 16. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Merge and conflict logic has subtle edge cases | Pure `vcs/` core built **first** and tested exhaustively before any UI depends on it |
| Snapshot storage grows with many commits | Blob deduplication means unchanged documents cost only a small entry row. Limits keep growth bounded (100 documents, 1 MB each) |
| Recursive history queries slow on large projects | Indexed parent links, keyset pagination, and the 1,000-commit design target. Materialized generation numbers are a known later optimization |
| Draft overwrites from two tabs | `baseUpdatedAt` check (`STALE_DRAFT`) |
| Library API drift (Supabase Auth, Prisma, CodeMirror, diff libraries) | Items marked **[verify]** are checked against current docs at the start of each task. Library calls are wrapped behind small modules (`lib/supabase.js`, `vcs/diff.js`, `vcs/merge.js`, `CodeEditor.jsx`) |
| Line-based diffs are noisy for prose | Acceptable for the MVP. Word-level highlighting inside changed lines is a contained later enhancement in the diff renderer |
| Non-technical users find VCS concepts confusing | Plain-language labels, helper text, no staging area, safe defaults (draft kept on branch switch, restore never rewrites history) |

---

## 17. Proposed Implementation Sequence

For planning only. Each task would be delivered and verified by you before the next begins. The order front-loads the highest-risk work.

| # | Task | Delivers |
|---|---|---|
| 1 | Project scaffolding and tooling | `client/` and `server/` skeletons, scripts, env handling, lint and format, health endpoint |
| 2 | Database schema | Prisma schema, migrations, app identity table |
| 3 | Authentication | Supabase Auth, verified-email ownership mapping, login, signup, reset, route guards |
| 4 | Projects | Projects CRUD (API and UI) with limits and ownership checks |
| 5 | **VCS core library** | `server/src/vcs/*` with comprehensive unit tests, no API yet |
| 6 | Documents and working copy | Files API, collapse rules, document list UI |
| 7 | Editor | CodeMirror editor, preview, autosave |
| 8 | Commits | Commit API and dialog, change summary |
| 9 | History | Log, commit detail, version viewer, per-document history |
| 10 | Diff | Diff API and viewer |
| 11 | Branches | Create, switch, delete, switch prompt |
| 12 | Merging | Preview, sessions, conflict resolution UI |
| 13 | Restore and revert | Restore from history, revert via merge engine |
| 14 | Export | Document download and project ZIP |
| 15 | Hardening | Accessibility pass, e2e tests, rate limits, backups documentation |

---

## 18. Out of Scope (Architecture Notes for Later)

The design leaves room for these without restructuring the version model:

- **Collaboration and sharing:** add membership tables and replace the single-owner check with a role check in `getOwnedProject`.
- **Pull-request-style review:** a new entity referencing source branch, target branch, and comments. Reuses merge preview and diff.
- **Folders:** swap flat snapshots for tree objects (§9.2 note).
- **More formats:** blobs are opaque text. A new format needs a path rule and a preview renderer.
- **Real-time co-editing:** would introduce a CRDT or operational-transform layer that produces working changes. History stays unchanged.
- **Tags and releases:** named, immutable pointers to commits.
