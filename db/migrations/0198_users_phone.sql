-- ============================================================================
-- Arena OS — 0198 optional mobile number on a user account
--
-- "Book a demo" lets a visitor create a plain account (name, email, mobile,
-- password) with no workspace. The mobile number belongs to the person, so it
-- lives on users; it prefills the demo booking form. Stored as E.164, e.g.
-- +919876543210. Nullable: every existing account simply has none.
--
-- users is owner-connection only (not granted to arena_app), so this adds no
-- tenant-visible surface. Idempotent and reversible.
-- ============================================================================
alter table public.users
  add column if not exists phone text
  check (phone is null or phone ~ '^\+[0-9]{8,15}$');

-- ROLLBACK (manual):
-- alter table public.users drop column if exists phone;
