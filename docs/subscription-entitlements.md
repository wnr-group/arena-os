# Subscription plans, tiers and feature access

How Arena OS decides what a business may use, and how a Super Admin configures it.
Migration: `db/migrations/0191_plan_tiers_universal_entitlements.sql`.

## 1. What StoreForge does (reference, read-only)

StoreForge (`D:\store-forge`) is a dashboard over a separate API; the entitlement rules live in that API, so only the client half is in the repo.

| Concern | StoreForge |
| --- | --- |
| Catalogue | Served by the API (`getPlanCatalog`): features grouped by a `group` string, plus limits with soft/hard values. The plan form renders whatever the API returns, so a new capability appears with no UI change. |
| Plan form | One page: code (permanent), name, description, currency, monthly/yearly price, trial days, sort order, default flag, an "unrestricted" switch, a checkbox per feature, soft/hard limits. |
| Entitlement shape | Flat: one boolean per feature per plan. **No tiers, no inheritance, no universal list.** |
| Enforcement | API `FeatureGuard` refuses calls; the dashboard only displays (`featureAccess()` → `enabled / inactive / missing / unknown`, where `unknown` is treated as denied). Locked nav entries open an upgrade dialog. |
| Overrides | Per-organisation feature/limit exceptions that win over the plan and are audited. |

**Reused:** catalogue-driven form, "unknown = denied", display-only checks backed by server enforcement, permanent plan code, price/trial/sort fields, limits.
**Adapted:** StoreForge's API-side catalogue becomes a code registry (Arena OS has no separate API); flat booleans become cumulative tiers + a universal list; locked-with-dialog nav becomes hidden nav plus a restricted-access page.

## 2. What Arena OS already had (and kept)

M16 (migrations 0079–0086) already provided `plans`, `plan_entitlements` (key → JSON scalar), `tenant_subscriptions`, dunning/lapse rules, a fail-closed guard (`lib/platform/entitlement-guard.ts`), page gates, limit checks with a per-tenant advisory lock, and the Razorpay mapping. This work **extends** that; it does not replace it. Every existing `module.*` key and `max_*` limit keeps its meaning.

## 3. The model

```
effective = universal  ∪  every plan with tier ≤ the tenant's tier  ∪  the tenant's own plan
```

* `plans.tier` (integer, nullable). `NULL` = off the ladder: inherits nothing, inherited by nothing (the Grandfathered plan, retired plans, one-offs).
* `universal_entitlements(key)` — module keys every **live** subscription receives.
* Modules only ever add. A higher tier's `false` never removes a lower tier's grant.
* Limits are not unioned: the nearest definition wins (own plan, else the highest lower tier that says anything). `null` = unlimited is a definition.
* Retired lower tiers stay on the ladder so a business keeps what it was given.
* No plan name or code appears in authorization logic; only `tier`.

Where it lives:

| File | Role |
| --- | --- |
| `lib/platform/features/registry.ts` | The one catalogue: modules, features, limits, labels, descriptions, dependencies (`requires`). |
| `lib/platform/features/resolve.ts` | Pure resolver (`resolveEffective`, `breakdownPlan`). Used by the guard **and** the admin preview. |
| `lib/platform/features/catalogue.ts` | Loads the ladder + universal list (owner connection, per-request cache). |
| `lib/platform/entitlements.ts` | `readEntitlements` — live-subscription + clock checks, then the resolver. |
| `lib/platform/entitlement-guard.ts` | `requireEntitlement`, `hasEntitlement`, `requireFeaturePage`, limits (unchanged semantics). |
| `lib/actions/plan-catalogue.ts` | `savePlan`, `setUniversalFeatures`, `reorderPlanTiers` — one transaction each, catalogue advisory lock, dependency check across **all** plans. |

### Effective access

`subscription entitlement AND user role AND tenant/subscription status`. The guard order is unchanged: role guard → `requireEntitlement` → business logic + RLS. Universal features are applied only after the live-subscription and expiry/dunning checks pass, so they cannot revive a cancelled, expired, lapsed or suspended account.

### Caching

Memoised per request (React `cache`), reading two small indexed queries. A cross-request cache was deliberately **not** added: a stale entry would keep a removed feature working, and per-request freshness makes invalidation trivially reliable (an edit is visible to the next request on every instance).

### Upgrades, downgrades, data

Access is recomputed from rows on every request; nothing is stored per tenant, so changing plan, tier order, plan features or the universal list takes effect immediately and reversibly. No action deletes tenant data. Denial blocks *entering* a module or *creating* limited items; existing rows stay readable and an over-limit business simply cannot add more (existing limit behaviour).

## 4. Feature catalogue

The catalogue **mirrors the dashboard sidebar**: its modules are the sidebar sections (Dashboard, Booking Management, Employee Management, Kitchen Management, Billing Management, Website Management, Configuration) and each sidebar page is a feature a plan can include. A few capabilities that live inside a page (kitchen display, printing, floor sections, waitlist) are listed under their section too.

Always on, never selectable: Overview, Business Profile, Billing (a business must always be able to see its plan and upgrade) and My Payslips.

Adding a page to the sidebar with a `module` key and listing that key in `registry.ts` is all it takes for it to appear in the plan editor; `scripts/test-plan-tiers.ts` fails if the sidebar and registry drift apart.

Enforcement per feature: sidebar entry hidden, page redirects to the restricted-access screen (a segment `layout.tsx` or the page itself via `gatePage`), and the staff-facing server actions refuse (`requireEntitlement`). Actions are guarded for: attendance, tasks, resources, staff, menu & modifiers, pricing/offers (tax, happy hours, promo codes, loyalty), payments setup, roster, memberships, website, messaging, plus the 13 modules gated before. Bookings, sessions, customers, kitchen/orders, reports and working hours are gated at the page level only (their server code is shared with public booking and automatic flows); see Known gaps.

Migration 0191 writes every newly selectable feature onto the entry tier and onto off-ladder plans, so nothing changes for existing businesses until the Super Admin un-ticks features on the entry plan.

### Reports and ledgers (migration 0201)

Reports are not one switch. Each report page is its own feature, defined once in `lib/reports/catalogue.ts` (route ↔ key) and listed in the registry under a **Reports** group, which is only a heading in the plan editor — it has no key and grants nothing:

| Key | Page |
| --- | --- |
| `reports.revenue_bookings` | `/dashboard/reports` |
| `reports.food_memberships` | `/dashboard/reports/sales` |
| `reports.restaurant` | `/dashboard/reports/restaurant` (restaurants only) |
| `reports.profit_loss` | `/dashboard/reports/pnl` |
| `reports.employees` | `/dashboard/reports/employees` |
| `reports.payroll_cost` | `/dashboard/reports/payroll` |
| `reports.events` | `/dashboard/reports/events` |

The Tips report keeps its own gate (`module.tips`). The Expenses ledger (`module.expenses`) and the Other income ledger (`module.other_income`) are separate features.

Enforcement, per report: the tab and sidebar entry are hidden (the Reports entry appears only while at least one report is available, and links to the first), the page redirects to the restricted-access screen, and the reader refuses with `EntitlementError`. The dashboard Overview shows revenue/bookings figures only with `reports.revenue_bookings` and the month's net only with `reports.profit_loss`; it uses the un-gated `load*` readers after checking those keys itself. The opening balance on the P&L is saved under `reports.profit_loss`.

**Adding a report:** one row in `REPORT_PAGES`, one `FEATURES` entry with `group: 'reports'`, the page gate and the reader gate. The plan editor, comparison table, billing page and sidebar need no change; `scripts/test-plan-tiers.ts` fails if the catalogue and registry drift apart.

**Compatibility:** 0201 gives every plan (and the universal list) the matching new keys wherever it held `module.reports` (six reports), `module.events` (`reports.events`) or `module.expenses` (`module.other_income`), so nobody loses access. The legacy `module.reports` rows stay in place, unread (`RETIRED_FEATURE_KEYS`), so rolling the code back needs no data restore.

### Pricing comparison (migration 0206)

The pricing section of the landing page is one comparison table: plans across the top (price, billing-period switch, call to action), feature categories as expandable headings, features as rows with a tick under each plan that includes them, plus search, Expand all and Collapse all. On a narrow screen it keeps its columns and scrolls sideways under a pinned feature column.

**Presentation only.** `plan_display_groups` (a heading) and `plan_display_items` (a row: a registry feature key, an optional display label, order, visibility) hold how the table is organised, edited at `/admin/plans/comparison`. A row *names* an entitlement key; nothing creates, renames or changes one, no authorisation code reads these tables, and plans, tiers, prices, billing and Razorpay are not touched. A tick is `entitlements[key] === true` on the plan's own resolved entitlements (the same set and the same strict rule the guard uses), so no layout can grant or remove access — `scripts/test-plan-comparison.ts` checks that rename, reorder, relabel and hide leave every tick where it was.

**Admin:** the categories are the existing catalogue modules (there is no "new category" or "delete category"): rename, hide and drag-reorder them. Within a category, relabel a feature (the feature's own name is shown beside the label and cannot be edited), drag to reorder, move it to another category, or hide it. Hiding is the one way to take a feature off the page, and it keeps the row's label and position. A catalogue feature that is in no category (a newly introduced one) is placed by the editor into the category that already holds its module's features, shown as an unsaved change with a notice, so it can be reviewed, relabelled or hidden and is never forgotten. Edits are made on a local copy and saved once in one transaction (`saveComparisonLayout`); a save made from a copy someone else has since changed is refused.

**Custom words instead of a tick:** for a feature row (including the dashboard row, where they replace the version name), an administrator can type words per plan ("Daily summary", "Weekly report" — up to 40 characters) that appear in place of the tick (editor: the **Text** button on the row; table `plan_display_item_texts`, migration 0209). They are shown only for a plan that really includes the feature — text stored for a plan without it is ignored and that plan still shows "not included" — so a message can describe a feature but never claim one. Search matches the words.

**Customer management row:** likewise one row for the three customer features, reading "Basic list", "Full CRM", "Full CRM + Loyalty" (or "Basic list + Loyalty" / "Loyalty only") per plan, worked out from the plan's real `customers.*` features. Display only (a pseudo key, `customers.management_level`, that no plan grants); the features themselves are unchanged and still enforced as before. Custom text per plan works on it like any row.

**Dashboard row:** the Overview's twelve widgets are not listed one by one. The table has a single "Dashboard overview" row whose cell for each plan reads Basic, Business, Advanced or Executive: the highest preset whose widgets the plan fully includes ("Custom" if it has some widgets but not all of Basic). It is computed from the plan's real widget features; the row is display only (a pseudo key, `dashboard.overview_level`, that no plan grants) and the plan editor still lets you tick widgets individually. To word a version differently (e.g. Basic → "Simple dashboard overview"), use the row's **Text** button like any other row: custom text for a plan replaces the version name in that cell.

**Defaults:** with nothing saved, the page uses a layout derived from the catalogue (its modules as headings, every feature under its module), so it is complete before anyone configures it and a new feature appears by itself until a layout is saved. "Default layout" in the editor clears the saved layout. If the layout tables cannot be read (e.g. mid-deploy) the page falls back to the same derived layout rather than failing.

**Retired:** the plan cards, the "View full details" dialog and the old billing pills, and the per-plan **card points** (`plans.highlights` and `plans.highlights_heading`) entirely — the editor section, the card preview, the "mentions a feature the plan lacks" warning and the columns themselves (migration 0207, destructive: the text is deleted, nothing authorises from it). The plan editor keeps the description, the call-to-action button and a "what access this plan grants" panel. Usage limits (branches, staff, resources) are rows of the comparison layout like any other: they show as values (a number or "Unlimited") and can be relabelled, hidden, reordered and moved between categories in the editor. With no saved layout they sit in a "Usage limits" category at the end; a layout saved before this has none, so the public table still adds that category itself until the editor places and saves them.

### Dashboard Overview widgets (migration 0205)

The Overview is one implementation driven by data. `lib/dashboard/widgets.ts` lists the 12 widgets (key, label, role, the reports it reads, the data it needs) and the row layout; `planOverview()` turns a plan and a role into what to draw; `lib/dashboard/plan.ts` supplies the plan from the entitlement system; the page renders that and loads only the data the visible widgets declare (`money.current`, `money.previous`, `money.month`, `ops.*`). The registry derives its `dashboard.*` features from the same list, so there is no second copy of the labels or dependencies.

A widget shows when: its own feature is on, the features it `requires` are on (the revenue widgets need `reports.revenue_bookings`, Net this month needs `reports.profit_loss` — enforced by the plan editor, the server and again at render), and the role allows it (money, trend and Team today are owner/manager only). Hidden widgets leave no hole: empty cells collapse and the rest widen, and the key-figure strip is as wide as the cards it has. "Today at a glance" stands in for the revenue cards when none show, as the page always did.

**Presets** (Basic ⊂ Business ⊂ Advanced ⊂ Executive) are buttons in the plan editor that tick a set of widgets; nothing records which was used. Admins can change any widget afterwards, the matching preset is highlighted only while the selection equals it, and "Custom selection" shows otherwise. Business and above add the reports their widgets need, with a notice. Basic = Today at a glance, Needs attention, Right now. Business adds the revenue, bookings and occupancy cards, Revenue trend and Team today. Advanced adds Revenue by source, Peak hours and Most used resources. Executive adds Net this month (everything).

**Compatibility:** 0205 grants revenue widgets wherever a plan already holds `reports.revenue_bookings`, Net this month wherever it holds `reports.profit_loss`, and the operational widgets to the entry tier and off-ladder plans, so every business sees the dashboard it sees today. Presets only nest because modules only add up the tiers; a plan wanting an unrelated mix ticks it directly or sits off the ladder.

### Customer Management (migration 0204)

Three independent features under a **Customer Management** group (a heading only; it has no key): `customers.basic_list`, `customers.crm`, `customers.loyalty` (`lib/customers/features.ts` names them).

| Feature | What it unlocks |
| --- | --- |
| `customers.basic_list` | The Customers sidebar entry and directory, name/phone search, quick-create, and a profile showing name and contact. |
| `customers.crm` | The rest of the profile: details, booking history, visit and spending stats, wallet history and top-up, notes, tags (and the Tags column in the directory). |
| `customers.loyalty` | The loyalty settings page, earning and redeeming points on bills, the Loyalty block on a profile, and the points shown in the customer portal. |

**The one dependency:** `customers.crm` requires `customers.basic_list`, because a profile is reached through the directory. It is declared in the registry, so the plan editor adds the list visibly (with a notice) and the server rejects a plan that has CRM without it. Nothing else is implied: CRM never grants Loyalty, Loyalty never grants CRM, and Loyalty needs no other feature (billing and settings do not go through the list; only the per-customer points history is on the profile, which needs the list to be reached).

**Enforcement:** the directory and profile readers refuse without `customers.basic_list` and return only the sections the plan includes (`access` on the profile data), so the UI cannot show what the server did not load. Create-customer needs the list; note, tag and wallet top-up actions need CRM; the loyalty settings action needs Loyalty. Billing earns and redeems through one function, `loadLoyaltyRule`, which switches the programme off for a plan without Loyalty (no earning, no redeeming, no redeem control at the till); a voided invoice still returns redeemed points. The portal hides points, tiers and loyalty history likewise.

**Compatibility:** 0204 copies every `module.customers` grant (plans and universal list) onto all three keys, and every earlier loyalty grant (`pricing.loyalty`, `module.pricing_offers`) onto `customers.loyalty`. Nothing is read or written in customer, note, wallet or loyalty tables; balances and history are untouched and show again when a feature returns. The old rows stay, unread. `pricing.loyalty` (added in 0203) is retired in favour of `customers.loyalty`, so the loyalty settings have one switch.

### Pricing & Offers (migration 0203)

Four independent features, each one tab of the Pricing & Offers section: `pricing.tax_rates`, `pricing.happy_hours`, `pricing.promo_codes` (Loyalty, the fourth tab, is `customers.loyalty` since 0204; shown with Weekday / weekend pricing under the **Pricing** group in the plan editor). The sidebar entry appears while at least one is included and links to the first; the tab strip lists only the included ones; `/dashboard/settings/pricing` opens the first included page. Each page has its own segment gate and each write action its own `requireEntitlement`. Only configuration is gated: tax-rate lists still feed menu, resource and invoice forms, and existing happy hours, promo codes and loyalty settings keep applying at billing, exactly as before. 0203 copies the old `module.pricing_offers` grant (plans and universal list) onto all four keys, so nothing changes until a plan un-ticks one; the legacy rows stay, unread.

### Weekday / weekend pricing (`pricing.weekday_weekend`, migration 0202)

Listed under a **Pricing** group in the plan editor next to Pricing & offers. With the feature: managers set a weekend rate per resource type (and an extra-player weekend rate) and choose the weekend days. Without it:

* the weekend-days form and the weekend-rate inputs are hidden (a note links to the plans page), and `upsertResourceType` / `saveWeekendDays` refuse with an `EntitlementError`;
* pricing falls back to the weekday rate on every day. This is enforced once, in `loadWeekendDays` (`lib/settings/business-profile.ts`), which every pricing path (public availability, bookings, walk-ins, the wizards) calls; it returns no weekend days when the plan lacks the feature, so there is no per-call-site check to forget;
* nothing is deleted or overwritten: editing a type on such a plan leaves its stored weekend rates alone, and they apply again once the plan includes the feature.

0202 writes the key onto the entry tier and off-ladder plans, so every plan that had weekend pricing keeps it; existing bookings keep the rate frozen on their slots.

## 5. Super Admin

* `/admin/plans` — tier ladder (reorder with arrows), live subscriber count, effective feature count, comparison matrix of what each plan really includes, Razorpay linking.
* `/admin/plans/new`, `/admin/plans/[id]` — details, tier position, searchable grouped feature picker (inherited and universal rows are locked and labelled), limits, live preview (universal / from each lower plan / new in this plan), confirmation before saving a change that removes features from live businesses.
* `/admin/plans/universal` — the universal list, with the same impact confirmation.

## 6. Business side

* Billing page lists every module grouped, "Included with every plan / Included / Available on Growth", and plan cards show effective features.
* Plan-gated pages redirect to `/dashboard/upgrade?feature=…`, a restricted-access page naming the feature and the lowest plan that includes it.
* Public pricing cards show effective (inherited) features.

## 7. Known gaps

* Bookings, sessions, customers, kitchen tickets/orders, reports and working hours are enforced at sidebar and page level, not in every server action, because the same code serves public booking and automatic flows.
* Automatic booking SMS sending is not gated by `module.messaging` (its send path and tests assume plan-less tenants); only the settings page and actions are.
* Benefits of already-sold memberships still apply at billing when `module.memberships` is off; selling and managing is gated.
* DB-backed integration checks (tenant isolation, RLS on the new table, upgrade/downgrade through real subscriptions) were not run: the configured database is the shared remote one and 0191 has not been applied to it.
* No audit-log entry for catalogue edits (the audit table is tenant-scoped).
