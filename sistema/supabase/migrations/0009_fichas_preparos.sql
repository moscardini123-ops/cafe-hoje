-- Preparos da casa (sub-receitas) e outros custos por receita.

alter table public.produtos add column if not exists preparo boolean not null default false;  -- não é vendido; usado dentro de outras fichas
alter table public.fichas add column if not exists custo_extra numeric(12,2) not null default 0;  -- gás, energia, mão de obra, embalagem (por receita)
alter table public.ficha_itens add column if not exists sub_produto_id uuid references public.produtos(id) on delete restrict;
alter table public.ficha_itens alter column insumo_id drop not null;
alter table public.ficha_itens drop constraint if exists ficha_itens_um_de;
alter table public.ficha_itens add constraint ficha_itens_um_de check ((insumo_id is not null) <> (sub_produto_id is not null));

-- Conversão: só quando é insumo; sub-receita usa "porção" (un)
create or replace function public.ficha_item_converter()
returns trigger language plpgsql as $$
begin
  if new.insumo_id is not null then
    new.quantidade_base := public.converter_para_insumo(new.insumo_id, new.quantidade, new.unidade);
  else
    new.unidade := 'un';
    new.quantidade_base := new.quantidade;
  end if;
  update public.fichas set atualizado_em = now(), atualizado_por = auth.uid() where produto_id = new.produto_id;
  return new;
end $$;

-- Custo de uma porção de um produto, descendo nas sub-receitas (até 6 níveis, sem laço infinito)
create or replace function public.custo_porcao(p_produto uuid, p_nivel int default 0)
returns numeric language plpgsql stable as $$
declare total numeric := 0; rend numeric := 1; r record;
begin
  if p_nivel > 6 then return 0; end if;
  select rendimento into rend from public.fichas where produto_id = p_produto;
  if rend is null then return 0; end if;
  for r in select fi.quantidade_base, fi.insumo_id, fi.sub_produto_id from public.ficha_itens fi where fi.produto_id = p_produto and fi.opcao_id is null loop
    if r.insumo_id is not null then
      total := total + r.quantidade_base * coalesce((select custo_medio from public.v_estoque where id = r.insumo_id), 0);
    elsif r.sub_produto_id <> p_produto then
      total := total + r.quantidade_base * public.custo_porcao(r.sub_produto_id, p_nivel + 1);
    end if;
  end loop;
  return total / rend;
end $$;
grant execute on function public.custo_porcao(uuid, int) to authenticated;

drop view if exists public.v_fichas_custo;
drop view if exists public.v_ficha_itens;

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
