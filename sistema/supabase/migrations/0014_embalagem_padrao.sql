-- Embalagem em que o insumo é comprado (lata de 300 g, caixa de 1 l). Preço e contagem passam a poder ser por embalagem.
alter table public.insumos
  add column if not exists embalagem_qtd numeric(12,3) check (embalagem_qtd is null or embalagem_qtd > 0),  -- na unidade de controle (0,3 kg)
  add column if not exists embalagem_nome text not null default '';                                           -- "lata", "caixa", "pacote"

-- Preenche com o que já se sabe das contagens feitas
update public.insumos i set embalagem_qtd = v.q, embalagem_nome = v.n from (values
 ('Nutella', 0.65, 'pote'), ('Leite condensado', 0.395, 'lata'), ('Creme de leite', 1, 'caixa'), ('Óleo de soja', 0.9, 'garrafa'),
 ('Leite integral', 1, 'caixa'), ('Farinha de trigo', 1, 'pacote'), ('Açúcar', 1, 'pacote'), ('Ovomaltine', 0.3, 'pote'),
 ('Leite em pó', 0.4, 'pacote'), ('Biscoito maisena', 0.74, 'pacote'), ('Palmito picado', 3, 'balde'), ('Milho em conserva', 2.3, 'lata'),
 ('Doce de leite', 4.6, 'balde'), ('Açúcar mascavo', 0.5, 'pacote'), ('Coco ralado', 1, 'pacote'), ('Cacau em pó', 0.5, 'pacote'),
 ('Amido de milho', 0.5, 'pacote'), ('Biscoito champagne', 0.3, 'pacote'), ('Café em grão', 5, 'saco'), ('Farinha de milho', 1, 'pacote'),
 ('Farinha de trigo integral', 1, 'pacote'), ('Xarope tangerina (Doppio)', 1, 'garrafa'), ('Xarope limão siciliano (Doppio)', 1, 'garrafa'),
 ('Xarope avelã (Doppio)', 1, 'garrafa'), ('Xarope cranberry (Doppio)', 1, 'garrafa'), ('Leite sem lactose', 1, 'caixa'), ('Leite vegetal (aveia)', 1, 'caixa'),
 ('Manteiga', 0.2, 'tablete'), ('Chocolate em pó', 1, 'pacote'), ('Fermento em pó', 0.1, 'lata'), ('Azeite', 0.5, 'garrafa'), ('Sal', 1, 'pacote'),
 ('Fubá', 1, 'pacote'), ('Canela em pó', 0.03, 'pote')
) as v(nome, q, n) where lower(i.nome) = lower(v.nome) and i.embalagem_qtd is null;
-- itens contados por unidade: a embalagem é a própria peça
update public.insumos set embalagem_qtd = 1 where unidade in ('un','pct','cx') and embalagem_qtd is null;
