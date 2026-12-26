# Varient

JavaScript-only full-stack application scaffold with a React/Vite client and an Express API.

## Requirements

- Node.js 20.19 or newer
- npm 10 or newer

## Run locally

```sh
npm install
cp -n .env.example .env.local
npm run dev
```

Before starting the app, configure the Supabase and database values in `.env.local` as described below. The client runs at <http://localhost:5173> and the API at <http://localhost:4000>. The client proxies `/api` requests to the API. Check the API with `GET /api/health`.

### Database migrations

Back up the database before applying migrations. In particular, migration `20261227120000_migrate_auth_to_supabase` drops the old Better Auth session, credential, and verification tables. It retains Varient's application user rows and project ownership, but old passwords and sessions do not transfer.

After confirming a backup, apply pending migrations with:

```sh
npx prisma migrate deploy --schema server/prisma/schema.prisma
```

## Supabase Auth setup

Copy `.env.example` to `.env.local` and set `SUPABASE_URL` and `SUPABASE_ANON_KEY` for the Express API. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the same project URL and public anon/publishable key for the browser. Do not put a Supabase service-role key in the client or commit it.

In the Supabase dashboard:

1. Enable the Email provider and require email confirmation.
2. Set the Site URL to the client origin. For local development, use `http://localhost:5173`. Add `http://localhost:5173/auth/callback` and `http://localhost:5173/reset-password` to the redirect URL allowlist. Add the corresponding URLs for your deployed client when applicable.
3. Configure Authentication → SMTP Settings to use a custom SMTP provider. For [Resend SMTP](https://resend.com/docs/send-with-smtp), use `smtp.resend.com`, port `465`, username `resend`, and your Resend API key as the SMTP password. Keep the SMTP password in Supabase, not in this repository. See the [Supabase custom SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp).
4. Ensure the confirmation and password-reset email templates link through Supabase’s `{{ .ConfirmationURL }}` so the SDK can finish the flow at the configured redirect URL.

The signup flow sends Supabase’s confirmation email and protects both the UI routes and API from unverified accounts. The login page links to a privacy-preserving reset request; the email link opens a form that updates the password through Supabase Auth.

### Email testing without a domain

Resend's `onboarding@resend.dev` sender is for testing and can deliver only to the email address associated with your Resend account. Set that as the Supabase sender email and use the same address as the signup recipient to test confirmation and password-reset flows. This creates or uses the Varient account for that email; it will only see existing Varient projects if the address matches the previous account's email.

To send to other recipient addresses with Resend, add and verify a domain you control in Resend, then use a sender address on that verified domain. Alternatively, configure another SMTP provider that authorizes a sender address you control. Do not use a sender address you do not own or a regular mailbox password as SMTP credentials.

Varient preserves existing project ownership by matching a verified Supabase email to its previous application user record. Existing users must verify the same email address as their old Varient account to retain access to its projects and document history. Better Auth sessions and password hashes cannot be reused, so the Supabase migration invalidates old sessions and removes the old credential tables.

## Scripts

- `npm run dev`: start both applications
- `npm run dev:client`: start only the Vite client
- `npm run dev:server`: start only the Express API
- `npm run build`: build the client for production
- `npm start`: start the API
