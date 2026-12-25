# Varient — Database Design

| | |
|---|---|
| **Status** | Draft for review (builds on `ARCHITECTURE.md` and the MVP PRD) |
| **Database** | PostgreSQL 14+ (validated on 16), no extensions required |
| **Access layer** | Prisma (JavaScript client) plus raw SQL for what Prisma cannot express |
| **Deliverables** | This document, `database/er-diagram.svg` / `.png`, `database/schema.reference.sql`, `database/schema.reference.test.sql` |

> **Validation status:** `schema.reference.sql` was applied to a real PostgreSQL 16 instance and exercised by `schema.reference.test.sql`: **85 checks, 0 failures** (constraints, triggers, composite foreign keys, merge DAG queries, cascade deletes). Section 14 lists what is and is not covered. This is a design artifact. The Prisma schema and migrations (a later task) become the source of truth.

---

## 1. Purpose, Scope, and Relationship to Approved Docs

This document defines the complete relational schema for Varient: authentication, workspaces and memberships, projects, documents, branches, immutable versions (commits) with merge parent references, working copies, merge sessions, and activity logs.

### 1.1 Changes this design makes to `ARCHITECTURE.md`

Your prompt asks for workspaces, memberships, documents, and activity logs. `ARCHITECTURE.md` (approved earlier) had single-owner projects and no document table. The design below reconciles the two. **Nothing in `ARCHITECTURE.md` has been edited.** If you approve this design, I will list the exact edits as a follow-up.

| # | Change | Was (`ARCHITECTURE.md`) | Now | Why |
|---|---|---|---|---|
| C1 | **Workspaces and memberships** added above projects | `projects.ownerId`, single owner (§6.3, §18 "out of scope") | `projects.workspace_id`; access via `workspace_members`. Every user gets a **personal workspace** at signup | MVP behaviour is unchanged (one user, one workspace) while collaboration needs no later migration |
| C2 | **`documents` table** | Paths only inside `CommitEntry` | Stable document identity per `(project, path)`; `document_versions` replaces `CommitEntry`; `commit_changes` keyed by `document_id` | Gives documents a first-class row, compact snapshots, per-document history by ID |
| C3 | **Drafts are per branch and per user** | Per branch (D5) | `working_changes` PK `(branch_id, user_id, path)` | With memberships, members must not overwrite each other's drafts |
| C4 | **Commit kind and revert link** | Not stored | `commits.kind` (`COMMIT`/`MERGE`/`REVERT`) and `reverts_commit_id` | History UI and audit. Commit hash serialization (§9.3) gains `kind:` and `reverts:` lines |
| C5 | **Merge session shape** | `mergedContent`, `resolvedContent`, `resolvedDeleted` | `result_content` / `result_deleted`; `result_commit_id`, `finished_at`; `merge_files` rows are deleted when a session finishes | One result representation, bounded storage |
| C6 | **IDs** | `cuid()` | `uuid` (native Postgres type). Better Auth tables keep its `text` IDs | Compact, no extension needed |
| C7 | **Immutability enforced in the database** | Optional hardening | Triggers on all history tables (§9) | Required for the "immutable versions" guarantee |
| C8 | **Name uniqueness** | Per-branch document paths, per-owner project names | Document paths unique **per project**, case-insensitive; project names unique **per workspace**; branch names unique per project, case-insensitive | Simpler merges (no case collisions across branches) |
| C9 | **User deletion policy** | Not defined | Users who authored commits are **anonymised, never hard-deleted** (`commits.author_id` is `RESTRICT`) | Preserves history integrity and commit hashes |

Unchanged from `ARCHITECTURE.md`: flat documents (D1), snapshot commits (D3), content-addressed blobs deduplicated per project (D4), branch-from-tip (D6), line-based three-way merge (D7), renames as delete plus add (D8), LF normalization (D10).

---

## 2. Conventions

| Topic | Convention |
|---|---|
| Table and column names | `snake_case`, plural table names. Prisma models are `PascalCase` with `@@map` / `@map` |
| Primary keys | `uuid` with `gen_random_uuid()` (Prisma `@default(uuid())`). Exceptions: Better Auth tables (`text`), and natural composite keys on link and snapshot tables |
| Timestamps | `timestamptz`, always UTC. `created_at` / `updated_at` on mutable tables. Prisma `@updatedAt` maintains `updated_at` |
| Enums | Native PostgreSQL enums (mapped to Prisma `enum`) for small, stable sets. Open-ended sets (`activity_logs.action`) use `text` plus a format `CHECK` |
| Same-project integrity | Every child row in the version-control area carries `project_id`, and foreign keys are **composite** `(project_id, x_id)`, referencing a `UNIQUE (project_id, id)` on the parent. A row can never point at another project's commit, blob, document, or branch |
| Deletion | Hard deletes only. Deleting a project or workspace cascades (§9.2). No soft-delete columns in the MVP |
| Limits | Size and shape limits that protect integrity are `CHECK`s (1 MB content, name formats). Count limits (50 projects per user, 100 documents per project) are enforced in services |
| Content | Text only (UTF-8, LF line endings). PostgreSQL `text` cannot hold NUL bytes, which matches the validation rules |
| Hashes | SHA-256, lowercase hex, 64 characters. Blob hashes are verified by the database itself |

---

## 3. Entity-Relationship Diagram

Rendered files: [`database/er-diagram.svg`](database/er-diagram.svg) (scalable) and [`database/er-diagram.png`](database/er-diagram.png). Audit foreign keys to `users` (`created_by_id`, `invited_by_id`, `created_by_id` on branches, projects, sessions) are omitted from the picture for readability; they are listed in §5.

Below is the same model as Mermaid (renders on GitHub and in VS Code with a Mermaid extension). It shows keys only.

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o{ accounts : has
    users ||--o{ workspace_members : "member of"
    users |o--o| workspaces : "personal workspace"
    users ||--o{ commits : authors
    users ||--o{ working_changes : drafts
    users |o--o{ activity_logs : acts

    workspaces ||--o{ workspace_members : has
    workspaces ||--o{ projects : contains
    workspaces ||--o{ activity_logs : records
    projects |o--o{ activity_logs : "subject of"

    projects ||--o{ blobs : stores
    projects ||--o{ documents : registers
    projects ||--o{ commits : has
    projects ||--o{ branches : has

    commits ||--o{ commit_parents : "child (commit_id)"
    commits ||--o{ commit_parents : "parent (parent_id)"
    commits |o--o{ commits : reverts
    commits ||--o{ document_versions : snapshot
    documents ||--o{ document_versions : versions
    blobs ||--o{ document_versions : content
    commits ||--o{ commit_changes : changed
    documents ||--o{ commit_changes : changed
    blobs |o--o{ commit_changes : "old / new"
    commits |o--o{ branches : head

    branches ||--o{ working_changes : drafts
    branches ||--o{ merge_sessions : "target / source"
    commits |o--o{ merge_sessions : "base, heads, revert, result"
    merge_sessions ||--o{ merge_files : has
    documents ||--o{ merge_files : "per document"
    blobs |o--o{ merge_files : "base / ours / theirs"

    users {
        text id PK
        text email UK
    }
    sessions {
        text id PK
        text user_id FK
    }
    accounts {
        text id PK
        text user_id FK
    }
    verifications {
        text id PK
        text identifier
    }
    workspaces {
        uuid id PK
        text slug UK
        text personal_owner_id FK
    }
    workspace_members {
        uuid workspace_id PK
        text user_id PK
        text role
    }
    projects {
        uuid id PK
        uuid workspace_id FK
        text name
    }
    blobs {
        uuid project_id PK
        text hash PK
    }
    documents {
        uuid id PK
        uuid project_id FK
        text path UK
    }
    commits {
        uuid id PK
        uuid project_id FK
        text hash UK
        text author_id FK
    }
    commit_parents {
        uuid commit_id PK
        uuid parent_id PK
        smallint position
    }
    document_versions {
        uuid commit_id PK
        uuid document_id PK
        text blob_hash FK
    }
    commit_changes {
        uuid commit_id PK
        uuid document_id PK
        text kind
    }
    branches {
        uuid id PK
        uuid project_id FK
        text name UK
        uuid head_commit_id FK
    }
    working_changes {
        uuid branch_id PK
        text user_id PK
        text path PK
    }
    merge_sessions {
        uuid id PK
        uuid target_branch_id FK
        uuid source_branch_id FK
        text status
    }
    merge_files {
        uuid session_id PK
        uuid document_id PK
        text state
    }
    activity_logs {
        uuid id PK
        uuid workspace_id FK
        text action
    }
```

---

## 4. Table Reference

### 4.1 Authentication (Better Auth)

| Table | Purpose | Notes |
|---|---|---|
| `users` | Accounts | Email unique. Never hard-deleted once the user has authored a commit (C9) |
| `sessions` | Login sessions | `token` unique. Indexed by `user_id` and `expires_at` (cleanup) |
| `accounts` | Credential and provider links, including the hashed password | `(provider_id, account_id)` unique |
| `verifications` | Email verification and reset tokens | Indexed by `identifier` |

These four tables are generated by the Better Auth CLI. The generated schema wins over the shape written here; our tables only depend on `users.id` (`text`). **[verify]** the generated model names and fields when the auth task starts. If they differ from the defaults, only `@@map`/`@map` details change.

### 4.2 Workspaces, memberships, projects

| Table | Purpose | Key rules |
|---|---|---|
| `workspaces` | Tenant boundary. Owns projects and membership | `slug` unique and lowercase by `CHECK`. `type` is `PERSONAL` or `TEAM`. `personal_owner_id` is set only for personal workspaces and is `UNIQUE`, so a user has at most one. A `CHECK` ties `type` and `personal_owner_id` together |
| `workspace_members` | Who belongs to a workspace and with what role (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`) | PK `(workspace_id, user_id)`. A deferred trigger guarantees every workspace always has at least one `OWNER` |
| `projects` | The version-controlled repository | Name unique per workspace, case-insensitive. All version-control tables hang off `projects` |

### 4.3 Content and immutable versions

| Table | Purpose | Key rules |
|---|---|---|
| `blobs` | Content of one document version, addressed by SHA-256, deduplicated per project | PK `(project_id, hash)`. `CHECK`s: hash equals `sha256(content)`, `size = octet_length(content)`, size at most 1 MB. **The database rejects a blob whose hash does not match its content** |
| `documents` | Stable identity of a path within a project | Path format enforced by `is_valid_document_path()`. Unique per project, case-insensitive. `kind` must match the extension. Path is immutable (rename = new document, D8) |
| `commits` | An immutable project-level version | `hash` unique per project. `kind`, `message` (1–500 chars), `author_id` (`RESTRICT`), `reverts_commit_id` (required iff `kind = 'REVERT'`). `created_at` is set by the application because it is part of the hash |
| `commit_parents` | **Merge and parent references** | One row per parent. `position` 0 = first parent (branch merged *into*), 1 = second parent (branch merged *from*). Root commit has none; a merge commit has two. Same-project guaranteed by composite FKs |
| `document_versions` | The snapshot: which blob each document had at each commit | PK `(commit_id, document_id)`. One row per document present in a commit. Unchanged documents reuse the same `blob_hash`, so storage grows with changes, not with commit count |
| `commit_changes` | What a commit changed relative to its **first** parent | `kind` `ADDED`/`MODIFIED`/`DELETED`, with `CHECK`s tying `kind` to which blob hashes are present. Powers commit summaries and per-document history without recomputing diffs |

### 4.4 Branches, working copy, merge sessions

| Table | Purpose | Key rules |
|---|---|---|
| `branches` | A movable pointer to a commit | `head_commit_id` is null until the first commit. Name format `CHECK`, unique per project (case-insensitive). **Exactly one default branch per project** via a partial unique index. The only mutable pointer into history |
| `working_changes` | Uncommitted drafts: an overlay on the branch head | PK `(branch_id, user_id, path)`. `kind` `ADDED`/`MODIFIED`/`DELETED`. `content` is null iff `DELETED`. At most 1 MB |
| `merge_sessions` | Persisted state of an in-progress merge or revert | `kind` `MERGE`/`REVERT`, `status`, target and source branches, the merge base, the head commits seen at start, and `result_commit_id` once completed. **At most one `IN_PROGRESS` session per target branch** (partial unique index) |
| `merge_files` | Per-document state inside a session | `state` `CLEAN`/`CONFLICT`/`RESOLVED`; base, ours, and theirs blob references; `conflict_regions` (JSON); result as `result_content` or `result_deleted`. A `CHECK` forbids a `CONFLICT` row from having a result and requires every other row to have exactly one. Rows are deleted when the session finishes |

### 4.5 Audit

| Table | Purpose | Key rules |
|---|---|---|
| `activity_logs` | Append-only audit trail of meaningful events | Always belongs to a workspace. `project_id` and `actor_id` become `NULL` if the project or user is removed, so the trail survives. `entity_type` and `entity_id` form a deliberately **non-FK** polymorphic reference so entries remain after the entity is deleted |

---

## 5. Foreign Keys

**Deletion model.** Every foreign key into *immutable content* (`commits`, `blobs`, `documents`) is `ON DELETE CASCADE`. This is deliberate. A `NO ACTION` or `RESTRICT` key makes a project-level cascade fail, because PostgreSQL checks it while the parent table is being emptied, before the child table is (this was found by the tests and fixed). Safety comes from the immutability triggers (§9), not from the keys: those rows cannot be deleted at all unless the transaction explicitly opts in, and only project and workspace deletion opt in.

| Child (columns) | → Parent | On delete | Notes |
|---|---|---|---|
| `sessions.user_id` | `users` | CASCADE | |
| `accounts.user_id` | `users` | CASCADE | |
| `workspaces.personal_owner_id` | `users` | CASCADE | Personal workspace follows its user |
| `workspaces.created_by_id` | `users` | SET NULL | Audit only |
| `workspace_members.workspace_id` | `workspaces` | CASCADE | |
| `workspace_members.user_id` | `users` | CASCADE | |
| `workspace_members.invited_by_id` | `users` | SET NULL | Audit only |
| `projects.workspace_id` | `workspaces` | CASCADE | |
| `projects.created_by_id` | `users` | SET NULL | Audit only |
| `blobs.project_id` | `projects` | CASCADE | |
| `documents.project_id` | `projects` | CASCADE | |
| `commits.project_id` | `projects` | CASCADE | |
| `commits.author_id` | `users` | **RESTRICT** | Authors are anonymised, not deleted (C9) |
| `commits (project_id, reverts_commit_id)` | `commits (project_id, id)` | CASCADE | Optional. Self-reference |
| `commit_parents (project_id, commit_id)` | `commits` | CASCADE | **Child side of a parent link** |
| `commit_parents (project_id, parent_id)` | `commits` | CASCADE | **Parent side of a parent link.** Same-project guaranteed |
| `document_versions (project_id, commit_id)` | `commits` | CASCADE | |
| `document_versions (project_id, document_id)` | `documents (project_id, id)` | CASCADE | |
| `document_versions (project_id, blob_hash)` | `blobs (project_id, hash)` | CASCADE | |
| `commit_changes (project_id, commit_id)` | `commits` | CASCADE | |
| `commit_changes (project_id, document_id)` | `documents` | CASCADE | |
| `commit_changes (project_id, old_blob_hash / new_blob_hash)` | `blobs` | CASCADE | Optional, depending on `kind` |
| `branches.project_id` | `projects` | CASCADE | |
| `branches (project_id, head_commit_id)` | `commits` | CASCADE | Optional (null before first commit) |
| `branches.created_by_id` | `users` | SET NULL | Audit only |
| `working_changes (project_id, branch_id)` | `branches (project_id, id)` | CASCADE | Deleting a branch discards its drafts |
| `working_changes.user_id` | `users` | CASCADE | |
| `merge_sessions.project_id` | `projects` | CASCADE | |
| `merge_sessions (project_id, target_branch_id)` | `branches` | CASCADE | |
| `merge_sessions (project_id, source_branch_id)` | `branches` | CASCADE | Optional (null for reverts) |
| `merge_sessions (project_id, revert_commit_id / base_commit_id / target_head_id / source_head_id / result_commit_id)` | `commits` | CASCADE | Each optional |
| `merge_sessions.created_by_id` | `users` | SET NULL | |
| `merge_files (project_id, session_id)` | `merge_sessions (project_id, id)` | CASCADE | |
| `merge_files (project_id, document_id)` | `documents` | CASCADE | |
| `merge_files (project_id, base / ours / theirs _blob_hash)` | `blobs` | CASCADE | Each optional |
| `activity_logs.workspace_id` | `workspaces` | CASCADE | |
| `activity_logs.project_id` | `projects` | **SET NULL** | The trail outlives the project |
| `activity_logs.actor_id` | `users` | **SET NULL** | The trail outlives the user |

**Composite foreign keys.** Rows marked `(project_id, …)` reference a `UNIQUE (project_id, id)` (or `(project_id, hash)`) on the parent. In PostgreSQL's default `MATCH SIMPLE`, a composite key with a null column is not checked, so optional references (null head commit, null old blob) work as expected while `project_id` stays mandatory.

---

## 6. Unique Constraints

| Constraint | Table | Enforces |
|---|---|---|
| `users.email` | `users` | One account per email |
| `sessions.token` | `sessions` | Session token uniqueness |
| `(provider_id, account_id)` | `accounts` | One link per provider identity |
| `workspaces.slug` (lowercase by `CHECK`) | `workspaces` | Unique workspace URLs |
| `workspaces.personal_owner_id` | `workspaces` | At most one personal workspace per user |
| `(workspace_id, user_id)` (PK) | `workspace_members` | One membership per user per workspace |
| `(workspace_id, lower(name))` | `projects` | Project names unique per workspace, case-insensitive (PRD FR-2.4) |
| `(project_id, hash)` (PK) | `blobs` | Per-project content deduplication |
| `(project_id, id)` | `documents`, `commits`, `branches`, `merge_sessions` | Targets for composite foreign keys |
| `(project_id, lower(path))` | `documents` | One document per path per project, case-insensitive |
| `(project_id, hash)` | `commits` | Unique commit hash within a project |
| `(commit_id, parent_id)` (PK) and `(commit_id, position)` | `commit_parents` | No duplicate parent, and parent positions 0 and 1 used at most once |
| `(commit_id, document_id)` (PK) | `document_versions`, `commit_changes` | One version and one change per document per commit |
| `(project_id, lower(name))` | `branches` | Branch names unique per project, case-insensitive |
| `(project_id) WHERE is_default` (partial) | `branches` | **Exactly one default branch** per project |
| `(branch_id, user_id, path)` (PK) | `working_changes` | One draft per branch, user, and path |
| `(target_branch_id) WHERE status = 'IN_PROGRESS'` (partial) | `merge_sessions` | **One active merge or revert session per target branch** |
| `(session_id, document_id)` (PK) | `merge_files` | One row per document per session |

---

## 7. Indexes

PostgreSQL does not index foreign key columns automatically. Every foreign key that is used for lookups or cascades has a supporting index, either through a primary key prefix or an explicit one.

| Index | Table | Serves |
|---|---|---|
| `sessions (user_id)`, `(expires_at)` | `sessions` | Sign-out-everywhere, expired-session cleanup |
| `accounts (user_id)` | `accounts` | Account lookup |
| `verifications (identifier)` | `verifications` | Token lookup |
| `workspace_members (user_id)` | `workspace_members` | **"My workspaces"** and every authorization check (`WHERE user_id = $1`). The PK covers the opposite direction |
| `projects (workspace_id, created_at DESC)` | `projects` | Project list for a workspace |
| `commits (project_id, created_at DESC, id DESC)` | `commits` | **History** with keyset pagination (PRD FR-6.1, FR-6.4) |
| `commits (author_id)` | `commits` | Author lookup, `RESTRICT` check |
| `commits (project_id, reverts_commit_id) WHERE NOT NULL` | `commits` | "Was this commit reverted?" |
| `commit_parents (project_id, parent_id)` | `commit_parents` | **Children of a commit** (descendant walks, branch ahead/behind). The PK `(commit_id, parent_id)` serves the **ancestor** walk |
| `document_versions (project_id, document_id)` | `document_versions` | A document across commits |
| `document_versions (project_id, blob_hash)` | `document_versions` | Blob reference counting and garbage collection, cascade support |
| `commit_changes (project_id, document_id, commit_id)` | `commit_changes` | **Per-document history** (PRD FR-6.2) |
| `commit_changes (project_id, old_blob_hash)` / `(…new_blob_hash)` partial | `commit_changes` | Blob usage, cascade support |
| `branches (project_id, head_commit_id) WHERE NOT NULL` | `branches` | "Which branches point at this commit?" (branch deletion warning) |
| `working_changes (project_id)`, `(user_id)` | `working_changes` | Project cascade, user cascade. The PK prefix `branch_id` serves the main lookup |
| `merge_sessions (project_id, created_at DESC)` | `merge_sessions` | Session listing |
| `merge_sessions (source_branch_id) WHERE NOT NULL` | `merge_sessions` | Cascade and "is this branch mid-merge?" |
| `merge_files (project_id, document_id)` | `merge_files` | Cascade support |
| `activity_logs (workspace_id, created_at DESC, id DESC)` | `activity_logs` | **Workspace activity feed** (keyset pagination) |
| `activity_logs (project_id, created_at DESC, id DESC) WHERE NOT NULL` | `activity_logs` | Project activity feed |
| `activity_logs (actor_id, created_at DESC) WHERE NOT NULL` | `activity_logs` | "What did this user do?" |
| `activity_logs (entity_type, entity_id)` | `activity_logs` | History of one entity |

Indexes deliberately **not** created: a GIN index on `activity_logs.metadata` and full-text indexes on `blobs.content`. Both can be added later without schema changes (search is a Could in the PRD).

---

## 8. Check Constraints and Triggers

### 8.1 Check constraints

| Table | Rule |
|---|---|
| `workspaces` | Slug matches `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$` (3–40 chars). `type = 'PERSONAL'` iff `personal_owner_id IS NOT NULL`. Name 1–100 chars |
| `projects` | Name 1–100 chars, description at most 1000 |
| `blobs` | `hash` is 64 lowercase hex **and equals `sha256(content)`**. `size = octet_length(content)` and at most 1,048,576 |
| `documents` | `is_valid_document_path(path)`: 4–100 chars, trimmed, no `/`, `\`, or control characters, no leading dot, extension `.md` or `.txt`. `kind` matches the extension |
| `commits` | Hash is 64 hex. Message is 1–500 chars after trimming. `reverts_commit_id` is set iff `kind = 'REVERT'` |
| `commit_parents` | `position IN (0, 1)`. A commit is never its own parent |
| `commit_changes` | `ADDED` has only a new hash. `DELETED` has only an old hash. `MODIFIED` has both, and they differ |
| `branches` | Name matches `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` (URL-safe, no leading dot or dash) |
| `working_changes` | Valid path. Content is null iff `DELETED`. At most 1 MB |
| `merge_sessions` | `MERGE` requires a source branch different from the target and no revert commit. `REVERT` requires a revert commit and no source. `finished_at` is set iff status is not `IN_PROGRESS`. `result_commit_id` only when `COMPLETED` |
| `merge_files` | `CONFLICT` has no result. Every other state has exactly one of `result_content` or `result_deleted`. Content at most 1 MB |
| `activity_logs` | `action` matches `domain.verb` (e.g. `commit.created`). `metadata` is a JSON object |

### 8.2 Triggers

| Trigger | On | Purpose |
|---|---|---|
| `workspaces_owner_guard` (deferred constraint trigger) | `workspaces` INSERT | A new workspace must have an `OWNER` member by commit time |
| `workspace_members_owner_guard` (deferred constraint trigger) | `workspace_members` UPDATE, DELETE | The last `OWNER` cannot be removed or demoted. Skipped when the workspace itself is being deleted |
| `*_immutable` (`forbid_history_mutation`) | `blobs`, `documents`, `commits`, `commit_parents`, `document_versions`, `commit_changes` — BEFORE UPDATE, DELETE | History is insert-only. DELETE is allowed only inside an opted-in transaction (§9.2) |
| `activity_logs_append_only` (`activity_logs_guard`) | `activity_logs` — BEFORE UPDATE, DELETE | Append-only. The only permitted UPDATE is the foreign-key `SET NULL` on `project_id` / `actor_id`. DELETE needs the same opt-in |

---

## 9. Versions, Merge Parent References, and Immutability

### 9.1 How versions and merges are modelled

A **commit** is the immutable project-level version. Its content is the set of `document_versions` rows for that commit. Its **ancestry** is the set of `commit_parents` rows where it is the `commit_id`.

```
c1 ── c2 ───────────┐              commit_parents
 │      (main)       ├─ c4 (MERGE)    c2 → c1   position 0
 └── c3 ────────────┘                 c3 → c1   position 0
      (draft-2)                       c4 → c2   position 0   (target branch, merged INTO)
                                      c4 → c3   position 1   (source branch, merged FROM)
```

| Commit shape | `kind` | Parent rows |
|---|---|---|
| First commit | `COMMIT` | none |
| Normal commit | `COMMIT` | one, position 0 |
| Merge commit | `MERGE` | two: position 0 = target head, position 1 = source head |
| Revert commit | `REVERT` | one, position 0. `reverts_commit_id` points at the reverted commit |
| Fast-forward merge | no commit | The branch pointer moves to the source head. No rows are written |

Rules guaranteed by the schema: at most two parents; positions are unique per commit; a commit cannot be its own parent; parent and child are always in the same project (composite foreign keys). A *cycle* cannot be created through normal operation because commit rows are immutable and a parent must exist before its child is inserted (the application inserts parents first). Cycle prevention is not separately enforced by a constraint.

**The first parent is special.** `commit_changes` is always computed against the first parent. For a merge commit it therefore lists what the merge brought into the target. The merged branch's own commits keep their own change rows.

### 9.2 Immutability and deletion

| Table | Mutable? | How |
|---|---|---|
| `blobs`, `documents`, `commits`, `commit_parents`, `document_versions`, `commit_changes` | **No** | Triggers reject every UPDATE. DELETE rejected unless opted in |
| `activity_logs` | **No** (append-only) | Triggers. Only the FK `SET NULL` update is allowed |
| `branches` | Yes | `head_commit_id` moves on commit, merge, fast-forward |
| `working_changes`, `merge_sessions`, `merge_files` | Yes | Working state |
| `users`, `workspaces`, `workspace_members`, `projects` | Yes | Ordinary entities |

**Opt-in delete.** Only deleting a project or workspace may remove history. The service sets a transaction-local flag first:

```js
// server/src/modules/projects/projects.repository.js  (illustrative)
await prisma.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('varient.allow_history_delete', 'on', true)`;
  await tx.project.delete({ where: { id: projectId } });
});
```

`set_config(..., true)` is transaction-local, so the permission disappears at commit or rollback and cannot leak to other requests on a pooled connection. Without the flag, `DELETE FROM projects` fails with SQLSTATE `23001`. `TRUNCATE` does not fire row triggers and is therefore available to the test suite and to administrators.

**Users.** `commits.author_id` is `RESTRICT`. A user who has authored a commit is **anonymised** (name and email overwritten, sessions and accounts removed), never deleted. A user with no commits can be deleted, which cascades to their personal workspace and drafts. The account-deletion feature is a later task.

**Orphan blobs.** Under normal operation none exist, because blobs are inserted in the same transaction as the commit that references them. A maintenance query (blobs referenced by no `document_versions`, `commit_changes`, or `merge_files` row) can confirm this. Blobs are insert-only, so any future cleanup would be a maintenance job that opts in to deletion. Out of scope for the MVP.

### 9.3 Queries the schema is built for

All four use only the indexes in §7. Parameters are bound, never concatenated.

**History reachable from a branch head** (ancestors, newest first, keyset pagination):

```sql
WITH RECURSIVE reachable(id) AS (
  SELECT $1::uuid                                     -- branch head commit id
  UNION
  SELECT cp.parent_id
  FROM commit_parents cp
  JOIN reachable r ON cp.commit_id = r.id
)
SELECT c.*
FROM commits c
JOIN reachable r ON r.id = c.id
WHERE (c.created_at, c.id) < ($2::timestamptz, $3::uuid)   -- cursor
ORDER BY c.created_at DESC, c.id DESC
LIMIT $4;
```

**Common ancestors of two heads** (input to the pure `vcs/mergeBase.js`, which picks the best one):

```sql
WITH RECURSIVE a(id) AS (
  SELECT $1::uuid UNION SELECT cp.parent_id FROM commit_parents cp JOIN a ON cp.commit_id = a.id
), b(id) AS (
  SELECT $2::uuid UNION SELECT cp.parent_id FROM commit_parents cp JOIN b ON cp.commit_id = b.id
)
SELECT a.id FROM a JOIN b USING (id);
```

**Document tree at a commit** (what the commit contains):

```sql
SELECT d.path, dv.blob_hash
FROM document_versions dv
JOIN documents d ON d.project_id = dv.project_id AND d.id = dv.document_id
WHERE dv.project_id = $1 AND dv.commit_id = $2
ORDER BY d.path;
```

**History of one document** along a branch:

```sql
WITH RECURSIVE reachable(id) AS ( /* as above */ )
SELECT c.*, ch.kind
FROM commit_changes ch
JOIN reachable r ON r.id = ch.commit_id
JOIN commits c   ON c.project_id = ch.project_id AND c.id = ch.commit_id
WHERE ch.project_id = $2 AND ch.document_id = $3
ORDER BY c.created_at DESC, c.id DESC
LIMIT $4;
```

Ahead and behind counts between two branches are the same recursive pattern: commits reachable from A but not from B, and the reverse. These recursive queries are bounded by the PRD target of about 1,000 commits per project. Materialized generation numbers are the known optimization if that grows.

---

## 10. Workspaces, Memberships, and Authorization

### 10.1 Model

- Every project belongs to exactly one workspace. Access to a project means membership in its workspace.
- **Personal workspace:** created for every user at signup (`type = 'PERSONAL'`, `personal_owner_id = user.id`, one `OWNER` member). The MVP user experience is therefore single-user with no extra concepts. A personal workspace never gets additional members (a service rule).
- **Team workspaces** (`type = 'TEAM'`) and invitations are post-MVP features, but the tables already support them. There is no invitation table yet. Sharing by email is a later task.
- Creating a user and their personal workspace happens in one transaction (a Better Auth signup hook, **[verify]** the hook mechanism in the auth task), so no user ever exists without a workspace.

### 10.2 Roles (design intent, enforced in services)

| Capability | OWNER | ADMIN | EDITOR | VIEWER |
|---|:-:|:-:|:-:|:-:|
| View projects, documents, history, diffs | ✓ | ✓ | ✓ | ✓ |
| Edit drafts, commit, create/delete branches, merge, restore, revert | ✓ | ✓ | ✓ | |
| Export | ✓ | ✓ | ✓ | ✓ |
| Create and rename projects | ✓ | ✓ | | |
| Delete a project | ✓ | | | |
| Add/remove members and change roles (ADMIN cannot touch OWNERs) | ✓ | ✓ | | |
| View the workspace activity feed | ✓ | ✓ | | |
| Rename or delete the workspace, transfer ownership | ✓ | | | |

The database stores only the role. Permission checks live in a single `requireRole(workspaceRole, action)` helper in the service layer, so rules change in one place. **Row-level security is not used in the MVP**: it complicates pooled Prisma connections. It remains an option as defense in depth.

### 10.3 The standard access query

Every project-scoped request begins with one query that proves membership and returns the role. It is served by `workspace_members (user_id)`:

```sql
SELECT p.id, p.workspace_id, m.role
FROM projects p
JOIN workspace_members m
  ON m.workspace_id = p.workspace_id AND m.user_id = $1
WHERE p.id = $2;
```

No row means `404 NOT_FOUND`, whether the project does not exist or belongs to someone else (`ARCHITECTURE.md` §6.3).

---

## 11. Activity Log

Purpose: an audit trail of meaningful, durable events, readable by workspace admins and by project members. Not a debugging log (that is the structured server log).

### 11.1 Row shape

| Column | Meaning |
|---|---|
| `workspace_id` | Always set. The feed boundary |
| `project_id` | Set when the event concerns a project. Becomes `NULL` if the project is deleted |
| `actor_id` | The user who acted. `NULL` for system actions, or after the user is removed |
| `action` | `domain.verb`, lowercase, e.g. `commit.created` |
| `entity_type`, `entity_id` | The thing acted on (`commit`, `branch`, `project`, `member`, …). Not a foreign key, so entries survive deletion of the entity |
| `metadata` | Small JSON object: names and counts needed to render the feed after the entity is gone |
| `request_id` | Correlates with server logs |

### 11.2 Event catalogue (MVP)

| Action | `entity_type` | Typical `metadata` |
|---|---|---|
| `workspace.created`, `workspace.renamed`, `workspace.deleted` | `workspace` | `{ "name": "..." }` |
| `member.added`, `member.removed`, `member.role_changed` | `member` | `{ "userId": "...", "role": "EDITOR", "previousRole": "VIEWER" }` |
| `project.created`, `project.renamed`, `project.deleted` | `project` | `{ "name": "Docs" }` (deletion records the name, since the row is gone) |
| `branch.created`, `branch.deleted` | `branch` | `{ "name": "draft-2", "from": "main" }` |
| `commit.created` | `commit` | `{ "branch": "main", "message": "...", "files": 3 }` |
| `merge.started`, `merge.completed`, `merge.aborted` | `merge_session` | `{ "source": "draft-2", "target": "main", "fastForward": false, "conflicts": 2 }` |
| `revert.started`, `revert.completed` | `merge_session` | `{ "commitId": "...", "branch": "main" }` |
| `export.downloaded` | `commit` | `{ "scope": "project", "format": "zip" }` |

**Not logged:** draft saves, reads, document views, sign-ins (Better Auth keeps its own session records). **Never put in `metadata`:** document content, email addresses, tokens, or other personal data beyond IDs and names.

### 11.3 Writing and reading

- Written by services **in the same transaction** as the action it records, so an action and its log entry commit or roll back together.
- Read newest first with keyset pagination on `(created_at, id)`, using the indexes in §7.
- Retention: kept indefinitely in the MVP. If volume demands it, range-partition by month on `created_at`. That is a mechanical change that needs no application changes.

---

## 12. Limits: Where Each Is Enforced

| Limit (PRD NFR-19 and rules) | Database | Service |
|---|:-:|:-:|
| Document and blob content at most 1 MB | ✓ (`CHECK`) | ✓ (early, friendly error) |
| Supported types `.md` / `.txt`, name rules, no folders | ✓ (`CHECK`) | ✓ |
| Valid, unique, lowercase workspace slug | ✓ | ✓ |
| Commit message 1–500 characters | ✓ | ✓ |
| Branch name format and uniqueness | ✓ | ✓ |
| One default branch, one active merge per target branch | ✓ (partial unique indexes) | ✓ |
| At least one workspace OWNER | ✓ (deferred trigger) | ✓ |
| Immutable history | ✓ (triggers) | ✓ (no mutating code paths) |
| Same-project references | ✓ (composite foreign keys) | |
| **At most 100 documents per project** | | ✓ |
| **At most 50 projects per user** (counted across the user's personal workspace) | | ✓ |
| Rate limits, auth throttling | | ✓ |
| Optimistic concurrency on branch heads (`STALE_HEAD`) | | ✓ (row lock plus head comparison, `ARCHITECTURE.md` §6.4) |

Count limits stay in services on purpose: enforcing them in the database needs triggers that count rows on every insert.

---

## 13. Prisma Mapping Notes

Prisma remains the migration and query layer. Parts it cannot express are added as raw SQL to the migration.

### 13.1 What Prisma will own

Tables, columns, native enums, primary keys, simple and composite unique constraints, foreign keys with `onDelete`, and ordinary indexes. Typical shape:

```prisma
model Commit {
  id        String   @id @default(uuid()) @db.Uuid
  projectId String   @map("project_id") @db.Uuid
  hash      String
  kind      CommitKind @default(COMMIT)
  message   String
  authorId  String   @map("author_id")
  createdAt DateTime @map("created_at") @db.Timestamptz(3)

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  author  User    @relation(fields: [authorId], references: [id], onDelete: Restrict)

  @@unique([projectId, id])
  @@unique([projectId, hash])
  @@index([projectId, createdAt(sort: Desc), id(sort: Desc)])
  @@map("commits")
}
```

(Illustrative only. The real schema file is produced in the next implementation task.)

### 13.2 What goes in raw SQL (appended to the first migration)

Copied unchanged from `database/schema.reference.sql`:

1. `is_valid_document_path()` function.
2. All `CHECK` constraints, including the content-hash check on `blobs`.
3. Functional unique indexes: `lower(name)`, `lower(path)`.
4. Partial indexes and partial unique indexes (`is_default`, `IN_PROGRESS`, `WHERE … IS NOT NULL`).
5. All triggers and trigger functions (§8.2).

Workflow: `prisma migrate dev --create-only`, append the SQL to the generated migration, then apply. **[verify]** that a following `prisma migrate dev` reports no drift because of the raw-SQL objects.

### 13.3 Things to verify when the schema task starts

| Item | Concern | Fallback |
|---|---|---|
| **Composite relations with optional columns** (`branches.head_commit_id`, `commit_changes.old_blob_hash`, `merge_sessions.*_commit_id`) | Prisma may reject a relation whose fields mix required (`project_id`) and optional columns | Keep the composite foreign key in raw SQL only, and model those columns as plain scalar fields without `@relation` (join manually). Integrity is unaffected, since the database still enforces it |
| **Better Auth model and table naming** | Generated models are singular (`user`, `session`, …) | Map to plural tables with `@@map`, or configure Better Auth's model names. Pick one in the auth task |
| **UUID defaults** | `@default(uuid())` is generated by Prisma. The database default `gen_random_uuid()` covers raw inserts | None needed |
| **`DateTime` precision** | JavaScript dates have millisecond precision. `commits.created_at` is part of the commit hash, so it must be truncated to milliseconds *before* hashing and storing, or hashes will not verify after a round trip | Use `@db.Timestamptz(3)` and hash the same millisecond ISO string that is stored |
| **Enums** | Native enums map to Prisma enums (use `@@map` for snake_case type names) | None needed |
| **`Json`** | `merge_files.conflict_regions` and `activity_logs.metadata` map to Prisma `Json` | None needed |
| **Raw queries** | Recursive CTEs use `$queryRaw` with tagged-template parameters only. UUID parameters need `::uuid` casts | None needed |

---

## 14. Validation Performed

`database/schema.reference.sql` was applied to PostgreSQL 16.16, and `database/schema.reference.test.sql` ran **85 checks with 0 failures**. The test file runs inside one transaction and rolls back, so it leaves nothing behind.

**Covered**

- Workspaces: one personal workspace per user, personal/team consistency, slug format and uniqueness, last-owner protection, per-workspace project names.
- Blobs and documents: content-hash enforcement, size limits, per-project deduplication, path rules (slashes, extensions, leading dot, whitespace, case-insensitive uniqueness), kind/extension match.
- Branches: single default, case-insensitive uniqueness, name format, head must belong to the same project.
- Commits and merge parent references: hash format, message rules, revert linkage, self-parent rejection, position rules, cross-project parent rejection, a real merge DAG (two parents in order), recursive history queries, common-ancestor query, per-document history.
- Immutability: UPDATE and DELETE rejected on all history tables, branch pointer still movable, users with commits cannot be hard-deleted.
- Working copy: per-user drafts, kind/content consistency, cross-project branch rejection.
- Merge sessions: one active session per target branch, session shape rules, conflict/result consistency, completion rules.
- Activity log: format checks, append-only enforcement.
- Deletion: project and workspace delete blocked without the opt-in flag, then cascade cleanly across every table, while the audit trail survives with `project_id` nulled and other projects stay untouched.

**Not covered (needs later tasks)**

- The Prisma schema and migrations (this validated plain PostgreSQL, not Prisma).
- Better Auth's generated tables.
- Query performance at scale (no load test; the recursive queries are sized for about 1,000 commits per project).
- Concurrency behaviour (row locking and `STALE_HEAD` are application logic, tested later with integration tests).
- Commit-hash construction (application logic in `vcs/hash.js`; the database only checks hash format for commits and recomputes it for blobs).

**Re-run it yourself**

```bash
createdb varient_ref
psql -v ON_ERROR_STOP=1 -1 -f database/schema.reference.sql varient_ref
psql -d varient_ref -f database/schema.reference.test.sql   # prints PASS/FAIL rows, errors if any fail
```

---

## 15. Decisions to Confirm

Please confirm or change these before the Prisma schema task. Each shapes migrations.

| # | Decision | Alternatives |
|---|---|---|
| 1 | Every user gets an auto-created **personal workspace**; projects live in workspaces (C1) | Keep `projects.owner_id` and add workspaces later |
| 2 | **Roles:** OWNER, ADMIN, EDITOR, VIEWER, with the matrix in §10.2 | Fewer roles for now (OWNER and member) |
| 3 | **`documents` is a path registry** (path immutable, case-insensitive unique per project). A rename creates a new document. **Case-only renames** (`Intro.md` to `intro.md`) are not supported in the MVP | Track renames with a mutable path (needs identity-aware merging) |
| 4 | **Drafts are per branch and per user.** Known gap for the collaboration phase: when another member's merge moves a branch head, your drafts are replayed on the new head and can collapse or conflict. The MVP is single-user, so this does not occur yet | Drafts per branch only (the earlier design) |
| 5 | **Cascade on content foreign keys, guarded by triggers** (§5, §9.2) | Deferrable foreign keys (more precise, but Prisma cannot express them) |
| 6 | **Users with commits are anonymised, never deleted** (C9) | Keep commits and null the author (breaks the commit hash and needs a different hash design) |
| 7 | **UUID primary keys** (C6) | Keep `cuid` as in `ARCHITECTURE.md` |
| 8 | **`merge_files` rows are deleted when a session finishes**; session metadata remains | Keep merge files for audit (more storage) |
| 9 | **Activity log scope** per §11.2, with no draft or read events | Broader logging |
| 10 | **No row-level security in the MVP** | Add RLS later as defense in depth |

---

## Appendix A — Reference DDL

The exact contents of `database/schema.reference.sql`, validated as described in §14. If this appendix and the file ever differ, the file wins.

```sql
-- =============================================================================
-- Varient — reference PostgreSQL schema (design artifact)
-- Target: PostgreSQL 14+ (validated on 16). No extensions required.
--
-- This file is the exact definition behind DATABASE.md. It is NOT the migration
-- source of truth: the Prisma schema + migrations will be. Everything Prisma
-- cannot express (CHECKs, partial/functional indexes, triggers, composite-FK
-- details) is appended to the first migration as raw SQL, copied from here.
--
-- Deletion model: every foreign key into immutable content is ON DELETE CASCADE
-- (a NO ACTION/RESTRICT key makes a project-level cascade fail, because Postgres
-- checks it while the parent table is being emptied, before the child table is).
-- Safety comes from the immutability triggers in section 10, not from the FKs:
-- they block every DELETE on history tables unless the transaction has opted in
-- via set_config('varient.allow_history_delete','on',true).
--
-- Run:  psql -v ON_ERROR_STOP=1 -1 -f schema.reference.sql <database>
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. Enums
-- ---------------------------------------------------------------------------
CREATE TYPE workspace_type   AS ENUM ('PERSONAL', 'TEAM');
CREATE TYPE workspace_role   AS ENUM ('OWNER', 'ADMIN', 'EDITOR', 'VIEWER');
CREATE TYPE document_kind    AS ENUM ('MARKDOWN', 'TEXT');
CREATE TYPE commit_kind      AS ENUM ('COMMIT', 'MERGE', 'REVERT');
CREATE TYPE change_kind      AS ENUM ('ADDED', 'MODIFIED', 'DELETED');
CREATE TYPE merge_kind       AS ENUM ('MERGE', 'REVERT');
CREATE TYPE merge_status     AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABORTED');
CREATE TYPE merge_file_state AS ENUM ('CLEAN', 'CONFLICT', 'RESOLVED');

-- ---------------------------------------------------------------------------
-- 1. Helper functions
-- ---------------------------------------------------------------------------

-- Document name rules (flat names, .md/.txt, no separators/control chars).
-- Single definition reused by documents and working_changes CHECKs.
CREATE FUNCTION is_valid_document_path(p text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT p IS NOT NULL
     AND p = btrim(p)
     AND char_length(p) BETWEEN 4 AND 100
     AND p !~ '[/\\]'
     AND p !~ '[[:cntrl:]]'
     AND p !~ '^\.'
     AND lower(p) ~ '\.(md|txt)$'
$$;

-- ---------------------------------------------------------------------------
-- 2. Authentication (Better Auth core tables)
--    The Better Auth CLI-generated schema is authoritative; this is the
--    expected shape. Plural/snake_case names are applied via Prisma @@map/@map.
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id             text        PRIMARY KEY,
  name           text        NOT NULL,
  email          text        NOT NULL UNIQUE,
  email_verified boolean     NOT NULL DEFAULT false,
  image          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id          text        PRIMARY KEY,
  expires_at  timestamptz NOT NULL,
  token       text        NOT NULL UNIQUE,
  ip_address  text,
  user_agent  text,
  user_id     text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE accounts (
  id                       text        PRIMARY KEY,
  account_id               text        NOT NULL,
  provider_id              text        NOT NULL,
  user_id                  text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX accounts_user_idx ON accounts (user_id);

CREATE TABLE verifications (
  id          text        PRIMARY KEY,
  identifier  text        NOT NULL,
  value       text        NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON verifications (identifier);

-- ---------------------------------------------------------------------------
-- 3. Workspaces and memberships
-- ---------------------------------------------------------------------------
CREATE TABLE workspaces (
  id                uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text           NOT NULL
                    CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  slug              text           NOT NULL UNIQUE
                    CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  type              workspace_type NOT NULL DEFAULT 'TEAM',
  -- Set only for PERSONAL workspaces; UNIQUE => at most one personal workspace per user.
  personal_owner_id text           UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_by_id     text           REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz    NOT NULL DEFAULT now(),
  updated_at        timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT workspaces_personal_owner_chk
    CHECK ((type = 'PERSONAL') = (personal_owner_id IS NOT NULL))
);

CREATE TABLE workspace_members (
  workspace_id  uuid           NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       text           NOT NULL REFERENCES users(id)      ON DELETE CASCADE,
  role          workspace_role NOT NULL DEFAULT 'EDITOR',
  invited_by_id text           REFERENCES users(id) ON DELETE SET NULL,
  joined_at     timestamptz    NOT NULL DEFAULT now(),
  updated_at    timestamptz    NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

-- A workspace must always have at least one OWNER (checked at COMMIT time).
CREATE FUNCTION enforce_workspace_has_owner() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ws uuid;
BEGIN
  IF TG_TABLE_NAME = 'workspaces' THEN
    ws := NEW.id;
  ELSE
    ws := OLD.workspace_id;
  END IF;

  IF EXISTS (SELECT 1 FROM workspaces w WHERE w.id = ws)
     AND NOT EXISTS (SELECT 1 FROM workspace_members m
                     WHERE m.workspace_id = ws AND m.role = 'OWNER') THEN
    RAISE EXCEPTION 'workspace % must keep at least one OWNER', ws
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER workspaces_owner_guard
  AFTER INSERT ON workspaces
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_has_owner();

CREATE CONSTRAINT TRIGGER workspace_members_owner_guard
  AFTER UPDATE OR DELETE ON workspace_members
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_workspace_has_owner();

-- ---------------------------------------------------------------------------
-- 4. Projects (the version-controlled repository)
-- ---------------------------------------------------------------------------
CREATE TABLE projects (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          text        NOT NULL
                CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  description   text        CHECK (char_length(description) <= 1000),
  created_by_id text        REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX projects_workspace_name_key ON projects (workspace_id, lower(name));
CREATE INDEX projects_workspace_created_idx     ON projects (workspace_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Content: blobs and documents (insert-only)
-- ---------------------------------------------------------------------------
CREATE TABLE blobs (
  project_id uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  hash       text        NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  content    text        NOT NULL,
  size       integer     NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, hash),
  CONSTRAINT blobs_size_chk CHECK (size = octet_length(content) AND size <= 1048576),
  -- Content addressing enforced by the database itself.
  CONSTRAINT blobs_hash_matches_content_chk
    CHECK (hash = encode(sha256(convert_to(content, 'UTF8')), 'hex'))
);

-- A document is a stable identity for a path within a project (D8: renames are
-- delete + add, so a rename produces a different document row).
CREATE TABLE documents (
  id         uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid          NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path       text          NOT NULL CHECK (is_valid_document_path(path)),
  kind       document_kind NOT NULL,
  created_at timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (project_id, id),   -- target for composite foreign keys
  CONSTRAINT documents_kind_matches_path_chk
    CHECK ((kind = 'MARKDOWN') = (lower(path) LIKE '%.md'))
);
CREATE UNIQUE INDEX documents_project_path_key ON documents (project_id, lower(path));

-- ---------------------------------------------------------------------------
-- 6. Immutable versions: commits, parents, per-document versions, changes
-- ---------------------------------------------------------------------------
CREATE TABLE commits (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  hash              text        NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  kind              commit_kind NOT NULL DEFAULT 'COMMIT',
  message           text        NOT NULL
                    CHECK (char_length(btrim(message)) BETWEEN 1 AND 500),
  -- RESTRICT: a user who authored commits is anonymised, never hard-deleted.
  author_id         text        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reverts_commit_id uuid,
  created_at        timestamptz NOT NULL,        -- set by the application; part of the hash
  UNIQUE (project_id, id),                       -- target for composite foreign keys
  UNIQUE (project_id, hash),
  CONSTRAINT commits_reverts_fk FOREIGN KEY (project_id, reverts_commit_id)
    REFERENCES commits (project_id, id) ON DELETE CASCADE,
  CONSTRAINT commits_reverts_kind_chk
    CHECK ((kind = 'REVERT') = (reverts_commit_id IS NOT NULL))
);
CREATE INDEX commits_project_created_idx ON commits (project_id, created_at DESC, id DESC);
CREATE INDEX commits_author_idx          ON commits (author_id);
CREATE INDEX commits_reverts_idx         ON commits (project_id, reverts_commit_id)
  WHERE reverts_commit_id IS NOT NULL;

-- Parent references. position 0 = first parent (the branch merged INTO);
-- position 1 = second parent (the branch merged FROM). Root commit: no rows.
CREATE TABLE commit_parents (
  project_id uuid     NOT NULL,
  commit_id  uuid     NOT NULL,
  parent_id  uuid     NOT NULL,
  position   smallint NOT NULL CHECK (position IN (0, 1)),
  PRIMARY KEY (commit_id, parent_id),
  UNIQUE (commit_id, position),
  CHECK (commit_id <> parent_id),
  -- Same-project guarantee: both ends must belong to the same project.
  FOREIGN KEY (project_id, commit_id) REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, parent_id) REFERENCES commits (project_id, id) ON DELETE CASCADE
);
CREATE INDEX commit_parents_parent_idx ON commit_parents (project_id, parent_id);

-- Snapshot: which version (blob) of each document exists at a commit.
CREATE TABLE document_versions (
  project_id  uuid NOT NULL,
  commit_id   uuid NOT NULL,
  document_id uuid NOT NULL,
  blob_hash   text NOT NULL,
  PRIMARY KEY (commit_id, document_id),
  FOREIGN KEY (project_id, commit_id)   REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, document_id) REFERENCES documents (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, blob_hash)   REFERENCES blobs (project_id, hash)    ON DELETE CASCADE
);
CREATE INDEX document_versions_document_idx ON document_versions (project_id, document_id);
CREATE INDEX document_versions_blob_idx     ON document_versions (project_id, blob_hash);

-- What each commit changed relative to its FIRST parent (fast history, FR-6.2).
CREATE TABLE commit_changes (
  project_id    uuid        NOT NULL,
  commit_id     uuid        NOT NULL,
  document_id   uuid        NOT NULL,
  kind          change_kind NOT NULL,
  old_blob_hash text,
  new_blob_hash text,
  PRIMARY KEY (commit_id, document_id),
  FOREIGN KEY (project_id, commit_id)     REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, document_id)   REFERENCES documents (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, old_blob_hash) REFERENCES blobs (project_id, hash)    ON DELETE CASCADE,
  FOREIGN KEY (project_id, new_blob_hash) REFERENCES blobs (project_id, hash)    ON DELETE CASCADE,
  CONSTRAINT commit_changes_kind_chk CHECK (
       (kind = 'ADDED'    AND old_blob_hash IS NULL     AND new_blob_hash IS NOT NULL)
    OR (kind = 'DELETED'  AND old_blob_hash IS NOT NULL AND new_blob_hash IS NULL)
    OR (kind = 'MODIFIED' AND old_blob_hash IS NOT NULL AND new_blob_hash IS NOT NULL
                          AND old_blob_hash <> new_blob_hash)
  )
);
CREATE INDEX commit_changes_document_idx ON commit_changes (project_id, document_id, commit_id);
CREATE INDEX commit_changes_old_blob_idx ON commit_changes (project_id, old_blob_hash)
  WHERE old_blob_hash IS NOT NULL;
CREATE INDEX commit_changes_new_blob_idx ON commit_changes (project_id, new_blob_hash)
  WHERE new_blob_hash IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. Branches and working copy
-- ---------------------------------------------------------------------------
CREATE TABLE branches (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name           text        NOT NULL CHECK (name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  head_commit_id uuid,       -- NULL until the first commit
  is_default     boolean     NOT NULL DEFAULT false,
  created_by_id  text        REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, id),   -- target for composite foreign keys
  CONSTRAINT branches_head_fk FOREIGN KEY (project_id, head_commit_id)
    REFERENCES commits (project_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX branches_project_name_key ON branches (project_id, lower(name));
CREATE UNIQUE INDEX branches_one_default_key  ON branches (project_id) WHERE is_default;
CREATE INDEX branches_head_idx                ON branches (project_id, head_commit_id)
  WHERE head_commit_id IS NOT NULL;

-- Uncommitted drafts: per branch AND per user, keyed by resulting path (D5, D8).
-- Per-user keeps members of a workspace from overwriting each other's drafts.
CREATE TABLE working_changes (
  project_id uuid        NOT NULL,
  branch_id  uuid        NOT NULL,
  user_id    text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  path       text        NOT NULL CHECK (is_valid_document_path(path)),
  kind       change_kind NOT NULL,
  content    text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, user_id, path),
  FOREIGN KEY (project_id, branch_id) REFERENCES branches (project_id, id) ON DELETE CASCADE,
  CONSTRAINT working_changes_content_chk
    CHECK ((kind = 'DELETED') = (content IS NULL)),
  CONSTRAINT working_changes_size_chk
    CHECK (content IS NULL OR octet_length(content) <= 1048576)
);
CREATE INDEX working_changes_project_idx ON working_changes (project_id);
CREATE INDEX working_changes_user_idx    ON working_changes (user_id);

-- ---------------------------------------------------------------------------
-- 8. Merge and revert sessions
-- ---------------------------------------------------------------------------
CREATE TABLE merge_sessions (
  id                 uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id         uuid         NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind               merge_kind   NOT NULL,
  status             merge_status NOT NULL DEFAULT 'IN_PROGRESS',
  target_branch_id   uuid         NOT NULL,
  source_branch_id   uuid,                   -- NULL for REVERT
  revert_commit_id   uuid,                   -- set for REVERT
  base_commit_id     uuid,                   -- merge base; NULL if none
  target_head_id     uuid,                   -- target head when the session started
  source_head_id     uuid,                   -- source head when the session started
  result_commit_id   uuid,                   -- set when COMPLETED (new commit, or the
                                             -- source head for a fast-forward)
  created_by_id      text         REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  finished_at        timestamptz,
  FOREIGN KEY (project_id, target_branch_id) REFERENCES branches (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, source_branch_id) REFERENCES branches (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, revert_commit_id) REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, base_commit_id)   REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, target_head_id)   REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, source_head_id)   REFERENCES commits (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, result_commit_id) REFERENCES commits (project_id, id) ON DELETE CASCADE,
  UNIQUE (project_id, id),
  CONSTRAINT merge_sessions_shape_chk CHECK (
       (kind = 'MERGE'  AND source_branch_id IS NOT NULL AND revert_commit_id IS NULL
                        AND source_branch_id <> target_branch_id)
    OR (kind = 'REVERT' AND source_branch_id IS NULL     AND revert_commit_id IS NOT NULL)
  ),
  CONSTRAINT merge_sessions_finished_chk
    CHECK ((status = 'IN_PROGRESS') = (finished_at IS NULL)),
  CONSTRAINT merge_sessions_result_chk
    CHECK (status = 'COMPLETED' OR result_commit_id IS NULL)
);
-- At most one active session per target branch.
CREATE UNIQUE INDEX merge_sessions_one_active_key
  ON merge_sessions (target_branch_id) WHERE status = 'IN_PROGRESS';
CREATE INDEX merge_sessions_project_idx ON merge_sessions (project_id, created_at DESC);
CREATE INDEX merge_sessions_source_idx  ON merge_sessions (source_branch_id)
  WHERE source_branch_id IS NOT NULL;

-- Per-document state of a session. Rows are deleted when the session finishes.
CREATE TABLE merge_files (
  project_id       uuid             NOT NULL,
  session_id       uuid             NOT NULL,
  document_id      uuid             NOT NULL,
  state            merge_file_state NOT NULL,
  base_blob_hash   text,
  ours_blob_hash   text,
  theirs_blob_hash text,
  conflict_regions jsonb,
  result_content   text,
  result_deleted   boolean          NOT NULL DEFAULT false,
  updated_at       timestamptz      NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, document_id),
  FOREIGN KEY (project_id, session_id)       REFERENCES merge_sessions (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, document_id)      REFERENCES documents (project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, base_blob_hash)   REFERENCES blobs (project_id, hash)    ON DELETE CASCADE,
  FOREIGN KEY (project_id, ours_blob_hash)   REFERENCES blobs (project_id, hash)    ON DELETE CASCADE,
  FOREIGN KEY (project_id, theirs_blob_hash) REFERENCES blobs (project_id, hash)    ON DELETE CASCADE,
  CONSTRAINT merge_files_result_chk CHECK (
       (state = 'CONFLICT'  AND result_content IS NULL AND result_deleted = false)
    OR (state <> 'CONFLICT' AND ((result_content IS NOT NULL) <> result_deleted))
  ),
  CONSTRAINT merge_files_size_chk
    CHECK (result_content IS NULL OR octet_length(result_content) <= 1048576)
);
CREATE INDEX merge_files_document_idx ON merge_files (project_id, document_id);

-- ---------------------------------------------------------------------------
-- 9. Activity log (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE activity_logs (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id   uuid        REFERENCES projects(id) ON DELETE SET NULL,
  actor_id     text        REFERENCES users(id)    ON DELETE SET NULL,
  action       text        NOT NULL
               CHECK (action ~ '^[a-z]+(_[a-z]+)*\.[a-z]+(_[a-z]+)*$'),
  entity_type  text        NOT NULL,
  entity_id    text,       -- polymorphic reference; deliberately NOT a foreign key
  metadata     jsonb       NOT NULL DEFAULT '{}'::jsonb
               CHECK (jsonb_typeof(metadata) = 'object'),
  request_id   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_logs_workspace_idx ON activity_logs (workspace_id, created_at DESC, id DESC);
CREATE INDEX activity_logs_project_idx   ON activity_logs (project_id, created_at DESC, id DESC)
  WHERE project_id IS NOT NULL;
CREATE INDEX activity_logs_actor_idx     ON activity_logs (actor_id, created_at DESC)
  WHERE actor_id IS NOT NULL;
CREATE INDEX activity_logs_entity_idx    ON activity_logs (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- 10. Immutability guards
--     History tables are insert-only. DELETE is allowed only inside a
--     transaction that explicitly opts in (project/workspace deletion):
--       SELECT set_config('varient.allow_history_delete', 'on', true);
-- ---------------------------------------------------------------------------
CREATE FUNCTION forbid_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('varient.allow_history_delete', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION '% is immutable: DELETE is not allowed', TG_TABLE_NAME
      USING ERRCODE = 'restrict_violation';
  END IF;
  RAISE EXCEPTION '% is immutable: UPDATE is not allowed', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER blobs_immutable             BEFORE UPDATE OR DELETE ON blobs
  FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
CREATE TRIGGER documents_immutable         BEFORE UPDATE OR DELETE ON documents
  FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
CREATE TRIGGER commits_immutable           BEFORE UPDATE OR DELETE ON commits
  FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
CREATE TRIGGER commit_parents_immutable    BEFORE UPDATE OR DELETE ON commit_parents
  FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
CREATE TRIGGER document_versions_immutable BEFORE UPDATE OR DELETE ON document_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();
CREATE TRIGGER commit_changes_immutable    BEFORE UPDATE OR DELETE ON commit_changes
  FOR EACH ROW EXECUTE FUNCTION forbid_history_mutation();

-- Activity log: the only permitted UPDATE is a foreign-key SET NULL on
-- project_id / actor_id (so deleting a project or user keeps the audit trail).
CREATE FUNCTION activity_logs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('varient.allow_history_delete', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'activity_logs is append-only: DELETE is not allowed'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF (to_jsonb(NEW) - 'project_id' - 'actor_id') IS DISTINCT FROM
     (to_jsonb(OLD) - 'project_id' - 'actor_id')
     OR (NEW.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM OLD.project_id)
     OR (NEW.actor_id   IS NOT NULL AND NEW.actor_id   IS DISTINCT FROM OLD.actor_id) THEN
    RAISE EXCEPTION 'activity_logs is append-only: UPDATE is not allowed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER activity_logs_append_only BEFORE UPDATE OR DELETE ON activity_logs
  FOR EACH ROW EXECUTE FUNCTION activity_logs_guard();
```
