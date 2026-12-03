-- Recria as visões para expor as colunas novas de insumos (embalagem_qtd, embalagem_nome).
drop view if exists public.v_fichas_custo; drop view if exists public.v_ficha_itens; drop view if exists public.v_estoque; drop view if exists public.v_estoque_local;

create view public.v_estoque_local with (security_invoker = true) as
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
