-- Caixa de notas: fotos de notas de compra enviadas pelo celular, para alguém lançar depois (a distância).
create table if not exists public.notas_pendentes (
  id uuid primary key default gen_random_uuid(),
  local_id uuid not null references public.locais(id),
  foto text not null,                       -- caminho no bucket "notas"
  observacao text not null default '',
  enviada_por uuid references public.perfis(id),
  enviada_em timestamptz not null default now(),
  processada_em timestamptz,
  processada_por uuid references public.perfis(id)
);
create index if not exists notas_pendentes_abertas_idx on public.notas_pendentes(processada_em, enviada_em desc);
alter table public.notas_pendentes enable row level security;
create policy "notas: ler" on public.notas_pendentes for select to authenticated using (true);
create policy "notas: usuário ativo envia" on public.notas_pendentes for insert to authenticated with check (public.papel_atual() is not null);
create policy "notas: gestor processa" on public.notas_pendentes for update to authenticated using (public.eh_gestor()) with check (public.eh_gestor());
create policy "notas: gestor apaga" on public.notas_pendentes for delete to authenticated using (public.eh_gestor());
alter publication supabase_realtime add table public.notas_pendentes;

-- Lista colada como contagem: ajusta o saldo da unidade para o contado (sobra vira entrada, falta vira saída FIFO).
create or replace function public.ajustar_para_contado(p_insumo uuid, p_quantidade numeric, p_local uuid, p_custo numeric default null, p_nota text default '')
returns numeric language plpgsql security definer set search_path = public as $$
declare uid uuid := public.usuario_ativo(); saldo_atual numeric; dif numeric; custo_ref numeric; v_lote uuid;
begin
  if p_quantidade is null or p_quantidade < 0 then raise exception 'Quantidade inválida'; end if;
  select saldo, custo_medio into saldo_atual, custo_ref from public.v_estoque_local where id = p_insumo and local_id = p_local;
  custo_ref := coalesce(nullif(p_custo, 0), nullif(custo_ref, 0), (select ultimo_custo from public.insumos where id = p_insumo), 0);
  dif := p_quantidade - coalesce(saldo_atual, 0);
  if dif > 0 then
    insert into public.lotes (insumo_id, quantidade_inicial, quantidade_atual, custo_unitario, nota, criado_por, local_id)
    values (p_insumo, dif, dif, custo_ref, coalesce(nullif(p_nota, ''), 'ajuste de contagem'), uid, p_local) returning id into v_lote;
    insert into public.movimentos (insumo_id, lote_id, tipo, motivo, quantidade, custo_unitario, observacao, criado_por, local_id)
    values (p_insumo, v_lote, 'entrada', 'ajuste_entrada', dif, custo_ref, 'contagem por lista', uid, p_local);
  elsif dif < 0 then
    perform public.registrar_saida(p_insumo, -dif, 'ajuste_saida', 'contagem por lista', null, p_local);
  end if;
  if p_custo is not null and p_custo > 0 then update public.insumos set ultimo_custo = p_custo where id = p_insumo; end if;
  return dif;
end $$;
grant execute on function public.ajustar_para_contado(uuid, numeric, uuid, numeric, text) to authenticated;
