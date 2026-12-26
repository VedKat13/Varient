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

Document names are trimmed and must be 1-100 characters. Names are unique
within a project. Document content defaults to an empty string.
Document `PATCH` requests must include the `expectedUpdatedAt` value returned
by the latest read or write. The update is conditional on that version; a
stale version returns `409 VERSION_CONFLICT` with the latest document so the
client can resolve the conflict without silently overwriting another draft.

The document API's `content` field is stored as the mutable document draft.
Each document also has a `main` branch whose head points to an initial commit.
Commit rows hold full-content SHA-256 snapshots, author identity, message,
timestamp, and optional first/second parents. Commit snapshots are immutable;
editing a document draft does not change committed history.

`POST /documents/:documentId/commits` creates a commit from the persisted draft.
Send `{ "message": "...", "expectedUpdatedAt": "<document updatedAt>" }`;
`branchName` is optional and defaults to `main`. The endpoint returns the
commit, updated branch head, and document version. A stale document version
returns `409 VERSION_CONFLICT` and does not create a commit or move the head.

Run commit-engine unit tests with `node --test server/test/commit-engine.test.js`.

Successful create responses use `201 Created` and return `{ "project": ... }`
or `{ "document": ... }`; list responses return `{ "projects": [...] }` or
`{ "documents": [...] }`. Deletes return `204 No Content`. Errors return an
`error` object containing a stable `code` and a user-facing `message`.

Run the API tests with `npm test --workspace=@varient/server`.
