# Shared platform package: migration plan

Status: proposal · 2026-12-09

## Why

GCODE-Landing-Page (gcode.in: sign-in, sign-up, password pages) and
Gcode-Events (gcode.in/events) share one database, one users table and one
session cookie. The code behind that is copied between the two repositories
by hand. About 25 files and 9 API routes exist in both, and several have
already drifted:

- Events ported `auth.repository.ts` and `rate-limit.repository.ts` to SQL
  that runs on both Oracle and Postgres. Landing's copies are Oracle-only.
  When the database moves to Postgres (Supabase), Landing's sign-in breaks
  unless it gets the same port.
- Events sends OTP and password-reset emails from its own templates
  (`getMailer()` + `server/email/account.ts`). Landing still sends them
  through APEX_MAIL (`tx.sendOtpEmail`, `tx.sendResetEmail`). A user gets a
  different email depending on which app they used.
- `server/auth/session.ts` (the `gcode_session` JWT) is still identical. If
  it ever drifts, a session issued by one app stops working on the other.

Goal: one copy of the shared layers, used by both apps, before the Postgres
switch.

## Inventory

Paths are relative to Landing's root and Events' `src/`.

### Identical today

| File | Notes |
|---|---|
| `infrastructure/database/errors.ts` | |
| `server/db/transaction.ts` | |
| `server/http/contract.ts` | |
| `server/http/errors.ts` | |
| `server/http/handler.ts` | |
| `server/auth/session.ts` | Must stay identical: cookie `gcode_session`, signed with `AUTH_SECRET` |
| `server/auth/google.ts` | |
| `server/modules/auth/auth.mapper.ts` | |
| `server/modules/auth/auth.schemas.ts` | |
| `server/rate-limit/rate-limit.ts` | |
| `lib/auth/hash-password.ts` | |
| `app/api/v1/auth/{google,me,reset-password,select-role,sign-in,sign-out,sign-up,verify-otp}/route.ts` | |

### Drifted

| File | Difference | Newer side |
|---|---|---|
| `infrastructure/database/config.ts`, `index.ts`, `types.ts` | Events adds driver selection and Postgres types (`DB_DRIVER`, `DB_SSL`, `DB_SSL_CA_BASE`, `PG_SCHEMA`) | Events |
| `infrastructure/database/drivers/oracle.ts` | Only where `driver: "oracle"` sits in the object | Same |
| `server/modules/auth/auth.repository.ts` | Events' SQL runs on both databases | Events |
| `server/modules/auth/auth.service.ts` | Events sends auth emails itself; Landing uses APEX_MAIL | Events |
| `server/rate-limit/rate-limit.repository.ts` | Events' SQL runs on both databases | Events |
| `server/http/responses.ts` | Landing still has `storedImage`; Events dropped it with the DB-stored images | Events |
| `app/api/v1/auth/forgot-password/route.ts` | Check before merging | Compare by hand |

### In one repository only, needed by both

| File | Lives in | Why share it |
|---|---|---|
| `infrastructure/database/drivers/postgres.ts` (+ test) | Events | Landing needs it for the Postgres switch |
| `server/db/dialect.ts`, `server/db/timestamps.ts` | Events | Used by the ported repositories |
| `infrastructure/email/`, `server/email/account.ts`, `server/email/layout.ts` | Events | Same auth emails from both apps |
| `lib/auth/safe-redirect.ts` | Landing | Events re-implements the open-redirect check in `to-shared-auth.tsx` |
| `lib/auth/validators.ts`, `lib/auth/password-rules.ts` | Landing | Shared sign-up and reset rules |

### Stays per app

- Events' domain modules (events, participants, payments, rounds, …) and
  their email templates.
- Landing's site pages and auth UI (`app/(auth)/_components`).
- `lib/cn.ts` and UI components: small and styled per app.

## Shared configuration

Both apps must agree on these values in every environment:

- `AUTH_SECRET`
- Cookie name `gcode_session`, its domain and its path
- Database: `DB_DRIVER`, `DB_SCHEMA` / `PG_SCHEMA`, wallet or `DATABASE_URL`
  and SSL settings
- `GOOGLE_CLIENT_ID` / `NEXT_PUBLIC_GOOGLE_CLIENT_ID`

## Packaging options

1. **Private npm package `@gcode/platform` (recommended).** Its own repository,
   published to GitHub Packages. Each app pins a version and upgrades
   deliberately. Keeps the two repositories and their Vercel projects as they
   are.
2. **Monorepo (npm workspaces or Turborepo).** Move both apps and the package
   into one repository. Changes land atomically and no publishing step is
   needed, but the repositories, CI and both Vercel projects have to move.
3. **Git submodule.** Cheapest to set up, but easy to leave on a stale commit,
   and Vercel needs extra configuration to clone submodules.

Choose option 1 unless the team already plans to merge the repositories.

## Package layout

```
@gcode/platform
  db/          config, index, types, errors, drivers/{oracle,postgres},
               dialect, timestamps, transaction
  http/        contract, errors, handler, responses
  auth/        session, google, hash-password, safe-redirect,
               validators, password-rules
  auth-module/ auth.{schemas,mapper,repository,service}
  rate-limit/  rate-limit, rate-limit.repository
  email/       mailer + drivers, layout, account templates
```

Rules for the package:

- Server-only modules import `server-only`. The package marks `oracledb` and
  `pg` as peer dependencies, and each app keeps them in
  `serverExternalPackages`.
- No `@/` imports inside the package: the two apps map `@/` differently
  (Landing `./*`, Events `./src/*`). Use relative imports.
- Ship TypeScript compiled to ESM with `.d.ts` files. Landing uses TypeScript
  7 and Events `^5`, so build with the lower one.
- Apps configure it once at startup (database config, mailer) instead of the
  package reading app-specific env.

## Steps

1. **Settle the drift (Events → Landing).** Copy Events' newer versions of the
   drifted files into Landing, plus `postgres.ts`, `dialect.ts`,
   `timestamps.ts` and the email module. Compare `forgot-password/route.ts` by
   hand. Run Landing against Oracle and check sign-up, OTP, sign-in, Google,
   forgot and reset password. After this step the shared files match
   byte-for-byte.
2. **Create `@gcode/platform`.** Move the shared files in, switch to relative
   imports, add the unit tests that exist today (`session.test.ts`,
   `oracle.test.ts`, `postgres.test.ts`, email template tests) and a CI job
   that runs them on both drivers.
3. **Adopt it in Events.** Replace the local copies with package imports. Keep
   thin re-export files at the old paths for one release if that shortens the
   diff. All unit tests pass.
4. **Adopt it in Landing.** Same as step 3.
5. **Remove the duplicate auth API from Events.** Sign-in, sign-up and the
   password pages now live on gcode.in. Events keeps `me` and, while guest
   registration exists, `guest-otp`. Delete Events' `sign-in`, `sign-up`,
   `sign-out`, `google`, `select-role`, `verify-otp`, `forgot-password` and
   `reset-password` routes after checking nothing in Events calls them.
6. **Switch to Postgres.** Change the database env in both Vercel projects in
   the same deploy window. Both apps run the same driver and SQL, so sign-in
   and the Events pages move together.

## Risks

- **Session compatibility.** A change to `session.ts` signs every user out of
  the app that hasn't upgraded. Treat session changes as breaking, and
  release them to both apps together.
- **Connection limits.** The Oracle ADB allows 30 sessions, shared with ORDS.
  Two apps with their own pools share that cap. Keep pool sizes small, and
  set them per app.
- **Version skew.** With a published package, one app can lag. Pin exact
  versions, and upgrade both in the same release when SQL or the session
  changes.

## Open questions

- Is the Advisory app (`/advisory`) a third consumer of the session and users
  table? If so, include it in the inventory.
- Package (option 1) or monorepo (option 2)?
- Who owns the package: review and release?
