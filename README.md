# Varient

JavaScript-only full-stack application scaffold with a React/Vite client and an Express API.

## Requirements

- Node.js 20.19 or newer
- npm 10 or newer

## Run locally

Configure the required Supabase and database values in `.env.local` first; the Supabase setup is below.

```sh
npm install
cp -n .env.example .env.local
npx prisma migrate deploy --schema server/prisma/schema.prisma
npm run dev
```

The client runs at <http://localhost:5173> and the API at <http://localhost:4000>. The client proxies `/api` requests to the API. Check the API with `GET /api/health`.

## Supabase Auth setup

Copy `.env.example` to `.env.local` and set `SUPABASE_URL` and `SUPABASE_ANON_KEY` for the Express API. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the same project URL and public anon/publishable key for the browser. Do not put a Supabase service-role key in the client or commit it.

In the Supabase dashboard:

1. Enable the Email provider and require email confirmation.
2. Set the Site URL to the deployed client origin. Add the local and deployed `/auth/callback` and `/reset-password` URLs to the redirect URL allowlist.
3. Configure Authentication → SMTP Settings to use a custom SMTP provider. For [Resend SMTP](https://resend.com/docs/send-with-smtp), use `smtp.resend.com`, port `465`, username `resend`, and your Resend API key as the SMTP password. Choose a sender address on a domain verified with Resend. Keep the SMTP password in Supabase, not in this repository. See the [Supabase custom SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp).
4. Ensure the confirmation and password-reset email templates link through Supabase’s `{{ .ConfirmationURL }}` so the SDK can finish the flow at the configured redirect URL.

The signup flow sends Supabase’s confirmation email and protects both the UI routes and API from unverified accounts. The login page links to a privacy-preserving reset request; the email link opens a form that updates the password through Supabase Auth.

Varient preserves existing project ownership by matching a verified Supabase email to its previous application user record. Existing users should sign up in Supabase using the same email address (or reset their password if they already have a Supabase account); their existing projects and document history remain attached to that identity. Better Auth sessions and password hashes cannot be reused, so the Supabase migration invalidates old sessions and removes the old credential tables.

## Scripts

- `npm run dev`: start both applications
- `npm run dev:client`: start only the Vite client
- `npm run dev:server`: start only the Express API
- `npm run build`: build the client for production
- `npm start`: start the API
