-- Estoque central (casa) e transferências entre unidades.

insert into public.locais (id, nome, padrao, ordem) values ('a0000000-0000-4000-8000-000000000000', 'Casa (central)', false, 0)
on conflict (nome) do nothing;
-- A casa recebe tudo: vira a unidade padrão
update public.locais set padrao = (id = 'a0000000-0000-4000-8000-000000000000');

-- Motivos de transferência
alter table public.movimentos drop constraint if exists movimentos_motivo_check;
alter table public.movimentos add constraint movimentos_motivo_check check (motivo in (
  'compra','devolucao','ajuste_entrada','transferencia_entrada',
  'producao','desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','transferencia_saida','outro'
));
alter table public.movimentos add column if not exists transferencia_id uuid;
alter table public.movimentos add column if not exists local_contraparte uuid references public.locais(id);

-- Transfere FIFO de uma unidade para outra, lote a lote (custo e validade preservados).
-- Devolve quanto não havia na origem (0 = tudo transferido).
create or replace function public.transferir(
  p_insumo uuid, p_quantidade numeric, p_origem uuid, p_destino uuid, p_observacao text default ''
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.usuario_ativo(); v_tr uuid := gen_random_uuid();
  restante numeric := p_quantidade; r record; usar numeric; v_lote uuid;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_origem = p_destino then raise exception 'Origem e destino iguais'; end if;
  for r in
    select id, quantidade_atual, custo_unitario, validade, fornecedor_id, nota from public.lotes
    where insumo_id = p_insumo and local_id = p_origem and quantidade_atual > 0
    order by validade asc nulls last, recebido_em asc for update
  loop
    exit when restante <= 0;
    usar := least(r.quantidade_atual, restante);
    update public.lotes set quantidade_atual = quantidade_atual - usar where id = r.id;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id, transferencia_id, local_contraparte)
    values (p_insumo, r.id, 'saida', 'transferencia_saida', usar, r.custo_unitario, coalesce(p_observacao, ''), uid, p_origem, v_tr, p_destino);
    insert into public.lotes (insumo_id, fornecedor_id, quantidade_inicial, quantidade_atual, custo_unitario, validade, nota, criado_por, local_id)
    values (p_insumo, r.fornecedor_id, usar, usar, r.custo_unitario, r.validade, r.nota, uid, p_destino) returning id into v_lote;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id, transferencia_id, local_contraparte)
    values (p_insumo, v_lote, 'entrada', 'transferencia_entrada', usar, r.custo_unitario, coalesce(p_observacao, ''), uid, p_destino, v_tr, p_origem);
    restante := restante - usar;
  end loop;
  return restante;
end $$;
grant execute on function public.transferir(uuid, numeric, uuid, uuid, text) to authenticated;

-- Transferência não é consumo: sai das estatísticas de saída
create or replace view public.v_estoque_local with (security_invoker = true) as
select
  i.*, lc.id as local_id, lc.nome as local_nome,
  coalesce(cb.codigos, '{}'::text[]) as codigos,
  coalesce(l.saldo, 0)::numeric(12,3) as saldo,
  coalesce(l.custo_medio, i.ultimo_custo, 0)::numeric(12,4) as custo_medio,
  (coalesce(l.saldo, 0) * coalesce(l.custo_medio, i.ultimo_custo, 0))::numeric(12,2) as valor_estoque,
  l.proximo_vencimento,
  coalesce(l.qtd_vencida, 0)::numeric(12,3) as qtd_vencida,
  coalesce(l.qtd_vencendo_7d, 0)::numeric(12,3) as qtd_vencendo_7d,
  (coalesce(c.saida_28d, 0) / 28.0)::numeric(12,3) as consumo_diario,
  coalesce(c.saida_7d, 0)::numeric(12,3) as saida_7d,
  coalesce(c.desperdicio_7d, 0)::numeric(12,3) as desperdicio_7d,
  case when coalesce(c.saida_28d, 0) > 0 then round(coalesce(l.saldo, 0) / (c.saida_28d / 28.0))::int end as dias_cobertura,
  (coalesce(l.saldo, 0) < i.estoque_minimo) as abaixo_minimo
from public.insumos i
cross join public.locais lc
left join lateral (select array_agg(codigo) as codigos from public.codigos_barras where insumo_id = i.id) cb on true
left join lateral (
  select sum(quantidade_atual) as saldo,
         case when sum(quantidade_atual) > 0 then sum(quantidade_atual * custo_unitario) / sum(quantidade_atual) end as custo_medio,
         min(validade) filter (where quantidade_atual > 0) as proximo_vencimento,
         sum(quantidade_atual) filter (where validade < current_date) as qtd_vencida,
         sum(quantidade_atual) filter (where validade >= current_date and validade <= current_date + 7) as qtd_vencendo_7d
  from public.lotes where insumo_id = i.id and local_id = lc.id and quantidade_atual > 0
) l on true
left join lateral (
  select sum(quantidade) filter (where criado_em >= now() - interval '28 days') as saida_28d,
         sum(quantidade) filter (where criado_em >= now() - interval '7 days') as saida_7d,
         sum(quantidade) filter (where criado_em >= now() - interval '7 days' and motivo = 'desperdicio') as desperdicio_7d
  from public.movimentos where insumo_id = i.id and local_id = lc.id and tipo = 'saida' and motivo not in ('ajuste_saida','transferencia_saida')
) c on true
where lc.ativo;

drop view if exists public.v_estoque cascade;
create view public.v_estoque with (security_invoker = true) as
select
  i.*,
  coalesce(cb.codigos, '{}'::text[]) as codigos,
  coalesce(l.saldo, 0)::numeric(12,3) as saldo,
  coalesce(l.custo_medio, i.ultimo_custo, 0)::numeric(12,4) as custo_medio,
  (coalesce(l.saldo, 0) * coalesce(l.custo_medio, i.ultimo_custo, 0))::numeric(12,2) as valor_estoque,
  l.proximo_vencimento,
  coalesce(l.qtd_vencida, 0)::numeric(12,3) as qtd_vencida,
  coalesce(l.qtd_vencendo_7d, 0)::numeric(12,3) as qtd_vencendo_7d,
  (coalesce(c.saida_28d, 0) / 28.0)::numeric(12,3) as consumo_diario,
  coalesce(c.saida_7d, 0)::numeric(12,3) as saida_7d,
  coalesce(c.desperdicio_7d, 0)::numeric(12,3) as desperdicio_7d,
  case when coalesce(c.saida_28d, 0) > 0 then round(coalesce(l.saldo, 0) / (c.saida_28d / 28.0))::int end as dias_cobertura,
  (coalesce(l.saldo, 0) < i.estoque_minimo) as abaixo_minimo
from public.insumos i
left join lateral (select array_agg(codigo) as codigos from public.codigos_barras where insumo_id = i.id) cb on true
left join lateral (
  select sum(quantidade_atual) as saldo,
         case when sum(quantidade_atual) > 0 then sum(quantidade_atual * custo_unitario) / sum(quantidade_atual) end as custo_medio,
         min(validade) filter (where quantidade_atual > 0) as proximo_vencimento,
         sum(quantidade_atual) filter (where validade < current_date) as qtd_vencida,
         sum(quantidade_atual) filter (where validade >= current_date and validade <= current_date + 7) as qtd_vencendo_7d
  from public.lotes where insumo_id = i.id and quantidade_atual > 0
) l on true
left join lateral (
  select sum(quantidade) filter (where criado_em >= now() - interval '28 days') as saida_28d,
         sum(quantidade) filter (where criado_em >= now() - interval '7 days') as saida_7d,
         sum(quantidade) filter (where criado_em >= now() - interval '7 days' and motivo = 'desperdicio') as desperdicio_7d
  from public.movimentos where insumo_id = i.id and tipo = 'saida' and motivo not in ('ajuste_saida','transferencia_saida')
) c on true;

-- recria as visões de ficha que dependiam de v_estoque (o cascade as derrubou)
create view public.v_ficha_itens with (security_invoker = true) as
select fi.*,
       coalesce(e.nome, sp.nome) as insumo_nome,
       coalesce(e.unidade, 'un') as insumo_unidade,
       coalesce(e.custo_medio, case when sp.id is not null then public.custo_porcao(sp.id, 1) end, 0)::numeric(12,4) as custo_medio,
       (fi.quantidade_base * coalesce(e.custo_medio, case when sp.id is not null then public.custo_porcao(sp.id, 1) end, 0))::numeric(12,4) as custo,
       sp.id is not null as eh_preparo
from public.ficha_itens fi
left join public.v_estoque e on e.id = fi.insumo_id
left join public.produtos sp on sp.id = fi.sub_produto_id;

create view public.v_fichas_custo with (security_invoker = true) as
select p.id as produto_id, p.nome, p.categoria_id, p.preco, p.ativo, p.preparo,
       f.produto_id is not null as tem_ficha,
       f.rendimento, f.custo_extra,
       (public.custo_porcao(p.id) * coalesce(f.rendimento, 1))::numeric(12,4) as custo_receita,
       public.custo_porcao(p.id)::numeric(12,4) as custo_porcao,
       (public.custo_porcao(p.id) + coalesce(f.custo_extra, 0) / coalesce(f.rendimento, 1))::numeric(12,4) as custo_cheio,
       (p.preco - public.custo_porcao(p.id))::numeric(12,4) as margem,
       case when p.preco > 0 then round(100 * public.custo_porcao(p.id) / p.preco, 1) end as cmv_pct,
       coalesce(c.itens, 0) as itens,
       coalesce(c.sem_custo, 0) as itens_sem_custo
from public.produtos p
left join public.fichas f on f.produto_id = p.id
left join lateral (
  select count(*) as itens, count(*) filter (where custo_medio = 0) as sem_custo
  from public.v_ficha_itens where produto_id = p.id and opcao_id is null
) c on true;
