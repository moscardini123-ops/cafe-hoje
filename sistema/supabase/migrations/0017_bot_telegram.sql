-- Bot do Telegram: quem escreve, conversa pendente e aplicação de ações em nome de um usuário.

-- usuario_ativo passa a aceitar um usuário definido pelo servidor (bot), além do JWT
create or replace function public.usuario_ativo()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare uid uuid := coalesce(auth.uid(), nullif(current_setting('app.usuario', true), '')::uuid);
begin
  if uid is null or not exists (select 1 from public.perfis where id = uid and ativo) then
    raise exception 'Usuário sem acesso';
  end if;
  return uid;
end $$;

create table if not exists public.telegram_usuarios (
  chat_id bigint primary key,
  nome_telegram text not null default '',
  perfil_id uuid references public.perfis(id) on delete set null,   -- null = ainda não liberado
  local_padrao uuid references public.locais(id),
  criado_em timestamptz not null default now(),
  ultimo_contato timestamptz not null default now()
);
create table if not exists public.telegram_conversas (
  chat_id bigint primary key references public.telegram_usuarios(chat_id) on delete cascade,
  pendente jsonb,
  historico jsonb not null default '[]'::jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.telegram_usuarios enable row level security;
alter table public.telegram_conversas enable row level security;
create policy "telegram_usuarios: gestor" on public.telegram_usuarios for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
create policy "telegram_conversas: gestor lê" on public.telegram_conversas for select to authenticated using (public.eh_gestor());

-- Aplica uma lista de ações em nome de um perfil. Só o servidor (service_role) pode chamar.
create or replace function public.bot_aplicar(p_usuario uuid, p_acoes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb; r jsonb := '[]'::jsonb; papel text; res numeric; v uuid; nome text;
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor pode aplicar ações do bot'; end if;
  perform set_config('app.usuario', p_usuario::text, true);
  for a in select * from jsonb_array_elements(p_acoes) loop
    select i.nome into nome from public.insumos i where i.id = (a->>'insumo_id')::uuid;
    begin
      if a->>'tipo' = 'compra' then
        v := public.registrar_entrada((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce((a->>'custo_unitario')::numeric, 0),
               (a->>'validade')::date, null, coalesce(a->>'observacao', 'via Telegram'), null, 'via Telegram', 'compra', (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'compra', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric);
      elsif a->>'tipo' = 'transferencia' then
        res := public.transferir((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'origem_id')::uuid, (a->>'destino_id')::uuid, coalesce(a->>'observacao', 'via Telegram'));
        r := r || jsonb_build_object('ok', true, 'tipo', 'transferencia', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res);
      elsif a->>'tipo' = 'saida' then
        res := public.registrar_saida((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce(a->>'motivo', 'outro'), coalesce(a->>'observacao', 'via Telegram'), null, (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'saida', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res);
      elsif a->>'tipo' = 'contagem' then
        res := public.ajustar_para_contado((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, (a->>'custo_unitario')::numeric, 'Contagem via Telegram');
        r := r || jsonb_build_object('ok', true, 'tipo', 'contagem', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'diferenca', res);
      else
        r := r || jsonb_build_object('ok', false, 'erro', 'tipo desconhecido', 'insumo', nome);
      end if;
    exception when others then
      r := r || jsonb_build_object('ok', false, 'erro', sqlerrm, 'insumo', nome, 'tipo', a->>'tipo');
    end;
  end loop;
  return r;
end $$;
revoke execute on function public.bot_aplicar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bot_aplicar(uuid, jsonb) to service_role;
