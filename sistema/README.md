# Gerencial do café (`sistema/`)

Sistema de gestão do Café da Mantiqueira, construído **módulo por módulo** no formato MVP: cada módulo entra inteiro, é testado no dia a dia e só então vem o próximo. O caixa e a comanda continuam no GrandChef; este sistema é o gerencial por trás.

- **Next.js 16** (App Router) + **Tailwind 4**
- **Supabase** (Postgres + Auth + Realtime + Storage): projeto `cafe-mantiqueira`. O dono não precisa operar o Supabase; ele é só o banco.
- Deploy na **Vercel** como projeto próprio, com *Root Directory* = `sistema`

## Regras de ouro (vêm do gerencial da Light Bike Shop)

1. Todo movimento tem registro: quem fez, quando e por quê.
2. O custo entra junto com o produto e acompanha até a venda.
3. Só conta venda com pagamento confirmado.
4. FIFO sempre: o que vence antes sai primeiro.
5. Saída sem venda tem motivo: desperdício, consumo da equipe, cortesia, degustação.
6. Contagem física toda semana dos itens caros.
7. O banco é a verdade: a conta do sistema tem que bater com o extrato.
8. Fechamento toda semana, no mesmo dia: lucro, balanço e resíduo.
9. Compra guiada por dado: curva ABC + estoque mínimo + dias de cobertura.
10. Simples para quem opera: poucos campos, botões claros, e o sistema avisa o que falta.

## Roteiro modular

| # | Módulo | Estado | Rota |
|---|---|---|---|
| 0 | Login e perfis (admin, gerente, garçom, cozinha, caixa) | pronto | `/login` |
| 1 | **Insumos e estoque**: entradas com custo e validade (lotes), saídas com motivo, FIFO, alertas de mínimo e vencimento, contagem com ajuste registrado, histórico e consumo, foto da nota | pronto (MVP) | `/estoque` |
| 2 | **Fichas técnicas**: receita de cada item em insumos e preparos da casa, custo por porção, custo cheio (com gás, energia, mão de obra), margem e CMV%. Carga inicial feita a partir da planilha de custos do café (`supabase/carga_planilha_fichas.py`) | pronto (MVP) | `/fichas` |
| 3 | Vendas: importação do GrandChef (o `coletor.mjs` já lê de lá) e baixa automática pela ficha técnica, CMV | a fazer | `/vendas` |
| 4 | Compras: lista de compra guiada, pedido ao fornecedor "a receber", recebimento vira entrada | a fazer | `/compras` |
| 5 | Fechamento semanal: faturamento, CMV, desperdício, resíduo | a fazer | `/fechamento` |
| — | Cardápio (produtos reais do café, preços, variações, preparos da casa) | pronto | `/cardapio` |

## Como o módulo de estoque funciona

- **Insumo**: o que se compra e se controla (café em grão, leite, copo). Tem unidade de controle, estoque mínimo, opção "contar semanal" para os itens caros e validade padrão (só sugere a data na entrada).
- **Entrada**: quantidade, custo (total da nota ou por unidade), validade, fornecedor, número e **foto da nota**. Cada entrada vira um **lote** com custo e validade.
- **Saída**: motivo obrigatório (produção, desperdício, consumo da equipe, cortesia, degustação, outro). O sistema consome os lotes em **FIFO por validade** e registra um movimento por lote, com o custo daquele lote. Se o saldo não bastar, registra a diferença como "saída sem lote" e avisa, para a contagem corrigir.
- **Contagem**: abre com os itens "contar semanal" (ou escolhidos), guarda o saldo do sistema, recebe o contado e, ao fechar, cada diferença vira um ajuste registrado (sobra ou falta) com valor a preço de custo.
- **Visão geral**: valor em estoque, itens abaixo do mínimo, vencendo em 7 dias, desperdício da semana em reais, dias de cobertura pelo consumo dos últimos 28 dias.
- **Histórico**: movimentos por período, totais por motivo e insumos mais consumidos, sempre a preço de custo.

## Rodar localmente

```bash
cd sistema
cp .env.example .env.local   # URL e chave publicável do Supabase
npm install
npm run dev
```

## Banco de dados

As migrações ficam em `supabase/migrations/` e já estão aplicadas no projeto `cafe-mantiqueira`. As de número par (`0002`, `0004`) são dados de exemplo e podem ser apagados pelo próprio sistema.

Acesso (RLS): todo usuário logado lê; movimentações passam pelas funções `registrar_entrada`, `registrar_saida`, `abrir_contagem` e `fechar_contagem`, que qualquer usuário ativo pode chamar e que gravam quem fez; alterar cadastros (insumos, fornecedores, cardápio) é só para admin e gerente. O primeiro usuário criado no Auth vira admin.

Criar usuários: o auto-cadastro está desligado. Novos acessos são criados no Supabase (Authentication → Users → Add user, com "Auto Confirm"), ou por convite por e-mail.

## Variáveis de ambiente

| Nome | Onde pegar |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → API Keys (`sb_publishable_...`) |

A chave publicável pode ficar no navegador; a segurança vem das políticas de RLS. Nunca use a chave `service_role` ou `sb_secret_...` neste app.
