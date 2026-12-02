-- Insumos e fornecedores de exemplo (edite ou apague pelo sistema)
insert into public.fornecedores (nome) values ('Supermercado'), ('Torrefação'), ('Laticínio');

insert into public.insumos (nome, categoria, unidade, estoque_minimo, contar_semanal, validade_padrao_dias) values
  ('Café em grão',            'Café',        'kg',  5,   true,  90),
  ('Leite integral',          'Laticínios',  'l',   20,  true,  7),
  ('Leite vegetal (aveia)',   'Laticínios',  'l',   4,   false, 180),
  ('Queijo mussarela',        'Laticínios',  'kg',  2,   true,  20),
  ('Presunto',                'Frios',       'kg',  1,   true,  15),
  ('Manteiga',                'Laticínios',  'kg',  1,   false, 60),
  ('Pão de queijo congelado', 'Congelados',  'kg',  3,   true,  120),
  ('Pão de forma',            'Padaria',     'pct', 3,   false, 7),
  ('Ovos',                    'Hortifruti',  'un',  30,  false, 20),
  ('Farinha de trigo',        'Mercearia',   'kg',  5,   false, 180),
  ('Açúcar',                  'Mercearia',   'kg',  5,   false, 365),
  ('Chocolate em pó',         'Mercearia',   'kg',  1,   false, 365),
  ('Laranja',                 'Hortifruti',  'kg',  5,   false, 10),
  ('Copo descartável 300 ml', 'Embalagens',  'un',  200, false, null),
  ('Tampa para copo 300 ml',  'Embalagens',  'un',  200, false, null),
  ('Guardanapo',              'Embalagens',  'pct', 5,   false, null),
  ('Água mineral 500 ml',     'Bebidas',     'un',  24,  false, 365);
