-- 0026: travas do bot por conversa: uma mensagem por vez (fila) e carimbo da proposta pendente.
alter table public.telegram_conversas
  add column if not exists processando_em timestamptz,
  add column if not exists fila jsonb not null default '[]'::jsonb;
comment on column public.telegram_conversas.processando_em is 'Quando o bot começou a tratar uma mensagem deste chat; outras mensagens esperam na fila.';
comment on column public.telegram_conversas.fila is 'Mensagens do Telegram recebidas enquanto o bot tratava outra; são processadas em ordem logo depois.';
