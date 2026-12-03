-- Bot v3.1: grupos também recebem avisos automáticos; gestor edita as preferências do grupo.
alter table public.telegram_conversas add column if not exists avisos boolean not null default false;
alter table public.telegram_conversas add column if not exists lembrete_contagem boolean not null default false;
alter table public.telegram_conversas add column if not exists local_padrao uuid references public.locais(id);

drop policy if exists "telegram_conversas: gestor edita" on public.telegram_conversas;
create policy "telegram_conversas: gestor edita" on public.telegram_conversas
  for update to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
