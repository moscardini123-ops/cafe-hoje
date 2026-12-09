-- Contagem com validade: "contei 4 tortas no freezer, validade 4 meses" grava a validade
-- no lote criado pelo ajuste e também nos lotes que já estavam lá (é o estoque todo daquele item naquele local).
drop function if exists public.ajustar_para_contado(uuid, numeric, uuid, numeric, text);
create or replace function public.ajustar_para_contado(p_insumo uuid, p_quantidade numeric, p_local uuid, p_custo numeric default null, p_nota text default '', p_validade date default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); saldo_atual numeric; dif numeric; custo_ref numeric; v_lote uuid;
begin
  if p_quantidade is null or p_quantidade < 0 then raise exception 'Quantidade inválida'; end if;
  select saldo, custo_medio into saldo_atual, custo_ref from public.v_estoque_local where id = p_insumo and local_id = p_local;
  custo_ref := coalesce(nullif(p_custo, 0), nullif(custo_ref, 0), (select ultimo_custo from public.insumos where id = p_insumo), 0);
  dif := p_quantidade - coalesce(saldo_atual, 0);
  if dif > 0 then
    insert into public.lotes (insumo_id, quantidade_inicial, quantidade_atual, custo_unitario, validade, nota, criado_por, local_id)
    values (p_insumo, dif, dif, custo_ref, p_validade, coalesce(nullif(p_nota, ''), 'ajuste de contagem'), uid, p_local) returning id into v_lote;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id)
    values (p_insumo, v_lote, 'entrada', 'ajuste_entrada', dif, custo_ref, 'contagem por lista', uid, p_local);
  elsif dif < 0 then
    perform public.registrar_saida(p_insumo, -dif, 'ajuste_saida', 'contagem por lista', null, p_local);
  end if;
  if p_validade is not null then
    update public.lotes set validade = p_validade where insumo_id = p_insumo and local_id = p_local and quantidade_atual > 0;
  end if;
  if p_custo is not null and p_custo > 0 then update public.insumos set ultimo_custo = p_custo where id = p_insumo; end if;
  return dif;
end $$;
grant execute on function public.ajustar_para_contado(uuid, numeric, uuid, numeric, text, date) to authenticated;

-- bot_aplicar: a contagem passa a validade adiante
create or replace function public.bot_aplicar(p_usuario uuid, p_acoes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb; r jsonb := '[]'::jsonb; papel text; res numeric; v uuid; v_nome text; obs text; agora timestamptz := now();
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor pode aplicar ações do bot'; end if;
  perform set_config('app.usuario', p_usuario::text, true);
  for a in select * from jsonb_array_elements(p_acoes) loop
    obs := coalesce(a->>'observacao', 'via Telegram');
    if a->>'tipo' = 'planejamento' then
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
      elsif a->>'tipo' = 'envio' then
        res := public.enviar((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'destino_id')::uuid, obs, (a->>'origem_id')::uuid);
        if a->>'pedido_id' is not null then
          update public.pedidos set atendido_em = agora, atendido_por = p_usuario where id = (a->>'pedido_id')::uuid and atendido_em is null;
        end if;
        r := r || jsonb_build_object('ok', true, 'tipo', 'envio', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'saida' then
        res := public.registrar_saida((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce(a->>'motivo', 'outro'), obs, null, (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'saida', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'contagem' then
        res := public.ajustar_para_contado((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, (a->>'custo_unitario')::numeric, obs, (a->>'validade')::date);
        r := r || jsonb_build_object('ok', true, 'tipo', 'contagem', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'diferenca', res, 'em', agora);
      elsif a->>'tipo' = 'producao' then
        v := public.registrar_producao((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, obs, (a->>'validade')::date);
        r := r || jsonb_build_object('ok', true, 'tipo', 'producao', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'em', agora);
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
end $$
;
