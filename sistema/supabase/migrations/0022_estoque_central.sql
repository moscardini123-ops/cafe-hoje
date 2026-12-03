-- Estoque central (v3.1): o controle de saldo fica na Casa. O que vai para as lojas é um ENVIO
-- (saída da Casa com destino), não uma transferência. O Café Córrego continua com estoque só do Empório (revenda).
-- Café Cambuí deixa de ter estoque (ativo = false) mas continua como destino de envios e pedidos.

alter table public.locais add column if not exists destino boolean not null default true;   -- pode receber envios/pedidos
update public.locais set destino = false where id = 'a0000000-0000-4000-8000-000000000000';   -- Casa não é destino
update public.locais set ativo = false, destino = true where id = 'a0000000-0000-4000-8000-000000000002';   -- Cambuí: só destino

alter table public.movimentos drop constraint if exists movimentos_motivo_check;
alter table public.movimentos add constraint movimentos_motivo_check check (motivo in (
  'compra','devolucao','ajuste_entrada','transferencia_entrada',
  'producao','desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','transferencia_saida','envio','outro'
));

-- Envio: saída FIFO da origem (Casa por padrão) com o destino anotado em local_contraparte. Não cria lote no destino.
-- Devolve quanto faltou na origem (0 = tudo saiu de lotes); o que faltar sai sem lote, como em registrar_saida.
create or replace function public.enviar(
  p_insumo uuid, p_quantidade numeric, p_destino uuid, p_observacao text default '', p_origem uuid default null
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.usuario_ativo(); v_origem uuid := coalesce(p_origem, public.local_padrao());
  restante numeric := p_quantidade; r record; usar numeric; custo_ref numeric;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_destino is null then raise exception 'Informe para qual loja vai'; end if;
  if p_destino = v_origem then raise exception 'Origem e destino iguais'; end if;
  if not exists (select 1 from public.locais where id = p_destino and destino) then raise exception 'Destino inválido'; end if;
  for r in
    select id, quantidade_atual, custo_unitario from public.lotes
    where insumo_id = p_insumo and local_id = v_origem and quantidade_atual > 0
    order by validade asc nulls last, recebido_em asc for update
  loop
    exit when restante <= 0;
    usar := least(r.quantidade_atual, restante);
    update public.lotes set quantidade_atual = quantidade_atual - usar where id = r.id;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id, local_contraparte)
    values (p_insumo, r.id, 'saida', 'envio', usar, r.custo_unitario, coalesce(p_observacao, ''), uid, v_origem, p_destino);
    restante := restante - usar;
  end loop;
  if restante > 0 then
    select custo_medio into custo_ref from public.v_estoque_local where id = p_insumo and local_id = v_origem;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id, local_contraparte)
    values (p_insumo, null, 'saida', 'envio', restante, coalesce(custo_ref, 0), trim(coalesce(p_observacao, '') || ' [saldo insuficiente: saída sem lote]'), uid, v_origem, p_destino);
  end if;
  return restante;
end $$;
grant execute on function public.enviar(uuid, numeric, uuid, text, uuid) to authenticated;

-- bot_aplicar v4: tipo 'envio' (atende pedido quando vier pedido_id)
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
