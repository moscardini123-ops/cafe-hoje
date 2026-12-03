-- Bot v3: desfazer o último lançamento, pedidos entre unidades, necessidade de produção, cadastro por mensagem.

alter table public.telegram_conversas add column if not exists ultimo_registro jsonb;   -- {em, perfil_id, autor, resumo}

-- Pedidos de uma unidade para o depósito ("preciso de 2 kg de açúcar no Córrego")
create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references public.insumos(id) on delete cascade,
  quantidade numeric(12,3) not null check (quantidade > 0),
  origem_id uuid not null references public.locais(id),
  destino_id uuid not null references public.locais(id),
  observacao text not null default '',
  pedido_por uuid references public.perfis(id),
  pedido_em timestamptz not null default now(),
  atendido_em timestamptz,
  atendido_por uuid references public.perfis(id),
  cancelado_em timestamptz
);
create index if not exists pedidos_abertos_idx on public.pedidos(destino_id) where atendido_em is null and cancelado_em is null;
alter table public.pedidos enable row level security;
create policy "pedidos: todos leem" on public.pedidos for select to authenticated using (public.usuario_ativo() is not null);
create policy "pedidos: gestor edita" on public.pedidos for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());

-- Quanto de cada insumo é preciso para produzir N porções (desce nos preparos da casa). Não grava nada.
create or replace function public.necessidade_producao(p_produto uuid, p_porcoes numeric, p_nivel int default 0)
returns table(insumo_id uuid, quantidade numeric) language plpgsql stable as $$
declare rend numeric; r record;
begin
  if p_nivel > 6 then return; end if;
  select rendimento into rend from public.fichas where produto_id = p_produto;
  if rend is null then raise exception 'Produto sem ficha técnica'; end if;
  for r in select fi.quantidade_base, fi.insumo_id as iid, fi.sub_produto_id from public.ficha_itens fi where fi.produto_id = p_produto and fi.opcao_id is null loop
    if r.iid is not null then
      insumo_id := r.iid; quantidade := r.quantidade_base * p_porcoes / rend; return next;
    elsif r.sub_produto_id <> p_produto then
      return query select * from public.necessidade_producao(r.sub_produto_id, r.quantidade_base * p_porcoes / rend, p_nivel + 1);
    end if;
  end loop;
end $$;
grant execute on function public.necessidade_producao(uuid, numeric, int) to authenticated;

-- Desfaz os movimentos feitos por um usuário num mesmo lançamento (mesmo instante de criação).
create or replace function public.bot_desfazer(p_usuario uuid, p_em timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare papel text; m record; res jsonb := '[]'::jsonb; l record;
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor pode desfazer'; end if;
  for m in select mv.*, i.nome as insumo_nome, i.unidade from public.movimentos mv join public.insumos i on i.id = mv.insumo_id
           where mv.criado_por = p_usuario and mv.criado_em between p_em - interval '2 seconds' and p_em + interval '2 seconds'
           order by mv.criado_em desc, mv.tipo asc loop   -- entradas antes das saídas: libera o lote da transferência antes de devolver
    if m.lote_id is not null then
      select * into l from public.lotes where id = m.lote_id;
      if m.tipo = 'entrada' then
        if l.quantidade_atual < m.quantidade - 0.0005 then
          raise exception 'Não dá para desfazer: parte de "%" já foi usada depois desse lançamento', m.insumo_nome;
        end if;
        update public.lotes set quantidade_atual = quantidade_atual - m.quantidade where id = m.lote_id;
      else
        update public.lotes set quantidade_atual = quantidade_atual + m.quantidade where id = m.lote_id;
      end if;
    end if;
    delete from public.movimentos where id = m.id;
    if m.lote_id is not null and m.tipo = 'entrada' then
      delete from public.lotes lo where lo.id = m.lote_id and lo.quantidade_atual <= 0.0005 and not exists (select 1 from public.movimentos x where x.lote_id = lo.id);
    end if;
    res := res || jsonb_build_object('insumo', m.insumo_nome, 'tipo', m.tipo, 'motivo', m.motivo, 'quantidade', m.quantidade, 'unidade', m.unidade);
  end loop;
  -- pedidos atendidos nesse lançamento voltam a ficar abertos
  update public.pedidos set atendido_em = null, atendido_por = null where atendido_por = p_usuario and atendido_em between p_em - interval '2 seconds' and p_em + interval '2 seconds';
  return res;
end $$;
revoke execute on function public.bot_desfazer(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.bot_desfazer(uuid, timestamptz) to service_role;

create or replace function public.bot_aplicar(p_usuario uuid, p_acoes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb; r jsonb := '[]'::jsonb; papel text; res numeric; resj jsonb; v uuid; v_nome text; obs text; agora timestamptz := now();
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor pode aplicar ações do bot'; end if;
  perform set_config('app.usuario', p_usuario::text, true);
  for a in select * from jsonb_array_elements(p_acoes) loop
    obs := coalesce(a->>'observacao', 'via Telegram');
    if a->>'tipo' = 'producao' or a->>'tipo' = 'planejamento' then
      select p.nome into v_nome from public.produtos p where p.id = (a->>'produto_id')::uuid;
    else
      select i.nome into v_nome from public.insumos i where i.id = (a->>'insumo_id')::uuid;
    end if;
    begin
      if a->>'tipo' = 'compra' then
        v := public.registrar_entrada((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce((a->>'custo_unitario')::numeric, 0),
               (a->>'validade')::date, null, obs, a->>'nota_foto', obs, 'compra', (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'compra', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'em', agora);
      elsif a->>'tipo' = 'transferencia' then
        res := public.transferir((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'origem_id')::uuid, (a->>'destino_id')::uuid, obs);
        if a->>'pedido_id' is not null then
          update public.pedidos set atendido_em = agora, atendido_por = p_usuario where id = (a->>'pedido_id')::uuid and atendido_em is null;
        end if;
        r := r || jsonb_build_object('ok', true, 'tipo', 'transferencia', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'saida' then
        res := public.registrar_saida((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce(a->>'motivo', 'outro'), obs, null, (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'saida', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'contagem' then
        res := public.ajustar_para_contado((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, (a->>'custo_unitario')::numeric, obs);
        r := r || jsonb_build_object('ok', true, 'tipo', 'contagem', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'diferenca', res, 'em', agora);
      elsif a->>'tipo' = 'producao' then
        resj := public.produzir((a->>'produto_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, obs);
        r := r || jsonb_build_object('ok', true, 'tipo', 'producao', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'itens', resj, 'em', agora);
      elsif a->>'tipo' = 'pedido' then
        insert into public.pedidos (insumo_id, quantidade, origem_id, destino_id, observacao, pedido_por)
        values ((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'origem_id')::uuid, (a->>'destino_id')::uuid, obs, p_usuario) returning id into v;
        r := r || jsonb_build_object('ok', true, 'tipo', 'pedido', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'pedido_id', v, 'em', agora);
      elsif a->>'tipo' = 'cancelar_pedido' then
        update public.pedidos set cancelado_em = agora where id = (a->>'pedido_id')::uuid and atendido_em is null;
        r := r || jsonb_build_object('ok', true, 'tipo', 'cancelar_pedido', 'insumo', v_nome, 'em', agora);
      elsif a->>'tipo' = 'cadastro' then
        update public.insumos set
          estoque_minimo = coalesce((a->>'estoque_minimo')::numeric, estoque_minimo),
          marca = coalesce(a->>'marca', marca),
          embalagem_qtd = coalesce((a->>'embalagem_qtd')::numeric, embalagem_qtd),
          embalagem_nome = coalesce(a->>'embalagem_nome', embalagem_nome),
          contar_semanal = coalesce((a->>'contar_semanal')::boolean, contar_semanal),
          nome = coalesce(nullif(a->>'novo_nome', ''), nome)
        where id = (a->>'insumo_id')::uuid;
        if nullif(a->>'codigo_barras', '') is not null then
          insert into public.codigos_barras (codigo, insumo_id, marca) values (a->>'codigo_barras', (a->>'insumo_id')::uuid, coalesce(a->>'marca', ''))
          on conflict (codigo) do update set insumo_id = excluded.insumo_id;
        end if;
        if nullif(a->>'preco_embalagem', '') is not null then
          perform public.definir_preco((a->>'insumo_id')::uuid, (a->>'preco_embalagem')::numeric / coalesce((a->>'embalagem_qtd')::numeric, (select coalesce(embalagem_qtd, 1) from public.insumos where id = (a->>'insumo_id')::uuid)));
        end if;
        r := r || jsonb_build_object('ok', true, 'tipo', 'cadastro', 'insumo', v_nome, 'em', agora);
      else
        r := r || jsonb_build_object('ok', false, 'erro', 'tipo desconhecido', 'insumo', v_nome);
      end if;
    exception when others then
      r := r || jsonb_build_object('ok', false, 'erro', sqlerrm, 'insumo', v_nome, 'tipo', a->>'tipo');
    end;
  end loop;
  return r;
end $$;
revoke execute on function public.bot_aplicar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bot_aplicar(uuid, jsonb) to service_role;

-- O papel também vale quando o servidor (bot) age em nome de um perfil (app.usuario).
create or replace function public.papel_atual()
returns text language sql stable security definer set search_path = public as $$
  select papel from public.perfis where id = coalesce(auth.uid(), nullif(current_setting('app.usuario', true), '')::uuid) and ativo
$$;
