-- Modelo v4 do estoque (dezembro/2026):
--   * Casa: entradas (compra), saídas manuais ("peguei 3 farinhas") e PRODUÇÃO = entrada do item pronto
--     ("fiz 3 tortas"), sem baixar os ingredientes da ficha. Os ingredientes a pessoa dá saída à parte.
--   * Café Córrego volta a ter estoque: o que a Casa envia vira transferência (lotes no Córrego) e as
--     vendas do GrandChef baixam esse estoque pelas fichas técnicas (experimento de um mês).
--   * O GrandChef NUNCA mexe no estoque da Casa: as funções gc_* só escrevem no Córrego.
--   * Café Cambuí continua sem estoque (recebe envio).

-- 1) Córrego com estoque de novo
update public.locais set ativo = true, destino = true where id = 'a0000000-0000-4000-8000-000000000001';

-- 2) Tipo de insumo "produzido" (feito na Casa) e ligação produto -> insumo
alter table public.insumos drop constraint if exists insumos_tipo_check;
alter table public.insumos add constraint insumos_tipo_check check (tipo in ('producao','revenda','embalagem','limpeza','produzido','outro'));

alter table public.produtos add column if not exists insumo_id uuid references public.insumos(id) on delete set null;
alter table public.produtos add column if not exists insumo_fator numeric(12,4) not null default 1 check (insumo_fator > 0);
comment on column public.produtos.insumo_id is 'Produto vendido/usado direto do estoque: baixa este insumo (1 porção = insumo_fator unidades) em vez dos ingredientes da ficha.';
create index if not exists produtos_insumo_idx on public.produtos(insumo_id);

-- 3) Cria os itens "feitos na Casa" (doces, bolos e preparos) e liga aos produtos
do $$
declare r record; v_id uuid; v_un text; v_emb text; v_fator numeric;
begin
  for r in
    select p.id, p.nome, c.nome as categoria, f.rendimento, fc.custo_porcao
    from public.produtos p
    join public.categorias c on c.id = p.categoria_id
    join public.fichas f on f.produto_id = p.id
    left join public.v_fichas_custo fc on fc.produto_id = p.id
    where (c.nome = 'Doces e bolos' and p.nome <> 'Tortinha') or c.nome = 'Preparos da casa'
  loop
    if r.nome in ('Bacon frito','Calabresa ralada','Caponata','Humus','Molho pesto') then v_un := 'kg'; v_fator := 0.001; v_emb := null;  -- ficha em gramas
    elsif r.nome = 'Cobertura de chocolate' then v_un := 'kg'; v_fator := 1; v_emb := null;
    elsif r.nome = 'Geleia de morango' then v_un := 'un'; v_fator := 1; v_emb := null;         -- potes
    elsif r.nome like 'Bolo%' then v_un := 'un'; v_fator := 1; v_emb := 'bolo';
    elsif r.nome like 'Torta%' or r.nome = 'Cheesecake' then v_un := 'un'; v_fator := 1; v_emb := 'torta';
    elsif r.nome like 'Strudel%' then v_un := 'un'; v_fator := 1; v_emb := 'strudel';
    elsif r.nome like 'Brownie%' then v_un := 'un'; v_fator := 1; v_emb := 'forma';
    elsif r.nome = 'Pão da casa' then v_un := 'un'; v_fator := 1; v_emb := 'fornada';
    else v_un := 'un'; v_fator := 1; v_emb := 'receita';
    end if;
    select id into v_id from public.insumos where lower(nome) = lower(r.nome) limit 1;
    if v_id is null then
      insert into public.insumos (nome, categoria, unidade, tipo, embalagem_qtd, embalagem_nome, ultimo_custo, validade_padrao_dias, contar_semanal, observacao)
      values (r.nome, 'Feitos na Casa', v_un, 'produzido',
              case when v_emb is null then null else r.rendimento end, coalesce(v_emb, ''),
              round(coalesce(r.custo_porcao, 0) / v_fator, 4), 5, false,
              'Feito na Casa. Unidade = ' || case when v_emb is null then v_un else 'porção; 1 ' || v_emb || ' = ' || r.rendimento::text || ' porções' end)
      returning id into v_id;
    else
      update public.insumos set tipo = 'produzido' where id = v_id;
    end if;
    update public.produtos set insumo_id = v_id, insumo_fator = v_fator where id = r.id;
  end loop;
end $$;

-- 4) Motivos novos: 'venda' (baixa pelo GrandChef); 'producao' também vale como ENTRADA (item pronto)
alter table public.movimentos drop constraint if exists movimentos_motivo_check;
alter table public.movimentos add constraint movimentos_motivo_check check (motivo in (
  'compra','devolucao','ajuste_entrada','transferencia_entrada','producao',
  'desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','transferencia_saida','envio','venda','outro'));

create or replace function public.registrar_entrada(
  p_insumo uuid, p_quantidade numeric, p_custo_unitario numeric,
  p_validade date default null, p_fornecedor uuid default null,
  p_nota text default '', p_nota_foto text default null, p_observacao text default '',
  p_motivo text default 'compra', p_local uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); v_lote uuid; v_local uuid := coalesce(p_local, public.local_padrao());
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_motivo not in ('compra','devolucao','ajuste_entrada','producao') then raise exception 'Motivo de entrada inválido'; end if;
  insert into public.lotes (insumo_id, fornecedor_id, quantidade_inicial, quantidade_atual, custo_unitario, validade, nota, nota_foto, criado_por, local_id)
  values (p_insumo, p_fornecedor, p_quantidade, p_quantidade, coalesce(p_custo_unitario, 0), p_validade, coalesce(p_nota, ''), p_nota_foto, uid, v_local)
  returning id into v_lote;
  insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id)
  values (p_insumo, v_lote, 'entrada', p_motivo, p_quantidade, coalesce(p_custo_unitario, 0), coalesce(p_observacao, ''), uid, v_local);
  if p_motivo in ('compra','ajuste_entrada','producao') and coalesce(p_custo_unitario, 0) > 0 then
    update public.insumos set ultimo_custo = p_custo_unitario where id = p_insumo;
  end if;
  return v_lote;
end $$;

-- Produção: entrada do item pronto na Casa. Custo = custo da ficha por porção; validade = padrão do item.
create or replace function public.registrar_producao(
  p_insumo uuid, p_quantidade numeric, p_local uuid default null, p_observacao text default '', p_validade date default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_nome text; v_tipo text; v_dias int; v_custo numeric; v_custo_ficha numeric;
begin
  perform public.usuario_ativo();
  select nome, tipo, validade_padrao_dias, ultimo_custo into v_nome, v_tipo, v_dias, v_custo from public.insumos where id = p_insumo;
  if v_nome is null then raise exception 'Item não encontrado'; end if;
  if v_tipo <> 'produzido' then raise exception '"%" não é um item feito na Casa; o que é comprado entra como compra', v_nome; end if;
  select fc.custo_porcao / coalesce(nullif(p.insumo_fator, 0), 1) into v_custo_ficha
  from public.produtos p join public.v_fichas_custo fc on fc.produto_id = p.id
  where p.insumo_id = p_insumo and coalesce(fc.custo_porcao, 0) > 0
  order by p.preparo desc limit 1;
  return public.registrar_entrada(p_insumo, p_quantidade, coalesce(v_custo_ficha, v_custo, 0),
    coalesce(p_validade, case when coalesce(v_dias, 0) > 0 then current_date + v_dias end),
    null, '', null, coalesce(p_observacao, ''), 'producao', p_local);
end $$;
grant execute on function public.registrar_producao(uuid, numeric, uuid, text, date) to authenticated;

create or replace function public.registrar_saida(
  p_insumo uuid, p_quantidade numeric, p_motivo text,
  p_observacao text default '', p_contagem uuid default null, p_local uuid default null
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public.usuario_ativo(); v_local uuid := coalesce(p_local, (select local_id from public.contagens where id = p_contagem), public.local_padrao());
  restante numeric := p_quantidade; r record; usar numeric; custo_ref numeric;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  if p_motivo not in ('producao','desperdicio','consumo_equipe','cortesia','degustacao','ajuste_saida','venda','outro') then raise exception 'Motivo de saída inválido'; end if;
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
    values (p_insumo, null, 'saida', p_motivo, restante, coalesce(custo_ref, (select ultimo_custo from public.insumos where id = p_insumo), 0), trim(coalesce(p_observacao, '') || ' [saldo insuficiente: saída sem lote]'), p_contagem, uid, v_local);
  end if;
  return restante;
end $$;

-- 5) Enviar: para loja COM estoque (Córrego) vira transferência (lotes lá); para loja sem estoque (Cambuí) é só saída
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
  select * into v_dest from public.locais where id = p_destino and destino;
  if v_dest.id is null then raise exception 'Destino inválido'; end if;
  if v_dest.ativo then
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

-- 6) Vendas do GrandChef
create table if not exists public.vendas_gc_dias (
  dia date primary key,
  pedidos int not null default 0,
  faturamento numeric(12,2) not null default 0,
  recebido_em timestamptz not null default now(),
  baixado_em timestamptz,
  resultado jsonb not null default '{}'::jsonb
);
create table if not exists public.vendas_gc_itens (
  dia date not null references public.vendas_gc_dias(dia) on delete cascade,
  chave text not null,                       -- nome normalizado do produto no GrandChef
  descricao text not null,
  gc_id text,
  quantidade numeric(12,3) not null default 0,
  valor numeric(12,2) not null default 0,
  baixado numeric(12,3) not null default 0,  -- quanto já virou saída no Córrego
  primary key (dia, chave)
);
-- De/para: nome do produto no GrandChef -> produto do cardápio (baixa pela ficha) OU insumo direto
create table if not exists public.grandchef_produtos (
  chave text primary key,
  descricao text not null,
  gc_id text,
  produto_id uuid references public.produtos(id) on delete set null,
  insumo_id uuid references public.insumos(id) on delete set null,
  fator numeric(12,4) not null default 1 check (fator > 0),
  ignorar boolean not null default false,
  visto_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create trigger grandchef_produtos_atualizado before update on public.grandchef_produtos for each row execute function public.tocar_atualizado_em();

alter table public.vendas_gc_dias enable row level security;
alter table public.vendas_gc_itens enable row level security;
alter table public.grandchef_produtos enable row level security;
create policy "vendas_gc_dias: equipe lê" on public.vendas_gc_dias for select to authenticated using (public.usuario_ativo() is not null);
create policy "vendas_gc_itens: equipe lê" on public.vendas_gc_itens for select to authenticated using (public.usuario_ativo() is not null);
create policy "grandchef_produtos: equipe lê" on public.grandchef_produtos for select to authenticated using (public.usuario_ativo() is not null);
create policy "grandchef_produtos: gestor edita" on public.grandchef_produtos for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());

-- Nome normalizado: minúsculas, sem acento, sem parênteses, sem "fatia", espaços simples
create or replace function public.gc_normaliza(t text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(
    lower(translate(coalesce(t, ''), 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc')),
    '\([^)]*\)', ' ', 'g'), '\m(fatia|fatias|unidade|un)\M', ' ', 'g'), '\s+', ' ', 'g'))
$$;

-- Baixa (ou devolve, se p_porcoes < 0) um produto vendido: insumo ligado, senão desce na ficha. Só no local passado.
create or replace function public.gc_baixar_produto(p_produto uuid, p_porcoes numeric, p_local uuid, p_obs text, p_nivel int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rend numeric; v_insumo uuid; v_fator numeric; r record; usar numeric; res jsonb := '[]'::jsonb;
begin
  if p_nivel > 6 or p_porcoes = 0 then return res; end if;
  select insumo_id, insumo_fator into v_insumo, v_fator from public.produtos where id = p_produto;
  if v_insumo is not null then
    return public.gc_mover(v_insumo, p_porcoes * coalesce(v_fator, 1), p_local, p_obs);
  end if;
  select rendimento into rend from public.fichas where produto_id = p_produto;
  if rend is null or rend <= 0 then raise exception 'sem ficha técnica'; end if;
  for r in select fi.quantidade_base, fi.insumo_id, fi.sub_produto_id from public.ficha_itens fi where fi.produto_id = p_produto and fi.opcao_id is null loop
    usar := r.quantidade_base * p_porcoes / rend;
    if r.insumo_id is not null then
      res := res || public.gc_mover(r.insumo_id, usar, p_local, p_obs);
    elsif r.sub_produto_id is not null and r.sub_produto_id <> p_produto then
      res := res || public.gc_baixar_produto(r.sub_produto_id, usar, p_local, p_obs, p_nivel + 1);
    end if;
  end loop;
  return res;
end $$;

create or replace function public.gc_mover(p_insumo uuid, p_quantidade numeric, p_local uuid, p_obs text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare faltou numeric := 0; v_nome text; v_un text; v_ativo boolean; custo numeric;
begin
  select nome, unidade, ativo into v_nome, v_un, v_ativo from public.insumos where id = p_insumo;
  if not coalesce(v_ativo, false) or abs(p_quantidade) < 0.0005 then return '[]'::jsonb; end if;  -- item inativo = não controlado
  if p_quantidade > 0 then
    faltou := public.registrar_saida(p_insumo, round(p_quantidade, 3), 'venda', p_obs, null, p_local);
  else
    select coalesce(custo_medio, ultimo_custo, 0) into custo from public.v_estoque_local where id = p_insumo and local_id = p_local;
    perform public.registrar_entrada(p_insumo, round(-p_quantidade, 3), coalesce(custo, 0), null, null, '', null, p_obs || ' [estorno]', 'devolucao', p_local);
  end if;
  return jsonb_build_array(jsonb_build_object('insumo_id', p_insumo, 'insumo', v_nome, 'unidade', v_un, 'quantidade', round(p_quantidade, 3), 'faltou', round(coalesce(faltou, 0), 3)));
end $$;

-- Aplica no Córrego o que ainda não foi baixado do dia (diferença entre vendido e baixado). Idempotente.
create or replace function public.gc_baixar_dia(p_dia date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c_corrego constant uuid := 'a0000000-0000-4000-8000-000000000001';  -- NUNCA a Casa
  papel text; v_usuario uuid; it record; m record; delta numeric; obs text; parcial jsonb; x jsonb;
  baixas jsonb := '{}'::jsonb; sem_mapa jsonb := '[]'::jsonb; erros jsonb := '[]'::jsonb; n_itens int := 0; n_porcoes numeric := 0; res jsonb;
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' and not public.eh_gestor() then raise exception 'Sem permissão'; end if;
  if not exists (select 1 from public.locais where id = c_corrego and ativo) then raise exception 'Café Córrego sem estoque ativo'; end if;
  if not exists (select 1 from public.vendas_gc_dias where dia = p_dia) then return jsonb_build_object('erro', 'dia não recebido'); end if;
  -- Movimentos em nome do gestor principal (o GrandChef não tem usuário)
  v_usuario := coalesce(auth.uid(), (select pf.id from public.perfis pf where pf.papel = 'admin' and pf.ativo order by pf.criado_em limit 1));
  perform set_config('app.usuario', v_usuario::text, true);
  for it in select * from public.vendas_gc_itens where dia = p_dia order by descricao loop
    delta := it.quantidade - it.baixado;
    if abs(delta) < 0.0005 then continue; end if;
    select * into m from public.grandchef_produtos where chave = it.chave;
    if m.chave is null then
      insert into public.grandchef_produtos (chave, descricao, gc_id, produto_id)
      values (it.chave, it.descricao, it.gc_id, (select p.id from public.produtos p where public.gc_normaliza(p.nome) = it.chave and not p.preparo and p.ativo order by p.nome limit 1))
      returning * into m;
    else
      update public.grandchef_produtos set visto_em = now(), descricao = it.descricao, gc_id = coalesce(it.gc_id, gc_id) where chave = it.chave;
    end if;
    if m.ignorar then
      update public.vendas_gc_itens set baixado = quantidade where dia = p_dia and chave = it.chave;
      continue;
    end if;
    if m.produto_id is null and m.insumo_id is null then
      sem_mapa := sem_mapa || jsonb_build_object('chave', it.chave, 'descricao', it.descricao, 'quantidade', it.quantidade);
      continue;
    end if;
    obs := 'GrandChef ' || to_char(p_dia, 'DD/MM') || ': ' || it.descricao || ' x' || trim(to_char(delta, 'FM9999990.###'));
    begin
      if m.insumo_id is not null then
        parcial := public.gc_mover(m.insumo_id, delta * m.fator, c_corrego, obs);
      else
        parcial := public.gc_baixar_produto(m.produto_id, delta, c_corrego, obs);
      end if;
      for x in select * from jsonb_array_elements(parcial) loop
        baixas := jsonb_set(baixas, array[x->>'insumo_id'], jsonb_build_object(
          'insumo', x->>'insumo', 'unidade', x->>'unidade',
          'quantidade', coalesce((baixas->(x->>'insumo_id')->>'quantidade')::numeric, 0) + (x->>'quantidade')::numeric,
          'faltou', coalesce((baixas->(x->>'insumo_id')->>'faltou')::numeric, 0) + (x->>'faltou')::numeric));
      end loop;
      update public.vendas_gc_itens set baixado = quantidade where dia = p_dia and chave = it.chave;
      n_itens := n_itens + 1; n_porcoes := n_porcoes + delta;
    exception when others then
      erros := erros || jsonb_build_object('descricao', it.descricao, 'erro', sqlerrm);
    end;
  end loop;
  delete from public.vendas_gc_itens where dia = p_dia and quantidade = 0 and baixado = 0;
  -- Baixas do dia = o que já havia em rodadas anteriores + esta rodada, somadas por item
  select coalesce(jsonb_agg(jsonb_build_object('insumo', insumo, 'unidade', unidade, 'quantidade', q, 'faltou', f) order by insumo), '[]'::jsonb) into parcial
  from (
    select v->>'insumo' as insumo, max(v->>'unidade') as unidade, sum((v->>'quantidade')::numeric) as q, sum((v->>'faltou')::numeric) as f
    from jsonb_array_elements((select coalesce(resultado->'baixas', '[]'::jsonb) from public.vendas_gc_dias where dia = p_dia) || (select coalesce(jsonb_agg(v), '[]'::jsonb) from jsonb_each(baixas) e(k, v))) v
    group by v->>'insumo'
  ) t;
  res := jsonb_build_object('dia', p_dia,
    'itens', (select count(*) from public.vendas_gc_itens where dia = p_dia and baixado <> 0),
    'porcoes', (select coalesce(sum(baixado), 0) from public.vendas_gc_itens where dia = p_dia),
    'baixas', parcial,
    'faltas', (select coalesce(jsonb_agg(v order by v->>'insumo'), '[]'::jsonb) from jsonb_array_elements(parcial) v where (v->>'faltou')::numeric > 0),
    'sem_mapa', sem_mapa, 'erros', erros, 'rodada', jsonb_build_object('itens', n_itens, 'porcoes', n_porcoes), 'em', now());
  update public.vendas_gc_dias set baixado_em = now(), resultado = res where dia = p_dia;
  return res;
end $$;

-- Recebe um dia do coletor (itens = [{produto_id, produto, quantidade, total}]) e já baixa. Dias antes do início são ignorados.
create or replace function public.gc_receber_dia(p_dia date, p_pedidos int, p_faturamento numeric, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare papel text; c_inicio constant date := '2026-12-04';
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor recebe vendas'; end if;
  if p_dia < c_inicio then return jsonb_build_object('ignorado', true, 'motivo', 'antes do início do controle (' || c_inicio || ')'); end if;
  insert into public.vendas_gc_dias (dia, pedidos, faturamento, recebido_em) values (p_dia, coalesce(p_pedidos, 0), coalesce(p_faturamento, 0), now())
  on conflict (dia) do update set pedidos = excluded.pedidos, faturamento = excluded.faturamento, recebido_em = now();
  -- o que sumiu do dia (pedido cancelado depois) fica com quantidade 0 e é estornado na baixa
  update public.vendas_gc_itens set quantidade = 0, valor = 0 where dia = p_dia;
  insert into public.vendas_gc_itens (dia, chave, descricao, gc_id, quantidade, valor)
  select p_dia, public.gc_normaliza(i->>'produto'), max(i->>'produto'), max(i->>'produto_id'),
         sum(coalesce((i->>'quantidade')::numeric, 0)), sum(coalesce((i->>'total')::numeric, 0))
  from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) i
  where coalesce(i->>'produto', '') <> ''
  group by public.gc_normaliza(i->>'produto')
  on conflict (dia, chave) do update set descricao = excluded.descricao, gc_id = coalesce(excluded.gc_id, vendas_gc_itens.gc_id), quantidade = excluded.quantidade, valor = excluded.valor;
  return public.gc_baixar_dia(p_dia);
end $$;
revoke execute on function public.gc_receber_dia(date, int, numeric, jsonb) from public, anon, authenticated;
revoke execute on function public.gc_mover(uuid, numeric, uuid, text) from public, anon, authenticated;
revoke execute on function public.gc_baixar_produto(uuid, numeric, uuid, text, int) from public, anon, authenticated;
grant execute on function public.gc_baixar_dia(date) to authenticated;   -- gestor pode reprocessar um dia pela tela

-- Água filtrada e gelo não são itens controlados: inativos, a baixa do GrandChef pula
update public.insumos set ativo = false where nome in ('Água filtrada', 'Gelo (porção)');

-- De/para inicial (nomes como aparecem no GrandChef -> produto do cardápio)
insert into public.grandchef_produtos (chave, descricao, produto_id)
select public.gc_normaliza(v.gc), v.gc, p.id
from (values
 ('CAFE ESPRESSO SIMPLES','Expresso simples'), ('PAO DE QUEIJO NA CHAPA','Pão de queijo na chapa'), ('SUCO MARACUJA','Suco de frutas congeladas'),
 ('PAO DO CORUJINHA','Pão do Corujinha'), ('CAFÉ COM LEITE','Café com leite'), ('PAO CAIPIRA COM  BACON','Pão caipira com bacon'),
 ('MACCHIATO','Macchiato'), ('CAFÉ DA CASA COADO (ESPECIAL DA CASA)','Café da casa'), ('TORTA GELADA  MANTIQUEIRA  FATIA','Torta da Mantiqueira'),
 ('CROIASSANT DE FRANGO','Croissant'), ('AFFOGATO','Affogato'), ('CAPUCCINO ITALIANO','Cappuccino italiano'), ('CROIASSANT 4 QUEIJOS','Croissant'),
 ('ESPRESSO TONICA COM XAROPE  (TANG -VER -LIMAO -MAÇA)','Espresso tônica limão'), ('AGUA COM GAS','Água com gás'),
 ('PAO CAIPIRA COM QUEIJO  E  BACON','Pão caipira com queijo e bacon'), ('BOLO BANANA','Bolo de banana'), ('SUCO MORANGO','Suco de frutas congeladas'),
 ('CAFÉ NUTELLA','Café Nutella'), ('PAO CAIPIRA COM QUEIJO','Pão caipira com queijo')
) v(gc, nome) join public.produtos p on p.nome = v.nome
on conflict (chave) do nothing;

-- 7) bot_aplicar v5: produção = entrada do item pronto (insumo_id), sem baixar ficha
create or replace function public.bot_aplicar(p_usuario uuid, p_acoes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb; r jsonb := '[]'::jsonb; papel text; res numeric; v uuid; v_nome text; obs text; agora timestamptz := now();
begin
  papel := coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb->>'role';
  if coalesce(papel, '') <> 'service_role' and current_user <> 'postgres' then raise exception 'Só o servidor pode aplicar ações do bot'; end if;
  perform set_config('app.usuario', p_usuario::text, true);
  for a in select * from jsonb_array_elements(p_acoes) loop
    obs := coalesce(a->>'observacao', 'via Telegram');
    if a->>'tipo' = 'planejamento' then
      select p.nome into v_nome from public.produtos p where p.id = (a->>'produto_id')::uuid;
    else
      select i.nome into v_nome from public.insumos i where i.id = (a->>'insumo_id')::uuid;
    end if;
    begin
      if a->>'tipo' = 'compra' then
        v := public.registrar_entrada((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce((a->>'custo_unitario')::numeric, 0),
               (a->>'validade')::date, null, obs, a->>'nota_foto', obs, 'compra', (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'compra', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'em', agora);
      elsif a->>'tipo' = 'transferencia' then
        res := public.transferir((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'origem_id')::uuid, (a->>'destino_id')::uuid, obs);
        if a->>'pedido_id' is not null then
          update public.pedidos set atendido_em = agora, atendido_por = p_usuario where id = (a->>'pedido_id')::uuid and atendido_em is null;
        end if;
        r := r || jsonb_build_object('ok', true, 'tipo', 'transferencia', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'envio' then
        res := public.enviar((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'destino_id')::uuid, obs, (a->>'origem_id')::uuid);
        if a->>'pedido_id' is not null then
          update public.pedidos set atendido_em = agora, atendido_por = p_usuario where id = (a->>'pedido_id')::uuid and atendido_em is null;
        end if;
        r := r || jsonb_build_object('ok', true, 'tipo', 'envio', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'saida' then
        res := public.registrar_saida((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, coalesce(a->>'motivo', 'outro'), obs, null, (a->>'local_id')::uuid);
        r := r || jsonb_build_object('ok', true, 'tipo', 'saida', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'faltou', res, 'em', agora);
      elsif a->>'tipo' = 'contagem' then
        res := public.ajustar_para_contado((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, (a->>'custo_unitario')::numeric, obs);
        r := r || jsonb_build_object('ok', true, 'tipo', 'contagem', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'diferenca', res, 'em', agora);
      elsif a->>'tipo' = 'producao' then
        v := public.registrar_producao((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'local_id')::uuid, obs, (a->>'validade')::date);
        r := r || jsonb_build_object('ok', true, 'tipo', 'producao', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'em', agora);
      elsif a->>'tipo' = 'pedido' then
        insert into public.pedidos (insumo_id, quantidade, origem_id, destino_id, observacao, pedido_por)
        values ((a->>'insumo_id')::uuid, (a->>'quantidade')::numeric, (a->>'origem_id')::uuid, (a->>'destino_id')::uuid, obs, p_usuario) returning id into v;
        r := r || jsonb_build_object('ok', true, 'tipo', 'pedido', 'insumo', v_nome, 'quantidade', (a->>'quantidade')::numeric, 'pedido_id', v, 'em', agora);
      elsif a->>'tipo' = 'cancelar_pedido' then
        update public.pedidos set cancelado_em = agora where id = (a->>'pedido_id')::uuid and atendido_em is null;
        r := r || jsonb_build_object('ok', true, 'tipo', 'cancelar_pedido', 'insumo', v_nome, 'em', agora);
      elsif a->>'tipo' = 'cadastro' then
        update public.insumos set
          estoque_minimo = coalesce((a->>'estoque_minimo')::numeric, estoque_minimo),
          marca = coalesce(a->>'marca', marca),
          embalagem_qtd = coalesce((a->>'embalagem_qtd')::numeric, embalagem_qtd),
          embalagem_nome = coalesce(a->>'embalagem_nome', embalagem_nome),
          contar_semanal = coalesce((a->>'contar_semanal')::boolean, contar_semanal),
          nome = coalesce(nullif(a->>'novo_nome', ''), nome)
        where id = (a->>'insumo_id')::uuid;
        if nullif(a->>'codigo_barras', '') is not null then
          insert into public.codigos_barras (codigo, insumo_id, marca) values (a->>'codigo_barras', (a->>'insumo_id')::uuid, coalesce(a->>'marca', ''))
          on conflict (codigo) do update set insumo_id = excluded.insumo_id;
        end if;
        if nullif(a->>'preco_embalagem', '') is not null then
          perform public.definir_preco((a->>'insumo_id')::uuid, (a->>'preco_embalagem')::numeric / coalesce((a->>'embalagem_qtd')::numeric, (select coalesce(embalagem_qtd, 1) from public.insumos where id = (a->>'insumo_id')::uuid)));
        end if;
        r := r || jsonb_build_object('ok', true, 'tipo', 'cadastro', 'insumo', v_nome, 'em', agora);
      else
        r := r || jsonb_build_object('ok', false, 'erro', 'tipo desconhecido', 'insumo', v_nome);
      end if;
    exception when others then
      r := r || jsonb_build_object('ok', false, 'erro', sqlerrm, 'insumo', v_nome, 'tipo', a->>'tipo');
    end;
  end loop;
  return r;
end $$;
revoke execute on function public.bot_aplicar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bot_aplicar(uuid, jsonb) to service_role;
