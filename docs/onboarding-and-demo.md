# Onboarding, the 10-minute demo, and the workspace handoff

How a person goes from "no account" to "exploring their own workspace", and what happens when the free demo ends.
Companion to `docs/ARCHITECTURE.md` (tenancy) — this document only covers what onboarding adds.

## The journey

```
/signup ─► step 1  account (name, email, password)        users row + session on the root domain
             │
/onboarding/business ─► step 2  business details            onboarding_progress (saved on submit)
             │
/onboarding/workspace ─► step 3  review & create            ONE transaction: tenant, Main Branch, owner membership,
             │                                              expense categories, sample data, demo clock
             ▼
 {slug}.root/auth/handoff?token=…  ─►  /dashboard           single-use token → the subdomain's own session
```

Where a signed-in person belongs is decided in exactly one place — `resolveOnboarding()` in
`lib/onboarding/state.ts` — from facts read from the database, never from the URL or the browser:

| Facts | Destination |
|---|---|
| platform admin | `/admin` |
| any active workspace membership | that workspace's dashboard (via handoff) |
| onboarding already created a workspace | that workspace's dashboard |
| business details saved, no workspace | `/onboarding/workspace` |
| otherwise | `/onboarding/business` |

`/signup`, `/login`, the post-login redirect, the marketing "Open my workspace" link and every `/onboarding/*` page all
go through it (`/onboarding/continue` is the one door). Refresh, logout/login, another browser and typed URLs therefore
land in the same place, and nothing already saved is asked for again.

## Data (migration `0199_onboarding_demo_handoff.sql`)

| Table | Purpose | Access |
|---|---|---|
| `onboarding_progress` | one row per user: the saved business details and the workspace they became | owner connection only |
| `workspace_demos` | the demo clock: `started_at`, `expires_at`, `converted_at` | members read their own; written only by the owner connection; a trigger makes the clock immutable |
| `auth_handoffs` | hashed, ~60 s, single-use tokens for the root → subdomain hop | owner connection only |

## Workspace creation is idempotent

`createWorkspaceForUser()` (`lib/onboarding/service.ts`) locks the user's `onboarding_progress` row `FOR UPDATE`; a
concurrent or repeated call sees `tenant_id` already set and returns the same workspace. `user_id` is the primary key,
`tenant_id` and `tenants.slug` are UNIQUE. Everything — including the demo clock, written last — commits or rolls back
together, so a failure never leaves a started clock without a workspace.

## The demo is server-authoritative

* `expires_at` is computed by the **database** clock when the workspace is created and cannot be changed afterwards.
* Every verdict (`lib/demo/clock.ts`, `lib/demo/state.ts`) compares it with the database's `now()`.
* The countdown in the top bar is only a display: it counts with `performance.now()` and re-syncs from the server every
  30 s and on tab focus (`getDemoClock`). At zero it asks the server and refreshes; the layout decides.
* While the demo runs, a plan-less workspace is granted the entitlements of the highest on-ladder plan
  (`demoEntitlements` in `lib/platform/entitlements.ts`), so the whole product is explorable. `plan` stays `null`.

## Locking

A workspace is **locked** when its demo has expired **and** nothing has paid for it. There is no read-only mode.

* The `(app)` layout replaces the app with the upgrade screen (`DemoExpiredScreen`); only the owner's billing pages
  (`/dashboard/settings/billing/*`) are rendered, inside a minimal shell, so the plan can be purchased.
* `requireContext()` / `requireManager()` / `requireOwner()` refuse every action with `DEMO_LOCKED_MESSAGE`. Only the
  subscription actions pass `{ allowLocked: true }`.
* `readEntitlements()` grants nothing after expiry — a third, independent barrier.
* Nothing is ever deleted.

Demo expiry and subscription status are separate. A payment-confirmed subscription (`active`, `past_due` inside its
dunning grace, or an operator-assigned / signup-trial `trialing` row with no gateway id) lifts the lock. A checkout that
has merely been *started* (`trialing` with a gateway id) does **not** — the verified Razorpay webhook promotes it to
`active`. First sighting of a paid plan stamps `converted_at`, so a later lapse falls back to the ordinary no-plan
behaviour rather than the demo wall.

## Handoff

The session cookie is host-only and is deliberately **not** widened. The root domain mints a token
(`lib/auth/handoff.ts`: random, stored as SHA-256, 60 s by DB clock), and `app/auth/handoff/route.ts` on the workspace
subdomain redeems it with one atomic `UPDATE … WHERE used_at IS NULL … RETURNING`. It is bound to that tenant, the user
must still be an active member, and every failure is the same redirect to `/login`.

## Industries

`lib/industries/config.ts` is the registry: label, icon, terminology, sidebar flags, studio-setup flag, highlights. The
nav allowlists, the signup/onboarding picker, the admin forms, every zod enum and the public-site labels read from it,
and `lib/demo/sample-data.ts` holds one sample pack per industry (shared with `scripts/seed-demo.ts`).

To add an industry: add it to the registry and to `INDUSTRY_SAMPLE` (TypeScript enforces both), add the value to the
`tenant_industry` enum in a migration of its own and to `db/schema.ts`. `scripts/test-industries.ts` fails on drift.

## Tests

| Command | Covers |
|---|---|
| `npm run test:industries` | registry coverage, enum/nav parity (pure) |
| `npm run test:onboarding-rules` | step resolution, demo clock rules (pure) |
| `npm run test:onboarding` | persistence, concurrency, handoff, clock, lock, purchase/restoration, login & trial regressions (database) |
