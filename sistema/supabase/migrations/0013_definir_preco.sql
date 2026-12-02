-- Define o preço de compra de um insumo (por unidade de controle) e aplica aos lotes que estavam sem custo.
create or replace function public.definir_preco(p_insumo uuid, p_preco numeric)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if not public.eh_gestor() then raise exception 'Só administradores e gerentes alteram preços'; end if;
  if p_preco is null or p_preco < 0 then raise exception 'Preço inválido'; end if;
  update public.insumos set ultimo_custo = p_preco where id = p_insumo;
  with l as (update public.lotes set custo_unitario = p_preco where insumo_id = p_insumo and custo_unitario = 0 returning id)
  select count(*) into n from l;
  update public.movimentos set custo_unitario = p_preco where insumo_id = p_insumo and custo_unitario = 0;
  return n;
end $$;
grant execute on function public.definir_preco(uuid, numeric) to authenticated;
