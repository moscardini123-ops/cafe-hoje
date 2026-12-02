-- Módulo: Fichas técnicas
-- A receita de cada produto do cardápio em insumos. O custo sai do custo médio do estoque.
-- Itens com opcao_id são somados quando aquela opção (tamanho, adicional) é escolhida.

create table if not exists public.fichas (
  produto_id uuid primary key references public.produtos(id) on delete cascade,
  rendimento numeric(10,3) not null default 1 check (rendimento > 0),   -- quantas porções a receita rende
  modo_preparo text not null default '',
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.perfis(id)
);

create table if not exists public.ficha_itens (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid not null references public.fichas(produto_id) on delete cascade,
  opcao_id uuid references public.opcoes(id) on delete cascade,     -- null = receita base
  insumo_id uuid not null references public.insumos(id) on delete restrict,
  quantidade numeric(12,3) not null check (quantidade > 0),           -- na unidade informada
  unidade text not null check (unidade in ('kg','g','l','ml','un','pct','cx')),
  quantidade_base numeric(14,6) not null,                             -- convertida para a unidade do insumo
  ordem int not null default 0
);
create index if not exists ficha_itens_produto_idx on public.ficha_itens(produto_id);
create index if not exists ficha_itens_insumo_idx on public.ficha_itens(insumo_id);

-- Converte g<->kg e ml<->l; as demais unidades têm de ser iguais à do insumo.
create or replace function public.converter_para_insumo(p_insumo uuid, p_quantidade numeric, p_unidade text)
returns numeric language plpgsql stable as $$
declare u text;
begin
  select unidade into u from public.insumos where id = p_insumo;
  if u is null then raise exception 'Insumo não encontrado'; end if;
  if p_unidade = u then return p_quantidade; end if;
  if u = 'kg' and p_unidade = 'g' then return p_quantidade / 1000; end if;
  if u = 'g' and p_unidade = 'kg' then return p_quantidade * 1000; end if;
  if u = 'l' and p_unidade = 'ml' then return p_quantidade / 1000; end if;
  if u = 'ml' and p_unidade = 'l' then return p_quantidade * 1000; end if;
  raise exception 'Unidade % não combina com o insumo (controlado em %)', p_unidade, u;
end $$;

create or replace function public.ficha_item_converter()
returns trigger language plpgsql as $$
begin
  new.quantidade_base := public.converter_para_insumo(new.insumo_id, new.quantidade, new.unidade);
  update public.fichas set atualizado_em = now(), atualizado_por = auth.uid() where produto_id = new.produto_id;
  return new;
end $$;
drop trigger if exists ficha_item_converter on public.ficha_itens;
create trigger ficha_item_converter before insert or update on public.ficha_itens
  for each row execute function public.ficha_item_converter();

-- Custo de cada item da ficha (a preço médio atual do estoque)
create or replace view public.v_ficha_itens with (security_invoker = true) as
select fi.*, e.nome as insumo_nome, e.unidade as insumo_unidade, e.custo_medio,
       (fi.quantidade_base * e.custo_medio)::numeric(12,4) as custo
from public.ficha_itens fi
join public.v_estoque e on e.id = fi.insumo_id;

-- Custo, margem e CMV% de cada produto do cardápio (receita base, por porção)
create or replace view public.v_fichas_custo with (security_invoker = true) as
select p.id as produto_id, p.nome, p.categoria_id, p.preco, p.ativo,
       f.produto_id is not null as tem_ficha,
       f.rendimento,
       coalesce(c.custo_total, 0)::numeric(12,4) as custo_receita,
       (coalesce(c.custo_total, 0) / coalesce(f.rendimento, 1))::numeric(12,4) as custo_porcao,
       (p.preco - coalesce(c.custo_total, 0) / coalesce(f.rendimento, 1))::numeric(12,4) as margem,
       case when p.preco > 0 then round(100 * (coalesce(c.custo_total, 0) / coalesce(f.rendimento, 1)) / p.preco, 1) end as cmv_pct,
       coalesce(c.itens, 0) as itens,
       coalesce(c.sem_custo, 0) as itens_sem_custo
from public.produtos p
left join public.fichas f on f.produto_id = p.id
left join lateral (
  select sum(custo) as custo_total, count(*) as itens, count(*) filter (where custo_medio = 0) as sem_custo
  from public.v_ficha_itens where produto_id = p.id and opcao_id is null
) c on true;

alter table public.fichas enable row level security;
alter table public.ficha_itens enable row level security;
create policy "fichas: ler" on public.fichas for select to authenticated using (true);
create policy "fichas: gestor escreve" on public.fichas for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
create policy "ficha_itens: ler" on public.ficha_itens for select to authenticated using (true);
create policy "ficha_itens: gestor escreve" on public.ficha_itens for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
grant execute on function public.converter_para_insumo(uuid, numeric, text) to authenticated;
alter publication supabase_realtime add table public.fichas, public.ficha_itens;
