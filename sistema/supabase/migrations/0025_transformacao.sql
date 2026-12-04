-- 0025: itens "assados" (transformação simples): um item feito na Casa pode ter um insumo de ORIGEM.
-- "Assei 12 pães de queijo" = produção de 12 "Pão de queijo assado"; o sistema dá saída sozinho em
-- 12 x 0,09 kg de "Pão de queijo congelado" no mesmo local. Custo do assado = custo do cru consumido.
-- Vendas do GrandChef no Córrego baixam o assado; se lá só houver o congelado (assaram na loja), baixam o congelado.

alter table public.insumos
  add column if not exists origem_insumo_id uuid references public.insumos(id),
  add column if not exists origem_qtd numeric(12,4) check (origem_qtd is null or origem_qtd > 0);
comment on column public.insumos.origem_insumo_id is 'Para itens feitos na Casa por transformação simples (assar, descongelar): o insumo cru que sai automaticamente na produção.';
comment on column public.insumos.origem_qtd is 'Quanto do insumo de origem (na unidade dele) sai por 1 unidade produzida.';

-- Produção v2: entrada do item pronto; se tiver origem, saída automática do cru e custo = custo do cru consumido.
create or replace function public.registrar_producao(
  p_insumo uuid, p_quantidade numeric, p_local uuid default null, p_observacao text default '', p_validade date default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_nome text; v_tipo text; v_dias int; v_custo numeric; v_custo_ficha numeric;
  v_origem uuid; v_origem_qtd numeric; v_origem_nome text; v_origem_un text; v_custo_origem numeric; v_local uuid := coalesce(p_local, public.local_padrao());
begin
  perform public.usuario_ativo();
  select nome, tipo, validade_padrao_dias, ultimo_custo, origem_insumo_id, origem_qtd
    into v_nome, v_tipo, v_dias, v_custo, v_origem, v_origem_qtd from public.insumos where id = p_insumo;
  if v_nome is null then raise exception 'Item não encontrado'; end if;
  if v_tipo <> 'produzido' then raise exception '"%" não é um item feito na Casa; o que é comprado entra como compra', v_nome; end if;
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Quantidade deve ser maior que zero'; end if;
  select fc.custo_porcao / coalesce(nullif(p.insumo_fator, 0), 1) into v_custo_ficha
  from public.produtos p join public.v_fichas_custo fc on fc.produto_id = p.id
  where p.insumo_id = p_insumo and coalesce(fc.custo_porcao, 0) > 0
  order by p.preparo desc limit 1;
  if v_origem is not null and coalesce(v_origem_qtd, 0) > 0 then
    select nome, unidade into v_origem_nome, v_origem_un from public.insumos where id = v_origem;
    select coalesce(custo_medio, 0) into v_custo_origem from public.v_estoque_local where id = v_origem and local_id = v_local;
    if coalesce(v_custo_origem, 0) <= 0 then select coalesce(ultimo_custo, 0) into v_custo_origem from public.insumos where id = v_origem; end if;
    perform public.registrar_saida(v_origem, round(p_quantidade * v_origem_qtd, 3), 'producao',
      trim(coalesce(p_observacao, '') || format(' (virou %s %s)', trim(to_char(p_quantidade, 'FM999999990.###')), v_nome)), null, v_local);
    v_custo_ficha := coalesce(v_custo_ficha, v_custo_origem * v_origem_qtd);
  end if;
  return public.registrar_entrada(p_insumo, p_quantidade, coalesce(v_custo_ficha, v_custo, 0),
    coalesce(p_validade, case when coalesce(v_dias, 0) > 0 then current_date + v_dias end),
    null, '', null, coalesce(p_observacao, ''), 'producao', v_local);
end $$;
grant execute on function public.registrar_producao(uuid, numeric, uuid, text, date) to authenticated;

-- gc_mover v2: se o item vendido (assado) não tem saldo suficiente na loja, baixa o cru de origem que estiver lá.
create or replace function public.gc_mover(p_insumo uuid, p_quantidade numeric, p_local uuid, p_obs text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  faltou numeric := 0; v_nome text; v_un text; v_ativo boolean; custo numeric;
  v_origem uuid; v_origem_qtd numeric; v_saldo numeric; v_direto numeric; v_resto numeric; v_onome text; v_oun text; v_osaldo numeric; faltou_o numeric := 0;
  res jsonb := '[]'::jsonb;
begin
  select nome, unidade, ativo, origem_insumo_id, origem_qtd into v_nome, v_un, v_ativo, v_origem, v_origem_qtd from public.insumos where id = p_insumo;
  if not coalesce(v_ativo, false) or abs(p_quantidade) < 0.0005 then return '[]'::jsonb; end if;  -- item inativo = não controlado
  if p_quantidade > 0 then
    select coalesce(saldo, 0) into v_saldo from public.v_estoque_local where id = p_insumo and local_id = p_local;
    v_saldo := coalesce(v_saldo, 0);
    if v_origem is not null and coalesce(v_origem_qtd, 0) > 0 and p_quantidade > v_saldo + 0.0005 then
      select coalesce(saldo, 0) into v_osaldo from public.v_estoque_local where id = v_origem and local_id = p_local;
      if coalesce(v_osaldo, 0) > 0.0005 then
        v_direto := greatest(v_saldo, 0); v_resto := p_quantidade - v_direto;
        if v_direto > 0.0005 then
          perform public.registrar_saida(p_insumo, round(v_direto, 3), 'venda', p_obs, null, p_local);
          res := res || jsonb_build_object('insumo_id', p_insumo, 'insumo', v_nome, 'unidade', v_un, 'quantidade', round(v_direto, 3), 'faltou', 0);
        end if;
        select nome, unidade into v_onome, v_oun from public.insumos where id = v_origem;
        faltou_o := public.registrar_saida(v_origem, round(v_resto * v_origem_qtd, 3), 'venda', p_obs || format(' (%s assado na loja)', v_nome), null, p_local);
        res := res || jsonb_build_object('insumo_id', v_origem, 'insumo', v_onome, 'unidade', v_oun, 'quantidade', round(v_resto * v_origem_qtd, 3), 'faltou', round(coalesce(faltou_o, 0), 3));
        return res;
      end if;
    end if;
    faltou := public.registrar_saida(p_insumo, round(p_quantidade, 3), 'venda', p_obs, null, p_local);
  else
    select coalesce(custo_medio, ultimo_custo, 0) into custo from public.v_estoque_local where id = p_insumo and local_id = p_local;
    perform public.registrar_entrada(p_insumo, round(-p_quantidade, 3), coalesce(custo, 0), null, null, '', null, p_obs || ' [estorno]', 'devolucao', p_local);
  end if;
  return jsonb_build_array(jsonb_build_object('insumo_id', p_insumo, 'insumo', v_nome, 'unidade', v_un, 'quantidade', round(p_quantidade, 3), 'faltou', round(coalesce(faltou, 0), 3)));
end $$;

-- Itens assados na Casa
insert into public.insumos (nome, categoria, unidade, estoque_minimo, contar_semanal, validade_padrao_dias, ultimo_custo, ativo, observacao, marca, tipo, localizacao, embalagem_qtd, embalagem_nome, origem_insumo_id, origem_qtd)
select 'Pão de queijo assado', 'Feitos na Casa', 'un', 0, false, 1, round(coalesce(i.ultimo_custo, 0) * 0.09, 4), true,
  'Assado na Casa a partir do congelado (~90 g cada). "Assei/tirei pra assar 12 pães de queijo" = produção de 12; o congelado sai sozinho (12 x 0,09 kg).', '', 'produzido', '', 1, '', i.id, 0.09
from public.insumos i where i.nome = 'Pão de queijo congelado' and not exists (select 1 from public.insumos where nome = 'Pão de queijo assado');

insert into public.insumos (nome, categoria, unidade, estoque_minimo, contar_semanal, validade_padrao_dias, ultimo_custo, ativo, observacao, marca, tipo, localizacao, embalagem_qtd, embalagem_nome, origem_insumo_id, origem_qtd)
select 'Croissant assado', 'Feitos na Casa', 'un', 0, false, 1, coalesce(i.ultimo_custo, 0), true,
  'Assado na Casa a partir do congelado. "Assei 20 croissants" = produção de 20; o congelado sai sozinho (1 por 1).', '', 'produzido', '', 1, '', i.id, 1
from public.insumos i where i.nome = 'Croissant congelado' and not exists (select 1 from public.insumos where nome = 'Croissant assado');

update public.insumos set observacao = 'Cru/congelado, em kg (~90 g por pão). Para assar: registre produção de "Pão de queijo assado"; só envie congelado para a loja se a pessoa disser que foi congelado.'
 where nome = 'Pão de queijo congelado';
update public.insumos set observacao = 'Unidade = 1 croissant congelado. Pacote de 2,7 kg com 20 (4 queijos ou frango). Para assar: produção de "Croissant assado".'
 where nome = 'Croissant congelado';

-- Fichas dos produtos vendidos passam a usar o item assado (1 un por porção)
update public.ficha_itens fi set insumo_id = (select id from public.insumos where nome = 'Pão de queijo assado'), quantidade = 1, unidade = 'un'
 where fi.produto_id = (select id from public.produtos where nome = 'Pão de queijo')
   and fi.insumo_id = (select id from public.insumos where nome = 'Pão de queijo congelado');
update public.fichas set rendimento = 1 where produto_id = (select id from public.produtos where nome = 'Pão de queijo') and rendimento = 18;
update public.ficha_itens fi set insumo_id = (select id from public.insumos where nome = 'Croissant assado')
 where fi.produto_id = (select id from public.produtos where nome = 'Croissant')
   and fi.insumo_id = (select id from public.insumos where nome = 'Croissant congelado');
