-- Unidades (locais de estoque): Café Córrego, Empório... Cada lote e movimento pertence a uma unidade.

create table if not exists public.locais (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  padrao boolean not null default false,
  ativo boolean not null default true,
  ordem int not null default 0
);
insert into public.locais (id, nome, padrao, ordem) values
  ('a0000000-0000-4000-8000-000000000001', 'Café Córrego', true, 1),
  ('a0000000-0000-4000-8000-000000000002', 'Empório', false, 2)
on conflict (nome) do nothing;

create or replace function public.local_padrao()
returns uuid language sql stable as $$ select id from public.locais where padrao order by ordem limit 1 $$;

alter table public.lotes add column if not exists local_id uuid references public.locais(id);
alter table public.movimentos add column if not exists local_id uuid references public.locais(id);
alter table public.contagens add column if not exists local_id uuid references public.locais(id);
update public.lotes set local_id = public.local_padrao() where local_id is null;
update public.movimentos set local_id = public.local_padrao() where local_id is null;
update public.contagens set local_id = public.local_padrao() where local_id is null;
alter table public.lotes alter column local_id set default 'a0000000-0000-4000-8000-000000000001', alter column local_id set not null;
alter table public.movimentos alter column local_id set default 'a0000000-0000-4000-8000-000000000001', alter column local_id set not null;
alter table public.contagens alter column local_id set default 'a0000000-0000-4000-8000-000000000001', alter column local_id set not null;
create index if not exists lotes_local_idx on public.lotes(local_id, insumo_id);
create index if not exists movimentos_local_idx on public.movimentos(local_id, criado_em desc);

-- ---------------------------------------------------------------
-- Visão por unidade: insumo × local
-- ---------------------------------------------------------------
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
  from public.movimentos where insumo_id = i.id and local_id = lc.id and tipo = 'saida' and motivo <> 'ajuste_saida'
) c on true
where lc.ativo;

-- ---------------------------------------------------------------
-- Funções com unidade (parâmetro opcional: sem ele, usa a padrão)
-- ---------------------------------------------------------------
drop function if exists public.registrar_entrada(uuid, numeric, numeric, date, uuid, text, text, text, text);
create or replace function public.registrar_entrada(
  p_insumo uuid, p_quantidade numeric, p_custo_unitario numeric,
  p_validade date default null, p_fornecedor uuid default null,
  p_nota text default '', p_nota_foto text default null, p_observacao text default '',
  p_motivo text default 'compra', p_local uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); v_lote uuid; v_local uuid := coalesce(p_local, public.local_padrao());
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_motivo not in ('compra','devolucao','ajuste_entrada') then raise exception 'Motivo de entrada inválido'; end if;
  insert into public.lotes (insumo_id, fornecedor_id, quantidade_inicial, quantidade_atual, custo_unitario, validade, nota, nota_foto, criado_por, local_id)
  values (p_insumo, p_fornecedor, p_quantidade, p_quantidade, coalesce(p_custo_unitario, 0), p_validade, coalesce(p_nota, ''), p_nota_foto, uid, v_local)
  returning id into v_lote;
  insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id)
  values (p_insumo, v_lote, 'entrada', p_motivo, p_quantidade, coalesce(p_custo_unitario, 0), coalesce(p_observacao, ''), uid, v_local);
  if p_motivo in ('compra','ajuste_entrada') and coalesce(p_custo_unitario, 0) > 0 then
    update public.insumos set ultimo_custo = p_custo_unitario where id = p_insumo;
  end if;
  return v_lote;
end $$;

drop function if exists public.registrar_saida(uuid, numeric, text, text, uuid);
create or replace function public.registrar_saida(
  p_insumo uuid, p_quantidade numeric, p_motivo text,
  p_observacao text default '', p_contagem uuid default null, p_local uuid default null
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.usuario_ativo(); v_local uuid := coalesce(p_local, (select local_id from public.contagens where id = p_contagem), public.local_padrao());
  restante numeric := p_quantidade; r record; usar numeric; custo_ref numeric;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_motivo not in ('producao','desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','outro') then raise exception 'Motivo de saída inválido'; end if;
  for r in
    select id, quantidade_atual, custo_unitario from public.lotes
    where insumo_id = p_insumo and local_id = v_local and quantidade_atual > 0
    order by validade asc nulls last, recebido_em asc for update
  loop
    exit when restante <= 0;
    usar := least(r.quantidade_atual, restante);
    update public.lotes set quantidade_atual = quantidade_atual - usar where id = r.id;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, contagem_id, criado_por, local_id)
    values (p_insumo, r.id, 'saida', p_motivo, usar, r.custo_unitario, coalesce(p_observacao, ''), p_contagem, uid, v_local);
    restante := restante - usar;
  end loop;
  if restante > 0 then
    select custo_medio into custo_ref from public.v_estoque_local where id = p_insumo and local_id = v_local;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, contagem_id, criado_por, local_id)
    values (p_insumo, null, 'saida', p_motivo, restante, coalesce(custo_ref, 0), trim(coalesce(p_observacao, '') || ' [saldo insuficiente: saída sem lote]'), p_contagem, uid, v_local);
  end if;
  return restante;
end $$;

drop function if exists public.abrir_contagem(uuid[], text);
create or replace function public.abrir_contagem(p_insumos uuid[] default null, p_observacao text default '', p_local uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); v_id uuid; v_local uuid := coalesce(p_local, public.local_padrao());
begin
  insert into public.contagens (observacao, criado_por, local_id) values (coalesce(p_observacao, ''), uid, v_local) returning id into v_id;
  insert into public.contagem_itens (contagem_id, insumo_id, quantidade_sistema)
  select v_id, e.id, e.saldo from public.v_estoque_local e
  where e.local_id = v_local and e.ativo and ((p_insumos is not null and e.id = any(p_insumos)) or (p_insumos is null and e.contar_semanal));
  return v_id;
end $$;

create or replace function public.fechar_contagem(p_contagem uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); r record; saldo_atual numeric; dif numeric; custo_ref numeric; v_local uuid; v_lote uuid;
begin
  select local_id into v_local from public.contagens where id = p_contagem and finalizada_em is null;
  if v_local is null then raise exception 'Contagem já finalizada ou inexistente'; end if;
  for r in select * from public.contagem_itens where contagem_id = p_contagem and quantidade_contada is not null loop
    select saldo, custo_medio into saldo_atual, custo_ref from public.v_estoque_local where id = r.insumo_id and local_id = v_local;
    update public.contagem_itens set quantidade_sistema = saldo_atual where contagem_id = p_contagem and insumo_id = r.insumo_id;
    dif := r.quantidade_contada - saldo_atual;
    if dif > 0 then
      insert into public.lotes (insumo_id, quantidade_inicial, quantidade_atual, custo_unitario, nota, criado_por, local_id)
      values (r.insumo_id, dif, dif, coalesce(custo_ref, 0), 'ajuste de contagem', uid, v_local) returning id into v_lote;
      insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, contagem_id, criado_por, local_id)
      values (r.insumo_id, v_lote, 'entrada', 'ajuste_entrada', dif, coalesce(custo_ref, 0), 'sobra na contagem', p_contagem, uid, v_local);
    elsif dif < 0 then
      perform public.registrar_saida(r.insumo_id, -dif, 'ajuste_saida', 'falta na contagem', p_contagem, v_local);
    end if;
  end loop;
  update public.contagens set finalizada_em = now() where id = p_contagem;
end $$;

grant execute on function public.registrar_entrada(uuid, numeric, numeric, date, uuid, text, text, text, text, uuid) to authenticated;
grant execute on function public.registrar_saida(uuid, numeric, text, text, uuid, uuid) to authenticated;
grant execute on function public.abrir_contagem(uuid[], text, uuid) to authenticated;
grant execute on function public.local_padrao() to authenticated;

alter table public.locais enable row level security;
create policy "locais: ler" on public.locais for select to authenticated using (true);
create policy "locais: gestor escreve" on public.locais for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
alter publication supabase_realtime add table public.locais;
