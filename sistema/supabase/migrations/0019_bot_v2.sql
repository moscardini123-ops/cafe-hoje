-- Bot v2: produção por ficha técnica, grupos do Telegram, preferências de aviso.

-- Grupos: a conversa é do chat (grupo), quem escreve é um usuário; a FK antiga não serve mais.
alter table public.telegram_conversas drop constraint if exists telegram_conversas_chat_id_fkey;
alter table public.telegram_conversas add column if not exists tipo text not null default 'private';
alter table public.telegram_conversas add column if not exists titulo text not null default '';
alter table public.telegram_usuarios add column if not exists avisos boolean not null default false;             -- recebe alertas diários
alter table public.telegram_usuarios add column if not exists lembrete_contagem boolean not null default false;  -- recebe lembrete de contagem na segunda

-- Produz N porções de um produto com ficha técnica, baixando os insumos (e os preparos da casa, recursivamente).
create or replace function public.produzir(p_produto uuid, p_quantidade numeric, p_local uuid default null, p_observacao text default '', p_nivel int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rend numeric; r record; usar numeric; faltou numeric; res jsonb := '[]'::jsonb; nome_prod text; v_local uuid := coalesce(p_local, public.local_padrao());
begin
  perform public.usuario_ativo();
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_nivel > 6 then return res; end if;
  select f.rendimento, p.nome into rend, nome_prod from public.fichas f join public.produtos p on p.id = f.produto_id where f.produto_id = p_produto;
  if rend is null then raise exception 'Produto sem ficha técnica'; end if;
  for r in select fi.quantidade_base, fi.insumo_id, fi.sub_produto_id from public.ficha_itens fi where fi.produto_id = p_produto and fi.opcao_id is null loop
    usar := r.quantidade_base * p_quantidade / rend;
    if r.insumo_id is not null then
      faltou := public.registrar_saida(r.insumo_id, usar, 'producao', coalesce(nullif(p_observacao, ''), 'Produção: ' || nome_prod), null, v_local);
      res := res || jsonb_build_object('insumo', (select nome from public.insumos where id = r.insumo_id), 'unidade', (select unidade from public.insumos where id = r.insumo_id), 'quantidade', round(usar, 3), 'faltou', coalesce(faltou, 0));
    elsif r.sub_produto_id <> p_produto then
      res := res || public.produzir(r.sub_produto_id, usar, v_local, p_observacao, p_nivel + 1);
    end if;
  end loop;
  return res;
end $$;
grant execute on function public.produzir(uuid, numeric, uuid, text, int) to authenticated;

create or replace function public.bot_aplicar(p_usuario uuid, p_acoes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb; r jsonb := '[]'::jsonb; papel text; res numeric; resj jsonb; v uuid; nome text; obs text;
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor pode aplicar ações do bot'; end if;
  perform set_config('app.usuario', p_usuario::text, true);
  for a in select * from jsonb_array_elements(p_acoes) loop
    obs := coalesce(a->>'observacao', 'via Telegram');
    if a->>'tipo' = 'producao' then
      select p.nome into nome from public.produtos p where p.id = (a->>'produto_id')::uuid;
    else
      select i.nome into nome from public.insumos i where i.id = (a->>'insumo_id')::uuid;
    end if;
    begin
      if a->>'tipo' = 'compra' then
        v := public.registrar_entrada((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce((a->>'custo_unitario')::numeric, 0),
               (a->>'validade')::date, null, obs, a->>'nota_foto', obs, 'compra', (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'compra', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric);
      elsif a->>'tipo' = 'transferencia' then
        res := public.transferir((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'origem_id')::uuid, (a->>'destino_id')::uuid, obs);
        r := r || jsonb_build_object('ok', true, 'tipo', 'transferencia', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res);
      elsif a->>'tipo' = 'saida' then
        res := public.registrar_saida((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce(a->>'motivo', 'outro'), obs, null, (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'saida', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res);
      elsif a->>'tipo' = 'contagem' then
        res := public.ajustar_para_contado((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, (a->>'custo_unitario')::numeric, obs);
        r := r || jsonb_build_object('ok', true, 'tipo', 'contagem', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'diferenca', res);
      elsif a->>'tipo' = 'producao' then
        resj := public.produzir((a->>'produto_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, obs);
        r := r || jsonb_build_object('ok', true, 'tipo', 'producao', 'insumo', nome, 'quantidade', (a->>'quantidade')::numeric, 'itens', resj);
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
