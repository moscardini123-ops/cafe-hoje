-- Neste início só a Casa tem estoque controlado. O Café Córrego (inclusive o Empório) deixa de ter saldo
-- acompanhado: fica ativo = false (some das telas e do bot) e destino = true (recebe envios e pedidos).
-- Os lotes contados lá continuam no banco, para quando o estoque periférico for ligado.
update public.locais set ativo = false, destino = true where id = 'a0000000-0000-4000-8000-000000000001';
