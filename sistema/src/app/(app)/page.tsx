import Link from "next/link";

export const metadata = { title: "Início" };

const CARTOES = [
  { href: "/estoque", titulo: "Estoque", texto: "Entradas com custo e validade, saídas com motivo, alertas e contagem semanal.", icone: "📦", pronto: true },
  { href: "/compras", titulo: "Compras", texto: "Lista de compra guiada pelo mínimo e pelo consumo. Pedido ao fornecedor e recebimento.", icone: "🛒", pronto: false },
  { href: "/fichas", titulo: "Fichas técnicas", texto: "Receita de cada item do cardápio em insumos: custo e margem calculados sozinhos.", icone: "📐", pronto: false },
  { href: "/vendas", titulo: "Vendas", texto: "Importa as vendas do GrandChef e dá baixa automática nos insumos. Nasce o CMV.", icone: "🧾", pronto: false },
  { href: "/fechamento", titulo: "Fechamento semanal", texto: "Faturamento, CMV, desperdício e resíduo da contagem, toda sexta.", icone: "📈", pronto: false },
  { href: "/cardapio", titulo: "Cardápio", texto: "Produtos, preços, tamanhos e adicionais. Base das fichas técnicas.", icone: "📋", pronto: true },
];

export default function Inicio() {
  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-semibold">Bem-vindo</h1>
      <p className="text-muted">Gerencial do café, construído módulo por módulo. Regra da casa: todo movimento tem registro, o custo entra junto com o produto, e o que sai sem venda tem motivo. <Link href="/como-funciona" className="font-medium text-primary underline">Veja como funciona</Link>.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CARTOES.map((c) =>
          c.pronto ? (
            <Link key={c.href} href={c.href} className="rounded-2xl border border-border bg-card p-4 hover:border-primary transition">
              <div className="text-2xl">{c.icone}</div>
              <h2 className="mt-2 font-semibold">{c.titulo}</h2>
              <p className="text-sm text-muted">{c.texto}</p>
            </Link>
          ) : (
            <div key={c.href} className="rounded-2xl border border-dashed border-border p-4 opacity-70">
              <div className="text-2xl grayscale">{c.icone}</div>
              <h2 className="mt-2 font-semibold flex items-center gap-2">
                {c.titulo} <span className="etiqueta bg-border text-muted">em breve</span>
              </h2>
              <p className="text-sm text-muted">{c.texto}</p>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
