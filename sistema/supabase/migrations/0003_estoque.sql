-- Módulo: Insumos e Estoque (MVP)
-- Regras: todo movimento tem registro (quem, quando, por quê); custo entra junto com o produto;
-- FIFO por validade; saída sem venda tem motivo; contagem periódica com diferença registrada.

-- ---------------------------------------------------------------
-- Fornecedores
-- ---------------------------------------------------------------
create table if not exists public.fornecedores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text not null default '',
  observacao text not null default '',
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Insumos (o que se compra e se controla)
-- ---------------------------------------------------------------
create table if not exists public.insumos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text not null default 'Geral',
  unidade text not null default 'un' check (unidade in ('kg','g','l','ml','un','pct','cx')),
  estoque_minimo numeric(12,3) not null default 0 check (estoque_minimo >= 0),
  contar_semanal boolean not null default false,          -- item caro: entra na contagem semanal
  validade_padrao_dias int,                               -- sugestão de validade na entrada
  codigo_barras text,
  ultimo_custo numeric(12,4),                             -- custo unitário da última entrada
  ativo boolean not null default true,
  observacao text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists insumos_codigo_barras_idx on public.insumos(codigo_barras) where codigo_barras is not null;
create trigger insumos_atualizado before update on public.insumos
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------
-- Lotes: cada entrada vira um lote com custo e validade
-- ---------------------------------------------------------------
create table if not exists public.lotes (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references public.insumos(id) on delete restrict,
  fornecedor_id uuid references public.fornecedores(id) on delete set null,
  quantidade_inicial numeric(12,3) not null check (quantidade_inicial > 0),
  quantidade_atual numeric(12,3) not null check (quantidade_atual >= 0),
  custo_unitario numeric(12,4) not null default 0 check (custo_unitario >= 0),
  validade date,
  nota text not null default '',          -- número/descrição da nota
  nota_foto text,                         -- caminho no bucket "notas"
  recebido_em timestamptz not null default now(),
  criado_por uuid references public.perfis(id)
);
create index if not exists lotes_insumo_idx on public.lotes(insumo_id, validade, recebido_em);

-- ---------------------------------------------------------------
-- Movimentos: o diário de tudo que entra e sai
-- ---------------------------------------------------------------
create table if not exists public.movimentos (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references public.insumos(id) on delete restrict,
  lote_id uuid references public.lotes(id) on delete set null,
  tipo text not null check (tipo in ('entrada','saida')),
  motivo text not null check (motivo in (
    'compra','devolucao','ajuste_entrada',                                   -- entradas
    'producao','desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','outro' -- saídas
  )),
  quantidade numeric(12,3) not null check (quantidade > 0),
  custo_unitario numeric(12,4) not null default 0,
  observacao text not null default '',
  contagem_id uuid,
  criado_por uuid references public.perfis(id),
  criado_em timestamptz not null default now()
);
create index if not exists movimentos_insumo_data_idx on public.movimentos(insumo_id, criado_em desc);
create index if not exists movimentos_data_idx on public.movimentos(criado_em desc);

-- ---------------------------------------------------------------
-- Contagens (inventário)
-- ---------------------------------------------------------------
create table if not exists public.contagens (
  id uuid primary key default gen_random_uuid(),
  iniciada_em timestamptz not null default now(),
  finalizada_em timestamptz,
  observacao text not null default '',
  criado_por uuid references public.perfis(id)
);
create table if not exists public.contagem_itens (
  contagem_id uuid not null references public.contagens(id) on delete cascade,
  insumo_id uuid not null references public.insumos(id) on delete cascade,
  quantidade_sistema numeric(12,3) not null default 0,
  quantidade_contada numeric(12,3),
  primary key (contagem_id, insumo_id)
);
alter table public.movimentos add constraint movimentos_contagem_fk
  foreign key (contagem_id) references public.contagens(id) on delete set null;

-- ---------------------------------------------------------------
-- Visão: saldo, custo médio, alertas e consumo por insumo
-- ---------------------------------------------------------------
create or replace view public.v_estoque with (security_invoker = true) as
select
  i.*,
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

-- ---------------------------------------------------------------
-- Funções de movimentação (security definer: validam o usuário e gravam por ele)
-- ---------------------------------------------------------------
create or replace function public.usuario_ativo()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.perfis where id = uid and ativo) then
    raise exception 'Usuário sem acesso';
  end if;
  return uid;
end $$;

-- Entrada: cria o lote e o movimento. Retorna o id do lote.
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
  if p_motivo = 'compra' then
    update public.insumos set ultimo_custo = coalesce(p_custo_unitario, ultimo_custo) where id = p_insumo;
  end if;
  return v_lote;
end $$;

-- Saída FIFO: consome os lotes que vencem antes (depois os mais antigos).
-- Se o saldo for insuficiente, registra o que faltou sem lote e devolve a quantidade descoberta.
create or replace function public.registrar_saida(
  p_insumo uuid, p_quantidade numeric, p_motivo text,
  p_observacao text default '', p_contagem uuid default null
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.usuario_ativo();
  restante numeric := p_quantidade;
  r record; usar numeric; custo_ref numeric;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_motivo not in ('producao','desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','outro') then
    raise exception 'Motivo de saída inválido';
  end if;
  for r in
    select id, quantidade_atual, custo_unitario from public.lotes
    where insumo_id = p_insumo and quantidade_atual > 0
    order by validade asc nulls last, recebido_em asc
    for update
  loop
    exit when restante <= 0;
    usar := least(r.quantidade_atual, restante);
    update public.lotes set quantidade_atual = quantidade_atual - usar where id = r.id;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, contagem_id, criado_por)
    values (p_insumo, r.id, 'saida', p_motivo, usar, r.custo_unitario, coalesce(p_observacao, ''), p_contagem, uid);
    restante := restante - usar;
  end loop;
  if restante > 0 then
    select custo_medio into custo_ref from public.v_estoque where id = p_insumo;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, contagem_id, criado_por)
    values (p_insumo, null, 'saida', p_motivo, restante, coalesce(custo_ref, 0),
            trim(coalesce(p_observacao, '') || ' [saldo insuficiente: saída sem lote]'), p_contagem, uid);
  end if;
  return restante;
end $$;

-- Contagem: abre com os itens informados (ou todos os "contar_semanal") e guarda o saldo do sistema no momento.
create or replace function public.abrir_contagem(p_insumos uuid[] default null, p_observacao text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); v_id uuid;
begin
  insert into public.contagens (observacao, criado_por) values (coalesce(p_observacao, ''), uid) returning id into v_id;
  insert into public.contagem_itens (contagem_id, insumo_id, quantidade_sistema)
  select v_id, e.id, e.saldo from public.v_estoque e
  where e.ativo and (
    (p_insumos is not null and e.id = any(p_insumos)) or
    (p_insumos is null and e.contar_semanal)
  );
  return v_id;
end $$;

-- Fecha a contagem: cada diferença vira um ajuste registrado (entrada ou saída FIFO).
create or replace function public.fechar_contagem(p_contagem uuid)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); r record; saldo_atual numeric; dif numeric; custo_ref numeric;
begin
  if exists (select 1 from public.contagens where id = p_contagem and finalizada_em is not null) then
    raise exception 'Contagem já finalizada';
  end if;
  for r in select * from public.contagem_itens where contagem_id = p_contagem and quantidade_contada is not null loop
    select saldo, custo_medio into saldo_atual, custo_ref from public.v_estoque where id = r.insumo_id;
    update public.contagem_itens set quantidade_sistema = saldo_atual where contagem_id = p_contagem and insumo_id = r.insumo_id;
    dif := r.quantidade_contada - saldo_atual;
    if dif > 0 then
      insert into public.lotes (insumo_id, quantidade_inicial, quantidade_atual, custo_unitario, nota, criado_por)
      values (r.insumo_id, dif, dif, coalesce(custo_ref, 0), 'ajuste de contagem', uid);
      insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, contagem_id, criado_por)
      values (r.insumo_id, (select id from public.lotes where insumo_id = r.insumo_id order by recebido_em desc limit 1),
              'entrada', 'ajuste_entrada', dif, coalesce(custo_ref, 0), 'sobra na contagem', p_contagem, uid);
    elsif dif < 0 then
      perform public.registrar_saida(r.insumo_id, -dif, 'ajuste_saida', 'falta na contagem', p_contagem);
    end if;
  end loop;
  update public.contagens set finalizada_em = now() where id = p_contagem;
end $$;

-- ---------------------------------------------------------------
-- RLS
-- Leitura: todo usuário logado. Escrita direta: só gestor (as funções acima gravam por qualquer usuário ativo).
-- ---------------------------------------------------------------
alter table public.fornecedores enable row level security;
alter table public.insumos enable row level security;
alter table public.lotes enable row level security;
alter table public.movimentos enable row level security;
alter table public.contagens enable row level security;
alter table public.contagem_itens enable row level security;

create policy "fornecedores: ler" on public.fornecedores for select to authenticated using (true);
create policy "fornecedores: gestor escreve" on public.fornecedores for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
create policy "insumos: ler" on public.insumos for select to authenticated using (true);
create policy "insumos: gestor escreve" on public.insumos for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
create policy "lotes: ler" on public.lotes for select to authenticated using (true);
create policy "lotes: gestor edita" on public.lotes for update to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
create policy "movimentos: ler" on public.movimentos for select to authenticated using (true);
create policy "contagens: ler" on public.contagens for select to authenticated using (true);
create policy "contagens: usuário ativo cria/edita" on public.contagens for all to authenticated
  using (public.papel_atual() is not null) with check (public.papel_atual() is not null);
create policy "contagem_itens: ler" on public.contagem_itens for select to authenticated using (true);
create policy "contagem_itens: usuário ativo edita" on public.contagem_itens for all to authenticated
  using (public.papel_atual() is not null) with check (public.papel_atual() is not null);

grant execute on function public.registrar_entrada(uuid, numeric, numeric, date, uuid, text, text, text, text) to authenticated;
grant execute on function public.registrar_saida(uuid, numeric, text, text, uuid) to authenticated;
grant execute on function public.abrir_contagem(uuid[], text) to authenticated;
grant execute on function public.fechar_contagem(uuid) to authenticated;
revoke execute on function public.usuario_ativo() from public;

-- Tempo real
alter publication supabase_realtime add table public.insumos, public.lotes, public.movimentos, public.contagens, public.contagem_itens;

-- ---------------------------------------------------------------
-- Fotos das notas fiscais (bucket privado)
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notas', 'notas', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','application/pdf'])
on conflict (id) do nothing;
create policy "notas: logado envia" on storage.objects for insert to authenticated with check (bucket_id = 'notas');
create policy "notas: logado vê" on storage.objects for select to authenticated using (bucket_id = 'notas');
create policy "notas: gestor apaga" on storage.objects for delete to authenticated using (bucket_id = 'notas' and public.eh_gestor());
