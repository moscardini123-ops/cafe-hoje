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
| `TELEGRAM_BOT_TOKEN` | Telegram → @BotFather → /newbot (só para o bot) |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys (só para o bot) |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret keys (`sb_secret_...`, só para o bot) |
| `TELEGRAM_WEBHOOK_SECRET` | opcional; se faltar, é derivado do token |
| `GROQ_API_KEY`, `OPENAI_API_KEY` ou `DEEPGRAM_API_KEY` | opcional, para o bot entender áudio (Groq e Deepgram têm plano grátis) |
| `CRON_SECRET` | opcional, qualquer senha longa; protege o cron diário de avisos (`vercel.json`) |

A chave publicável pode ficar no navegador; a segurança vem das políticas de RLS. A chave secreta só é lida no servidor, pela rota `/api/telegram`, e nunca chega ao navegador.

## Modelo de estoque: central na Casa

O saldo é controlado só na **Casa (depósito e produção)**. O que vai para as lojas é um **envio** (`enviar()`, motivo `envio`, destino em `movimentos.local_contraparte`): sai da Casa e já conta como consumo daquela loja; as lojas não têm estoque de cozinha. A exceção é o **Empório**, a lojinha de revenda dentro do Café Córrego, que mantém estoque próprio dos produtos de revenda no local "Café Córrego". O Café Cambuí fica `ativo = false` (sem estoque) mas `destino = true` (recebe envios e pedidos). A baixa automática por venda (GrandChef × ficha técnica) foi testada e deixada de lado por depender de fichas exatas e de estoque nas lojas; quando as lojas crescerem, o estoque periférico volta ligando a transferência (`transferir()` continua no banco).

## Bot do Telegram

Quem está na loja escreve do jeito dela ("Comprei 10 latas de Nescau 395 g, paguei 180", "Levei 2 kg de açúcar pro Córrego", "Joguei fora 1 litro de leite", "Contei aqui 6 latas de milho"). A rota `/api/telegram` recebe a mensagem, o Claude (`claude-opus-5-5`, saída estruturada) transforma em ações usando o catálogo de insumos e unidades, o bot devolve o que entendeu e, depois do "sim", chama `bot_aplicar` no banco em nome do perfil ligado àquele chat. Foto enviada ao bot é lida (itens, tamanhos, valores) e vira uma proposta de compra, além de ficar guardada na Caixa de notas. Áudio é transcrito (Groq/OpenAI Whisper) e segue o mesmo fluxo. Confirmação por botões. Funciona em grupo: cada registro entra em nome de quem escreveu (no @BotFather, `/setprivacy` → Disable). "Fiz 2 receitas de pão" baixa os insumos pela ficha técnica (`produzir`). Perguntas ("o que está acabando?", "o que vence?", "quanto gastei?") são respondidas com os dados do estoque. Uma rotina diária (`/api/telegram/cron`, 8h) manda resumo de vencidos/vencendo/abaixo do mínimo/notas pendentes para as pessoas e grupos marcados, e lembrete de contagem na segunda. Toda mensagem do bot abre com um título em caixa alta e uma linha separadora (`cabecalho()` em `src/lib/bot/telegram.ts`), para quem lê saber de cara do que se trata. Também: "desfaz" reverte o último lançamento (`bot_desfazer`); "o que comprar?" usa a sugestão de compra (consumo de 28 dias + mínimos) e "comprei tudo da lista" lança; pedidos das lojas (tabela `pedidos`, atendidos por envio); planejamento de produção ("amanhã vamos fazer 3 bolos") calcula insumos via `necessidade_producao` e monta a compra do que falta em duas confirmações; cadastro por mensagem (mínimo, marca, embalagem, preço, EAN, contagem semanal); resumo de domingo com a semana do estoque. A liberação de cada chat, os avisos e o registro do webhook ficam em **Configurações → Telegram** (`/configuracoes/telegram`), só para admin e gerente.
