-- Cadastro de insumo mais completo: marca, tipo de item, localização
-- e códigos de barras por embalagem (um insumo pode ter várias marcas/EANs).

alter table public.insumos
  add column if not exists marca text not null default '',
  add column if not exists tipo text not null default 'producao'
    check (tipo in ('producao','revenda','embalagem','limpeza','outro')),
  add column if not exists localizacao text not null default '';

create table if not exists public.codigos_barras (
  codigo text primary key,
  insumo_id uuid not null references public.insumos(id) on delete cascade,
  marca text not null default '',
  embalagem_qtd numeric(12,3),          -- quanto vem na embalagem (ex.: 1 kg, 12 un)
  embalagem_unidade text,               -- na unidade de controle do insumo
  criado_em timestamptz not null default now()
);
create index if not exists codigos_barras_insumo_idx on public.codigos_barras(insumo_id);

-- migra o código antigo (uma coluna por insumo) para a tabela
insert into public.codigos_barras (codigo, insumo_id)
select codigo_barras, id from public.insumos where codigo_barras is not null
on conflict (codigo) do nothing;

drop view if exists public.v_estoque;
alter table public.insumos drop column if exists codigo_barras;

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
  case when coalesce(c.saida_28d, 0) > 0
       then round(coalesce(l.saldo, 0) / (c.saida_28d / 28.0))::int end as dias_cobertura,
  (coalesce(l.saldo, 0) < i.estoque_minimo) as abaixo_minimo
from public.insumos i
left join lateral (
  select array_agg(codigo) as codigos from public.codigos_barras where insumo_id = i.id
) cb on true
left join lateral (
  select sum(quantidade_atual) as saldo,
         case when sum(quantidade_atual) > 0
              then sum(quantidade_atual * custo_unitario) / sum(quantidade_atual) end as custo_medio,
         min(validade) filter (where quantidade_atual > 0) as proximo_vencimento,
         sum(quantidade_atual) filter (where validade < current_date) as qtd_vencida,
         sum(quantidade_atual) filter (where validade >= current_date and validade <= current_date + 7) as qtd_vencendo_7d
  from public.lotes where insumo_id = i.id and quantidade_atual > 0
) l on true
left join lateral (
  select sum(quantidade) filter (where criado_em >= now() - interval '28 days') as saida_28d,
         sum(quantidade) filter (where criado_em >= now() - interval '7 days') as saida_7d,
         sum(quantidade) filter (where criado_em >= now() - interval '7 days' and motivo = 'desperdicio') as desperdicio_7d
  from public.movimentos
  where insumo_id = i.id and tipo = 'saida' and motivo <> 'ajuste_saida'
) c on true;

alter table public.codigos_barras enable row level security;
create policy "codigos: ler" on public.codigos_barras for select to authenticated using (true);
create policy "codigos: gestor escreve" on public.codigos_barras for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
alter publication supabase_realtime add table public.codigos_barras;
