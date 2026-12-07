-- Devolução: a loja com estoque (Córrego) pode mandar coisa de volta para a Casa.
-- enviar v3: o destino pode ser qualquer local ativo (com estoque, Casa inclusa) ou um destino sem estoque (Cambuí).
-- Entre dois locais com estoque vira transferência (lotes vão junto); para loja sem estoque é só saída.
create or replace function public.enviar(
  p_insumo uuid, p_quantidade numeric, p_destino uuid, p_observacao text default '', p_origem uuid default null
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.usuario_ativo(); v_origem uuid := coalesce(p_origem, public.local_padrao()); v_dest record;
  restante numeric := p_quantidade; r record; usar numeric; custo_ref numeric;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_destino is null then raise exception 'Informe para qual loja vai'; end if;
  if p_destino = v_origem then raise exception 'Origem e destino iguais'; end if;
  select * into v_dest from public.locais where id = p_destino and (destino or ativo);
  if v_dest.id is null then raise exception 'Destino inválido'; end if;
  if v_dest.ativo then
    if not exists (select 1 from public.locais where id = v_origem and ativo) then raise exception 'Origem sem estoque próprio'; end if;
    return public.transferir(p_insumo, p_quantidade, v_origem, p_destino, p_observacao);
  end if;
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
