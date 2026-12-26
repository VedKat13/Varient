# Server API

The API is served under `/api/v1`. All project and document endpoints require a
valid Better Auth session cookie. Records belonging to another user are
returned as `404 Not Found`.

## Projects

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/projects` | Create a project (`name`, optional `description`) |
| `GET` | `/projects` | List the authenticated user's projects |
| `GET` | `/projects/:projectId` | View an owned project |
| `PATCH` | `/projects/:projectId` | Update its `name` and/or `description` |
| `DELETE` | `/projects/:projectId` | Delete an owned project and its documents |

Project names are trimmed and must be 1-100 characters. Project names are
unique per owner.

## Documents

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/projects/:projectId/documents` | Create a document (`name`, optional `content`) |
| `GET` | `/projects/:projectId/documents` | List documents in an owned project |
| `GET` | `/documents/:documentId` | View a document in an owned project |
| `PATCH` | `/documents/:documentId` | Update its `name` and/or `content` |
| `DELETE` | `/documents/:documentId` | Delete a document in an owned project |
| `GET` | `/documents/:documentId/commits` | List commit metadata for the document |
| `GET` | `/documents/:documentId/commits/:commitId` | Inspect a full commit snapshot |
| `POST` | `/documents/:documentId/commits/:commitId/restore` | Restore a snapshot as a new commit |
| `GET` | `/documents/:documentId/compare?fromCommitId=…&toCommitId=…` | Compare two owned snapshots |
| `GET` | `/documents/:documentId/branches` | List the document's branches and head metadata |
| `POST` | `/documents/:documentId/branches` | Create a branch from a commit in the document |
| `GET` | `/documents/:documentId/branches/:branchName` | Read a branch's editable draft |
| `PATCH` | `/documents/:documentId/branches/:branchName` | Update a branch draft with optimistic concurrency |
| `POST` | `/documents/:documentId/merge-preview` | Preview a three-way merge between two branch heads |
| `POST` | `/documents/:documentId/merges` | Create a resolved two-parent merge commit |

Document names are trimmed and must be 1-100 characters. Names are unique
within a project. Document content defaults to an empty string.
Document `PATCH` requests must include the `expectedUpdatedAt` value returned
by the latest read or write. The update is conditional on that version; a
stale version returns `409 VERSION_CONFLICT` with the latest document so the
client can resolve the conflict without silently overwriting another draft.

The document API's `content` field remains the mutable `main` branch draft.
Each document also has a `main` branch whose head points to an initial commit.
Commit rows hold full-content SHA-256 snapshots, author identity, message,
timestamp, and optional first/second parents. Commit snapshots are immutable;
editing a branch draft does not change committed history. The `main` draft is
kept in sync with the document-level content field for compatibility.

`POST /documents/:documentId/branches` accepts `{ "name": "...",
"fromBranchName": "...", "fromCommitId": "..." }`. The selected commit must
be reachable from the selected source branch's head and belong to that
document. This includes inherited commits in the branch's shared history. A
new branch points its head directly at the selected immutable commit and seeds
its editable draft from that snapshot; it does not add or rewrite commits.
Later commits on the new branch use the selected commit as their first parent.
`GET /branches` returns the current head and the recorded starting
commit/branch for each branch.
`GET /branches/:branchName` returns the branch draft and its `updatedAt`.
`PATCH /branches/:branchName` accepts `{ "content": "...",
"expectedUpdatedAt": "<branch updatedAt>" }`; a stale version returns
`409 VERSION_CONFLICT` with the latest branch draft.

`POST /documents/:documentId/commits` creates a commit from the selected
branch's persisted draft. Send `{ "message": "...", "expectedUpdatedAt":
"<branch updatedAt>", "branchName": "main" }`; `branchName` defaults to
`main`. The endpoint returns the commit, updated branch head, and branch
version. A stale draft or head returns a conflict and does not move any branch
head. Restores also take `branchName` and the selected branch's version token.
Commits and restores only advance the requested branch.

Commit history lists message, author, timestamp, hash, branch, and parent IDs.
Snapshot inspection returns the immutable full content. Restore requests use
the selected branch's `expectedUpdatedAt` concurrency token and create a new
commit whose first parent is the current branch head; they never alter the
inspected commit. Send `{ "expectedUpdatedAt": "<branch updatedAt>",
"branchName": "main" }` to the restore endpoint.

The compare endpoint returns line-oriented jsdiff parts with `added` and
`removed` flags, plus added/removed line counts. Both commit IDs must belong to
the requested document; they may belong to different branches.

Merge preview accepts `{ "sourceBranchName": "feature", "targetBranchName":
"main" }`. It returns common base commit IDs, an automatic merged `content`
when there are no conflicts, or ordered stable/conflict regions otherwise.
Conflict regions contain `base`, `ours` (target), and `theirs` (source) lines.
Unrelated histories use an empty base. Competing edits to the same or touching
lines are reported as conflicts; documents over 1 MB, over 40,000 lines, or
whose diff exceeds the bounded edit/time budget are not auto-merged.

To complete a merge, send the preview's source/target head IDs and target
`updatedAt`, along with the merge `message` and final `content`. The server
revalidates both heads and the target draft inside a transaction, then creates
an immutable snapshot whose first parent is the target head and second parent
is the source head. Only the target branch head and draft advance. The target
draft must match its committed head before merging; commit it first if it is
dirty. Stale heads or drafts return `409 MERGE_HEAD_CONFLICT` or
`409 MERGE_TARGET_DIRTY`. An already-included source returns
`409 MERGE_ALREADY_UP_TO_DATE`. Merge previews are not persisted; after
refresh, request a new preview before resolving or completing a merge.

Run commit-engine unit tests with `node --test server/test/commit-engine.test.js`.

Successful create responses use `201 Created` and return `{ "project": ... }`
or `{ "document": ... }`; list responses return `{ "projects": [...] }` or
`{ "documents": [...] }`. Deletes return `204 No Content`. Errors return an
`error` object containing a stable `code` and a user-facing `message`.

Run the API tests with `npm test --workspace=@varient/server`.
