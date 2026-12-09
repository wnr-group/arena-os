-- ============================================================================
-- Arena OS — 0187 message_log: look up a message by the gateway's id (M42 / ticket 4)
--
-- Delivery-status callbacks identify a message only by the id MSG91 returned
-- when it was sent. Not unique: the index just makes that lookup cheap.
-- Purely additive.
-- ============================================================================
create index if not exists idx_message_log_provider_id
  on public.message_log (provider_message_id)
  where provider_message_id is not null;
