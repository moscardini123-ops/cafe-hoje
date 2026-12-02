-- Inventário inicial: entradas com motivo 'ajuste_entrada' também atualizam o último custo,
-- para que as próximas entradas já venham com o preço sugerido.
create or replace function public.registrar_entrada(
  p_insumo uuid, p_quantidade numeric, p_custo_unitario numeric,
  p_validade date default null, p_fornecedor uuid default null,
  p_nota text default '', p_nota_foto text default null, p_observacao text default '',
  p_motivo text default 'compra'
) returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); v_lote uuid;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_motivo not in ('compra','devolucao','ajuste_entrada') then raise exception 'Motivo de entrada inválido'; end if;
  insert into public.lotes (insumo_id, fornecedor_id, quantidade_inicial, quantidade_atual, custo_unitario, validade, nota, nota_foto, criado_por)
  values (p_insumo, p_fornecedor, p_quantidade, p_quantidade, coalesce(p_custo_unitario, 0), p_validade, coalesce(p_nota, ''), p_nota_foto, uid)
  returning id into v_lote;
  insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por)
  values (p_insumo, v_lote, 'entrada', p_motivo, p_quantidade, coalesce(p_custo_unitario, 0), coalesce(p_observacao, ''), uid);
  if p_motivo in ('compra','ajuste_entrada') and coalesce(p_custo_unitario, 0) > 0 then
    update public.insumos set ultimo_custo = p_custo_unitario where id = p_insumo;
  end if;
  return v_lote;
end $$;
