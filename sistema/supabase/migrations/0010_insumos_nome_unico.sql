-- Nome de insumo único (sem diferenciar maiúsculas), para não nascerem duplicados na contagem.
create unique index if not exists insumos_nome_unico on public.insumos (lower(nome));
