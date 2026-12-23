# Messaging (M42) — rollout notes

Booking confirmation / cancellation messages: WhatsApp first (1 credit), SMS as backup (2 credits), prepaid credits, topped up by hand by the platform admin.

## 1. Migration order
Apply in order, before deploying the code that reads them:
1. `0186_messaging_credits.sql` — tables, ledger, reserve/release/credit functions. Additive; backfills a settings row (disabled, 0 credits) for every tenant.
2. `0187_message_log_provider_index.sql` — index for callback lookups. Additive.
3. `0190_branch_city.sql` — nullable `branches.city`, shown in the SMS as "Business, City". Additive; existing rows stay NULL (the SMS then names the business alone). Apply it before deploying the code that reads it, or `loadContext` fails and no message is sent.

`npm run db:migrate`. Nothing sends until a business is enabled **and** funded, so deploying is safe.

## 2. Environment variables (production)
Anything missing → that channel is skipped and logged "not configured"; nothing is charged.

| Var | Purpose |
|---|---|
| `MSG91_AUTH_KEY` | shared with OTP |
| `MSG91_WA_NUMBER`, `MSG91_WA_NAMESPACE` | WhatsApp integrated number + template namespace |
| `MSG91_WA_TEMPLATE_CONFIRMED`, `_CANCELLED` | approved WhatsApp template names |
| `MSG91_SMS_TEMPLATE_CONFIRMED`, `_CANCELLED` | MSG91 flow template ids of the two DLT templates (see below) |
| `MSG91_WEBHOOK_SECRET` | shared secret the callback sends in a header (required for the webhook) |

SMS is configured by `MSG91_AUTH_KEY` plus the two template ids, nothing else. `MSG91_SMS_SENDER` and `MSG91_SMS_ENTITY_ID` are no longer read: the header and the DLT entity are linked to the flow inside MSG91.

**SMS template ids** (set them as env vars; they are not hard-coded):

| Event | Env var |
|---|---|
| Booking confirmed | `MSG91_SMS_TEMPLATE_CONFIRMED` |
| Booking cancelled | `MSG91_SMS_TEMPLATE_CANCELLED` |

The ids come from the MSG91 dashboard (Flow → template) and are kept out of the repo.

**SMS request and variables.** `POST https://control.msg91.com/api/v5/flow/` with `authkey` in a header and the body `{ template_id, short_url: "0", recipients: [{ mobiles, var1…var5 }] }`. Success means HTTP 200 **and** `type: "success"` in the body. The variables are the same, in the same order, for both templates, each at most 40 characters:

| Var | Value |
|---|---|
| `var1` | customer's first name (`Customer` when blank) |
| `var2` | booking number |
| `var3` | `<business>, <city>`; just `<business>` when the branch has no city. Too long → the business name is cut, never the city |
| `var4` | first resource, plus ` +N` when the booking has more |
| `var5` | `18 Dec 2026, 6:30 to 7:30 PM` in the business's timezone (start of the first slot to end of the last; start only when there is no end) |

The mobile number is sent as `91` + 10 digits; anything else is not sent and the failure is logged. The SMS wording is registered at MSG91; `SMS_TEMPLATE_TEXT` in `lib/messaging/text.ts` mirrors it and must be changed together with the template, never on its own. The WhatsApp variable order (name, booking no., time) must match its approved template exactly.

**City.** The owner sets it in Settings → Business profile → City (optional). It is stored on the business's primary branch (`branches.city`) and read from the booking's branch when a message is sent.

**SMS logging.** Each send logs one `[msg91-sms]` line with the booking id, the HTTP status, MSG91's response and the phone masked to its last 4 digits. The auth key is never logged (and is redacted from MSG91's response if it is echoed back).

## 3. MSG91 delivery-callback URL
Register for both WhatsApp and SMS delivery reports:

    https://<production-host>/api/webhooks/msg91

and have MSG91 send the secret as a request header on every callback:

    x-webhook-token: <MSG91_WEBHOOK_SECRET>      (or  Authorization: Bearer <MSG91_WEBHOOK_SECRET>)

Do not put the secret in the URL (`?token=`): it is refused, and a URL ends up in access logs. If you previously registered a `?token=` URL, re-register the callback with the header before deploying this version, or delivery reports will stop being applied (every callback returns 401).

Wrong or missing token → 401; unknown message id → 404 (so MSG91 retries a callback that raced our write); everything else 200.

**Verify the header is really sent — before enabling any business.** MSG91's docs say webhooks support custom headers, but a callback that arrives without the header gets a 401 and delivery reports and the SMS backup silently stop. Check it once per webhook (WhatsApp and SMS):
1. Register the callback with the `x-webhook-token` header as above.
2. Send a test message to your own phone.
3. Confirm the callback was accepted: the message's `message_log` row moves to `delivered` (or `failed`), and the host logs show a 200 on `/api/webhooks/msg91`, not a 401.
4. If you see a 401, MSG91 is not sending the header. Re-check the header name and value in the webhook form, or try the `Authorization: Bearer` form. Do not fall back to `?token=`.

**`crqid` matching.** Each WhatsApp send includes our `message_log` id as `crqid` (and `CRQID`: MSG91's own help pages spell the request key both ways). MSG91's WhatsApp webhook help page documents `crqid` in the callback payload (sample: `crqid`, `requestId`, `customerNumber`, `eventName`, `uuid`, `ts`), and the callback parser reads `crqid` / `CRQID` and takes the status from `eventName` (or `status`). **A live echo has not been observed yet.** During the pilot test, find the `[msg91-callback] fields:` log line for a WhatsApp callback and confirm `crqid` is listed. Nothing depends on it: the callback is matched by MSG91's request id first, and by `crqid` only for a row that never got its provider id saved (UUID-validated, WhatsApp rows only, never a row that already has a different provider id). SMS carries no crqid, so an SMS callback is matched by the request id alone.

## 4. Pilot (one business first)
1. Deploy with the env vars set. No business is enabled yet. Complete the callback header check in section 3 first.
2. Admin → Messaging: for the pilot business, turn **platform enabled** on, top up (e.g. 50 credits), and have the owner switch theirs on in Settings → Messaging.
3. On a real phone, for the pilot business, create a booking (confirmed) and cancel it (cancelled):
   - WhatsApp path: both messages arrive on WhatsApp; each costs 1 credit.
   - SMS path: temporarily break the WhatsApp template env var (or use a number without WhatsApp); both arrive by SMS; each costs 2 credits (1 reserved and released, then 2).
4. Reconcile: ledger vs MSG91's report. For the pilot tenant, `sum(messaging_credit_ledger.credits)` must equal `credit_balance`, and the count of `sent`/`delivered` rows in `message_log` must equal messages in MSG91's report (credits = 1 × WhatsApp + 2 × SMS).
5. Watch for a few days: `message_log` rows with status `failed`, or `skipped` with `not_configured`.
6. Only then enable other businesses, one by one, from the admin panel. **Rollback** at any time: turn platform enabled off — the next reserve is refused and nothing more is sent or charged.

## 5. Known behaviours
- Sending happens after commit via `after()`; a crash between claiming a message and sending leaves its row `queued` (never auto-retried, never double-sent).
- **Stalled messages are never auto-refunded.** The sweep (`/api/cron/sweep-messages`, every 5 minutes) parks a row that stayed `queued` over 15 minutes as `failed` with reason `stalled` and leaves its credit reserved, because it cannot tell "never sent" from "sent but not recorded". It logs `[messaging] STALLED <channel> message <id> (tenant, booking, created)`. A WhatsApp callback carrying our `crqid` settles it by itself (delivered keeps the charge, failed releases it, once). Otherwise reconcile by hand: look the message up in MSG91's report, and for one that really did not go out give the credit back with an admin `adjustment` (SMS stalls are always manual). A send that definitely failed is still refunded immediately. A stalled row never triggers an SMS.
- **SMS backup recovery.** A confirmed WhatsApp failure sends the SMS straight away (retried up to 3 times if the database hiccups). If that task is lost, the sweep finds the failed WhatsApp row with no SMS row and sends it once the failure is 2 minutes old, measured from when the failure was recorded (`updated_at`), for failures up to a day old. The SMS row's unique key keeps it once-only. Needs Vercel Pro (sub-daily cron).
- Not messaged: backdated entries, unpaid online bookings (sent on payment), expired unpaid holds, event resource blocks, no-show, check-in, reschedule.

## 6. Tests
- `npm run test:msg91-sms` (part of `test:unit`) — phone rules, the five variables, City validation and the exact request body, with a stubbed `fetch`. No database, no network.
- `npm run test:messaging` (also part of `test:db`) — needs `DATABASE_URL` and `DATABASE_URL_OWNER`, and migration `0190` applied. No real HTTP calls.
- `npm run test:sms -- <phone>` — sends each SMS template once, for real, to one phone, using the sample values (Santu, BK-20261218-001, Playzone, Chennai, PS5 Station 1, 18 Dec 2026, 6:30 to 7:30 PM). Add `--dry-run` to print the variables and the message without sending. Use it to check the wording on a handset before enabling any business.
