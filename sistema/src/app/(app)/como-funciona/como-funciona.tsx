"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const PASSOS = [
  { nome: "Compra", titulo: "1. A compra chega", texto: "Você foi ao mercado ou o fornecedor entregou. Antes de guardar, pega a nota.", exemplo: "Ex.: 12 litros de leite por R$ 66,00", cena: "" },
  { nome: "Entrada", titulo: "2. Entrada no sistema", texto: "Bipa o código de barras ou escolhe o insumo, digita a quantidade, o preço e a validade. Pode tirar foto da nota. Isso vira um lote: uma caixinha com custo e data de vencimento.", exemplo: "Lote: 12 l · R$ 5,50 o litro · vence 15/12", cena: "entrando" },
  { nome: "Prateleira", titulo: "3. Na prateleira", texto: "O sistema enfileira os lotes pela validade. O que vence antes fica marcado como \"usar 1º\". Você não precisa decorar nada.", exemplo: "3 lotes de leite: 05/12, 09/12, 15/12", cena: "" },
  { nome: "Saída", titulo: "4. Saída com motivo", texto: "Usou na produção, jogou fora, a equipe tomou, deu de cortesia? Toca no motivo, escolhe o insumo e a quantidade. O sistema tira do lote mais velho.", exemplo: "Desperdício: 2 l de leite (venceu) · R$ 11,00", cena: "saindo" },
  { nome: "Contagem", titulo: "5. Contagem da semana", texto: "Uma vez por semana, você conta os itens caros na prateleira. O sistema compara com o que ele achava que tinha e mostra a diferença em reais. Qualquer diferença vira um ajuste registrado.", exemplo: "Sistema: 9 l · Contado: 8 l · Falta: 1 l (R$ 5,50)", cena: "contando" },
];

const ICONES = [
  <svg key="c" viewBox="0 0 24 24"><path d="M3 4h2l2.4 11h11.2L21 7H6" /><circle cx="9" cy="19" r="1.6" /><circle cx="17" cy="19" r="1.6" /></svg>,
  <svg key="e" viewBox="0 0 24 24"><path d="M12 3v12" /><path d="M8 11l4 4 4-4" /><path d="M4 17v3h16v-3" /></svg>,
  <svg key="p" viewBox="0 0 24 24"><path d="M3 9h18M3 15h18" /><path d="M5 9V5h4v4M10 15v-4h4v4M15 9V6h4v3" /></svg>,
  <svg key="s" viewBox="0 0 24 24"><path d="M12 21V9" /><path d="M8 13l4-4 4 4" /><path d="M4 4v3h16V4" /></svg>,
  <svg key="k" viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>,
];

export function ComoFunciona() {
  const [i, setI] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [reduzido, setReduzido] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const aplicar = () => setReduzido(mq.matches);
    const t = setTimeout(aplicar, 0);
    mq.addEventListener("change", aplicar);
    return () => { clearTimeout(t); mq.removeEventListener("change", aplicar); };
  }, []);

  useEffect(() => {
    if (pausado || reduzido) return;
    const t = setInterval(() => setI((x) => (x + 1) % PASSOS.length), 4200);
    return () => clearInterval(t);
  }, [pausado, reduzido, i]);

  const p = PASSOS[i];

  return (
    <div className="max-w-3xl text-[17px] leading-relaxed">
      <p className="text-xs font-bold uppercase tracking-wider text-primary">Café da Mantiqueira</p>
      <h1 className="text-3xl font-extrabold leading-tight">Como funciona o estoque</h1>
      <p className="mt-2 max-w-[40ch] text-muted">Cada coisa que a gente compra tem uma vida: chega, fica na prateleira, é usada e, de vez em quando, é conferida. O sistema só acompanha essa vida.</p>

      {/* ciclo animado */}
      <div className="mt-6 rounded-2xl border border-border bg-card p-4">
        <div className="relative grid grid-cols-5 gap-1">
          <div className="absolute left-[10%] right-[10%] top-[28px] h-1.5 rounded bg-border md:top-[36px]" />
          <div className="absolute left-[10%] top-[28px] h-1.5 rounded bg-primary transition-all duration-500 md:top-[36px]" style={{ width: `${(i / (PASSOS.length - 1)) * 80}%` }} />
          {PASSOS.map((x, k) => (
            <button key={x.nome} type="button" onClick={() => setI(k)} aria-current={k === i ? "step" : undefined} className="relative flex flex-col items-center gap-2 text-center">
              <span className={`grid h-14 w-14 place-items-center rounded-full border-4 border-card transition md:h-[76px] md:w-[76px] ${k === i ? "scale-110 bg-primary shadow-[0_0_0_3px_var(--primary)]" : k < i ? "bg-accent/40 shadow-[0_0_0_2px_var(--primary)]" : "bg-accent/30 shadow-[0_0_0_2px_var(--border)]"}`}>
                <span className={`[&>svg]:h-7 [&>svg]:w-7 md:[&>svg]:h-9 md:[&>svg]:w-9 [&>svg]:fill-none [&>svg]:stroke-[2.2] [&>svg]:[stroke-linecap:round] [&>svg]:[stroke-linejoin:round] ${k === i ? "[&>svg]:stroke-white" : "[&>svg]:stroke-primary"}`}>{ICONES[k]}</span>
              </span>
              <span className="text-xs font-bold leading-tight md:text-sm">{x.nome}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start">
          <div aria-live="polite" className="min-h-[140px]">
            <h2 className="text-xl font-extrabold">{p.titulo}</h2>
            <p className="mt-1">{p.texto}</p>
            <span className="mt-2 inline-block rounded-lg bg-accent/30 px-3 py-1 text-sm font-bold">{p.exemplo}</span>
          </div>
          <Cena estado={p.cena} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-auto text-muted">Passo {i + 1} de {PASSOS.length}</span>
          <button className="botao-secundario !rounded-full" onClick={() => setI((i - 1 + PASSOS.length) % PASSOS.length)}>Anterior</button>
          <button className="botao-primario !rounded-full" onClick={() => setI((i + 1) % PASSOS.length)}>Próximo</button>
          {!reduzido && <button className="botao-secundario !rounded-full" onClick={() => setPausado(!pausado)} aria-pressed={pausado}>{pausado ? "Continuar" : "Pausar"}</button>}
        </div>
      </div>

      <Secao titulo="As três regras da casa">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["1", "Nada entra sem custo", "Toda compra é lançada com quanto custou. É isso que diz, mais tarde, quanto custa um cappuccino e quanto o desperdício está comendo."],
            ["2", "Nada sai sem motivo", "Jogou fora, a equipe tomou, deu de cortesia: registra o motivo. Num café, é aí que o dinheiro some sem ninguém ver."],
            ["3", "O mais velho sai primeiro", "O sistema sempre desconta do lote que vence antes. Você não precisa escolher: é só dar a saída."],
          ].map(([n, t, d]) => (
            <div key={n} className="rounded-2xl border border-border bg-card p-4">
              <div className="text-4xl font-extrabold leading-none text-primary">{n}</div>
              <h3 className="mt-2 text-lg font-extrabold">{t}</h3>
              <p className="mt-1 text-sm text-muted">{d}</p>
            </div>
          ))}
        </div>
      </Secao>

      <Secao titulo="O bipe">
        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <p>Quase tudo que entra tem um <b>código de barras de fábrica</b>. Toque no botão da câmera na Entrada, na Saída, no Inventário ou na Contagem, aponte para o código e o item aparece sozinho. Na primeira vez que um código novo é lido, o sistema pergunta de qual insumo ele é e grava; da próxima, é só bipar.</p>
          <p className="mt-2 text-muted">Cada código guarda a marca e o tamanho do pacote. Por isso, ao bipar 1 kg de farinha na entrada, a quantidade já vem preenchida.</p>
        </div>
      </Secao>

      <Secao titulo="Sua rotina">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-4">
            <h3 className="text-lg font-extrabold">Todo dia</h3>
            <Rotina quando="Chegou compra" titulo="Entrada" texto="Um item por vez, com a nota na mão. Bipa, quantidade, preço e validade. Dá para tirar foto da nota. Uns dois minutos." />
            <Rotina quando="Fim do dia" titulo="Saída" texto="Tudo que foi jogado fora ou que a equipe consumiu. É o lançamento mais importante e o mais fácil de esquecer." />
          </div>
          <div className="rounded-2xl border border-border bg-accent/20 p-4">
            <h3 className="text-lg font-extrabold">Toda semana, no mesmo dia</h3>
            <Rotina quando="Contar" titulo="Contagem dos itens caros" texto="Café, queijo, presunto, leite. Você digita o que tem na prateleira e o sistema mostra a diferença em reais." />
            <Rotina quando="Olhar" titulo="Alertas e histórico" texto="O filtro “Alertas” vira a lista de compras. O histórico mostra quanto foi desperdício na semana." />
          </div>
        </div>
      </Secao>

      <Secao titulo="O que cada aviso quer dizer">
        <div className="grid gap-2">
          {[
            ["abaixo do mínimo", "danger", "Comprar.", "Está com menos do que o combinado como reserva."],
            ["vence em 3 dias", "accent", "Usar primeiro", "ou colocar em promoção antes que vire desperdício."],
            ["dura ~5 dias", "accent", "Comprar antes de faltar.", "No ritmo das últimas semanas, acaba nesse prazo."],
            ["saldo insuficiente", "danger", "Contar esse item.", "A prateleira e o sistema não estão batendo."],
            ["tudo em dia", "success", "Nada a fazer.", "Estoque acima do mínimo e sem vencimento próximo."],
          ].map(([chip, cor, b, t]) => (
            <div key={chip} className="grid grid-cols-[auto_1fr] items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-sm">
              <span className={`etiqueta whitespace-nowrap ${cor === "danger" ? "bg-danger/10 text-danger" : cor === "success" ? "bg-success/10 text-success" : "bg-accent/40"}`}>{chip}</span>
              <p><b>{b}</b> {t}</p>
            </div>
          ))}
        </div>
      </Secao>

      <p className="mt-8 text-center text-sm text-muted">
        Pronto para começar? <Link href="/estoque/inventario" className="font-bold text-primary underline">Faça o inventário inicial</Link> ou vá para o <Link href="/estoque" className="font-bold text-primary underline">Estoque</Link>.
      </p>
    </div>
  );
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-3 text-2xl font-extrabold">{titulo}</h2>
      {children}
    </section>
  );
}

function Rotina({ quando, titulo, texto }: { quando: string; titulo: string; texto: string }) {
  return (
    <div className="mt-3 grid grid-cols-[84px_1fr] gap-2">
      <span className="pt-1 text-xs font-extrabold uppercase tracking-wide text-primary">{quando}</span>
      <div>
        <strong className="block">{titulo}</strong>
        <span className="text-sm text-muted">{texto}</span>
      </div>
    </div>
  );
}

/** Prateleira com três caixas de leite. O estado muda o que acontece: entrando, saindo, contando. */
function Cena({ estado }: { estado: string }) {
  return (
    <div className="mx-auto w-[220px] max-w-full sm:mx-0" aria-hidden="true">
      <style>{`
        .cx{transition:transform .7s ease,opacity .7s ease}
        .saindo .cx.primeira{transform:translateY(-40px);opacity:0}
        .entrando .cx.nova{animation:chegar .7s ease both}
        @keyframes chegar{from{transform:translateY(-40px);opacity:0}to{transform:none;opacity:1}}
        .lupa{opacity:0;transition:opacity .4s}
        .contando .lupa{opacity:1;animation:lupa 1.6s ease-in-out infinite}
        @keyframes lupa{0%,100%{transform:translate(0,0)}50%{transform:translate(70px,0)}}
        @media (prefers-reduced-motion: reduce){.cx,.lupa{transition:none;animation:none}.entrando .cx.nova{animation:none}}
      `}</style>
      <svg viewBox="0 0 220 150" className={`block h-auto w-full ${estado}`}>
        <rect x="10" y="118" width="200" height="8" rx="3" fill="var(--border)" />
        <rect x="10" y="60" width="200" height="6" rx="3" fill="var(--border)" opacity=".5" />
        <g className="cx primeira">
          <rect x="22" y="70" width="48" height="48" rx="6" fill="var(--primary)" />
          <text x="46" y="90" textAnchor="middle" fontSize="11" fontWeight="900" fill="var(--primary-foreground)">usar 1º</text>
          <text x="46" y="140" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--danger)">vence 05/12</text>
        </g>
        <g className="cx">
          <rect x="86" y="70" width="48" height="48" rx="6" fill="var(--accent)" opacity=".5" stroke="var(--border)" />
          <text x="110" y="140" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--foreground)">vence 09/12</text>
        </g>
        <g className="cx nova">
          <rect x="150" y="70" width="48" height="48" rx="6" fill="var(--accent)" opacity=".5" stroke="var(--border)" />
          <text x="174" y="140" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--foreground)">vence 15/12</text>
        </g>
        <g className="lupa">
          <circle cx="60" cy="40" r="13" fill="none" stroke="var(--accent)" strokeWidth="3" />
          <path d="M70 50l10 10" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
        </g>
      </svg>
    </div>
  );
}
