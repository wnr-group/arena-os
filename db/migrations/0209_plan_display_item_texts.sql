-- ============================================================================
-- Arena OS — 0209 custom text for a feature row in the pricing comparison
--
-- A feature row normally shows a tick under every plan that includes it. This lets
-- a row show words instead for a given plan — "Daily summary", "Weekly report",
-- "Up to 5" — where the difference between plans is more than yes or no.
--
--   plan_display_item_texts   one row per (feature row, plan) with the text to show
--
-- DISPLAY ONLY, and it can only ever REPLACE A TICK. The text is shown only for a
-- plan that really includes the feature; a plan that does not still shows the
-- "not included" dash whatever text is stored. Nothing here grants or removes
-- access, and nothing reads these rows to authorise anything.
--
-- Public (anonymous) readers see the text of visible rows only (the row policy
-- applies to the lookup). Writes are owner-role only. Idempotent and reversible
-- (drop the table).
-- ============================================================================

create table if not exists public.plan_display_item_texts (
  item_id uuid not null references public.plan_display_items(id) on delete cascade,
  plan_id uuid not null references public.plans(id) on delete cascade,
  text    text not null check (length(btrim(text)) between 1 and 40),
  primary key (item_id, plan_id)
);

create index if not exists idx_plan_display_item_texts_plan on public.plan_display_item_texts (plan_id);

alter table public.plan_display_item_texts enable row level security;

-- Visible exactly when its row is (that lookup is itself subject to the row policy).
drop policy if exists plan_display_item_texts_select on public.plan_display_item_texts;
create policy plan_display_item_texts_select on public.plan_display_item_texts
  for select using (exists (select 1 from public.plan_display_items i where i.id = item_id));

grant select on public.plan_display_item_texts to arena_app;

-- ── ROLLBACK (manual) ───────────────────────────────────────────────────────
-- drop table if exists public.plan_display_item_texts;
