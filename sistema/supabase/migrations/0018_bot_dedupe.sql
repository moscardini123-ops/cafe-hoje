-- Evita processar duas vezes a mesma mensagem quando o Telegram reenvia o update.
alter table public.telegram_conversas add column if not exists ultimo_update_id bigint;
