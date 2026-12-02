# Gera o SQL da carga inicial de cardápio, insumos e fichas a partir da planilha do café.
import json

# insumo: nome -> (unidade de controle, categoria/prateleira, custo por unidade de controle, tipo)
INSUMOS = {
 "Café em grão": ("kg","Café",111.67,"producao"),
 "Leite integral": ("l","Geladeira",5.00,"producao"),
 "Leite sem lactose": ("l","Geladeira",6.00,"producao"),
 "Leite vegetal (aveia)": ("l","Despensa",18.00,"producao"),
 "Leite em pó": ("kg","Despensa",28.00,"producao"),
 "Leite condensado": ("kg","Despensa",18.00,"producao"),
 "Creme de leite": ("kg","Despensa",15.00,"producao"),
 "Iogurte natural": ("kg","Geladeira",20.00,"producao"),
 "Cream cheese": ("kg","Geladeira",46.67,"producao"),
 "Requeijão": ("kg","Geladeira",0,"producao"),
 "Queijo meia cura (Seu Noel)": ("kg","Geladeira",25.00,"producao"),
 "Queijo mussarela": ("kg","Geladeira",46.00,"producao"),
 "Queijo vegano": ("kg","Geladeira",136.00,"producao"),
 "Manteiga": ("kg","Geladeira",15.00,"producao"),
 "Ovos": ("un","Geladeira",0.63,"producao"),
 "Ovo caipira": ("un","Geladeira",1.00,"producao"),
 "Bacon": ("kg","Geladeira",32.86,"producao"),
 "Calabresa": ("kg","Geladeira",62.50,"producao"),
 "Presunto": ("kg","Geladeira",38.00,"producao"),
 "Farinha de trigo": ("kg","Despensa",5.00,"producao"),
 "Fubá": ("kg","Despensa",4.00,"producao"),
 "Amido de milho": ("kg","Despensa",16.00,"producao"),
 "Açúcar": ("kg","Despensa",5.00,"producao"),
 "Sal": ("kg","Despensa",2.00,"producao"),
 "Fermento em pó": ("kg","Despensa",50.00,"producao"),
 "Óleo de soja": ("l","Despensa",6.00,"producao"),
 "Azeite": ("l","Despensa",60.00,"producao"),
 "Chocolate em pó": ("kg","Despensa",55.00,"producao"),
 "Achocolatado": ("kg","Despensa",15.96,"producao"),
 "Cacau em pó": ("kg","Despensa",70.00,"producao"),
 "Nutella": ("kg","Despensa",66.67,"producao"),
 "Doce de leite": ("kg","Despensa",26.00,"producao"),
 "Ovomaltine": ("kg","Despensa",20.00,"producao"),
 "Canela em pó": ("kg","Despensa",12.00,"producao"),
 "Biscoito maisena": ("kg","Despensa",37.50,"producao"),
 "Coco ralado": ("kg","Despensa",20.00,"producao"),
 "Leite de coco": ("l","Despensa",8.00,"producao"),
 "Mel vegano": ("kg","Despensa",175.00,"producao"),
 "Grão-de-bico": ("kg","Despensa",16.00,"producao"),
 "Chá (sachê)": ("un","Despensa",0.80,"producao"),
 "Xarope Monin": ("l","Despensa",67.60,"producao"),
 "Massa folhada": ("un","Freezer",29.90,"producao"),
 "Pão de queijo congelado": ("kg","Freezer",33.00,"producao"),
 "Quiche (pronta)": ("un","Freezer",45.00,"producao"),
 "Croissant congelado (caixa)": ("un","Freezer",82.00,"producao"),
 "Tortinha (pronta)": ("un","Freezer",45.00,"producao"),
 "Sorvete de creme": ("kg","Freezer",9.00,"producao"),
 "Chantilly": ("kg","Geladeira",23.00,"producao"),
 "Polpa de fruta congelada": ("un","Freezer",3.00,"producao"),
 "Gelo (porção)": ("un","Freezer",1.00,"producao"),
 "Maçã vermelha": ("kg","Hortifruti",9.00,"producao"),
 "Banana": ("kg","Hortifruti",6.00,"producao"),
 "Laranja": ("un","Hortifruti",0.80,"producao"),
 "Limão": ("kg","Hortifruti",8.00,"producao"),
 "Morango": ("kg","Hortifruti",10.00,"producao"),
 "Amora": ("kg","Hortifruti",10.00,"producao"),
 "Framboesa": ("kg","Hortifruti",15.00,"producao"),
 "Cenoura": ("kg","Hortifruti",5.00,"producao"),
 "Tomate cereja": ("un","Hortifruti",0.17,"producao"),
 "Pimentão": ("kg","Hortifruti",22.00,"producao"),
 "Berinjela": ("kg","Hortifruti",6.00,"producao"),
 "Cebola": ("kg","Hortifruti",6.00,"producao"),
 "Alho": ("kg","Hortifruti",40.00,"producao"),
 "Manjericão (maço)": ("un","Hortifruti",6.19,"producao"),
 "Biscoitão": ("un","Padaria",2.00,"producao"),
 "Água filtrada": ("l","Café",0,"producao"),
 "Água mineral 500 ml": ("un","Bebidas",1.67,"revenda"),
 "Água com gás": ("un","Bebidas",1.83,"revenda"),
 "Água tônica (lata)": ("un","Bebidas",3.00,"revenda"),
 "Refrigerante lata": ("un","Bebidas",3.50,"revenda"),
 "Guaraná lata": ("un","Bebidas",2.90,"revenda"),
 "Isotônico": ("un","Bebidas",3.80,"revenda"),
 "Suco Kapo": ("un","Bebidas",2.50,"revenda"),
 "Embalagem para brownie": ("un","Embalagens",0.06,"embalagem"),
 "Papel manteiga (folha)": ("un","Embalagens",0.90,"embalagem"),
 "Papel alumínio (rolo)": ("un","Embalagens",0.37,"embalagem"),
 "Copo descartável 300 ml": ("un","Embalagens",0.22,"embalagem"),
 "Tampa para copo 300 ml": ("un","Embalagens",0.22,"embalagem"),
 "Guardanapo": ("pct","Embalagens",4.50,"embalagem"),
}

CATEGORIAS = ["Cafés", "Bebidas geladas", "Bebidas em garrafa e lata", "Pães e salgados", "Doces e bolos", "Preparos da casa"]

# receita: (nome, categoria, preco, rendimento, itens, extras)  itens: (insumo|@preparo, qtd, unidade)  extras = gás+luz+hora+rateio (R$ por receita)
R = []
def rec(nome, cat, preco, rend, itens, extras=0.0, destino="cozinha"):
    R.append(dict(nome=nome, cat=cat, preco=preco, rend=rend, itens=itens, extras=round(extras,2), destino=destino, preparo=(cat=="Preparos da casa")))

P = "Preparos da casa"
# --- preparos (sub-receitas) ---
rec("Geleia de morango", P, 0, 15, [("Açúcar",500,"g"),("Morango",2,"kg"),("Amora",2,"kg"),("Framboesa",2,"kg"),("Maçã vermelha",100,"g"),("Limão",100,"g")], 10+46.88)
rec("Pão da casa", P, 0, 15, [("Água filtrada",3300,"ml"),("Fermento em pó",200,"g"),("Óleo de soja",100,"ml"),("Açúcar",200,"g")], 10+37.5+58.2)
rec("Cobertura de chocolate", P, 0, 1, [("Achocolatado",500,"g"),("Manteiga",150,"g"),("Leite integral",100,"ml")], 2.5+9.38)
rec("Molho pesto", P, 0, 150, [("Manjericão (maço)",1,"un"),("Alho",70,"g"),("Água filtrada",10,"ml"),("Azeite",50,"ml")], 0.5)
rec("Bacon frito", P, 0, 5000, [("Bacon",7,"kg")], 4.5+16.88)
rec("Caponata", P, 0, 500, [("Pimentão",100,"g"),("Alho",100,"g"),("Berinjela",400,"g"),("Cebola",100,"g"),("Azeite",100,"ml")], 0.2)
rec("Humus", P, 0, 400, [("Grão-de-bico",500,"g"),("Azeite",80,"ml"),("Limão",100,"g"),("Sal",1,"g")], 5+1)
rec("Massa de Flankurein", P, 0, 8, [("Água filtrada",3300,"ml"),("Fermento em pó",200,"g"),("Óleo de soja",100,"ml"),("Açúcar",200,"g")], 0)
rec("Calabresa ralada", P, 0, 400, [("Calabresa",400,"g")], 2)
rec("Bolo (massa base)", P, 0, 20, [("Ovo caipira",8,"un"),("Açúcar",600,"g"),("Farinha de trigo",800,"g"),("Leite integral",200,"ml"),("Fermento em pó",20,"g"),("Manteiga",600,"g")], 5)
rec("Expresso simples", "Cafés", 7.50, 1, [("Água filtrada",50,"ml"),("Café em grão",12,"g")], 0.19+3.88, "balcao")

D = "Doces e bolos"
rec("Torta da Mantiqueira", D, 16, 10, [("Leite condensado",1185,"g"),("Creme de leite",600,"g"),("Iogurte natural",510,"g"),("@Geleia de morango",1,"un")], 5+28.13+38.8)
rec("Brownie recheado com Nutella", D, 12, 24, [("Farinha de trigo",800,"g"),("Chocolate em pó",700,"g"),("Açúcar",500,"g"),("Ovos",5,"un"),("Manteiga",300,"g"),("Nutella",350,"g"),("Embalagem para brownie",24,"un")], 5+28.13+93.12)
rec("Strudel de maçã", D, 20, 10, [("Farinha de trigo",200,"g"),("Ovos",1,"un"),("Óleo de soja",125,"ml"),("Água filtrada",125,"ml"),("Canela em pó",30,"g"),("Limão",100,"g"),("Maçã vermelha",2,"kg"),("Açúcar",200,"g"),("Papel manteiga (folha)",1,"un")], 5+18.75+38.8)
rec("Strudel de massa folhada", D, 20, 10, [("Massa folhada",1,"un"),("Maçã vermelha",400,"g"),("Canela em pó",30,"g"),("Açúcar",200,"g"),("Limão",100,"g"),("Papel manteiga (folha)",1,"un"),("Ovos",1,"un")], 5+18.75+38.8)
rec("Cheesecake", D, 16, 10, [("Cream cheese",600,"g"),("Ovos",3,"un"),("Açúcar",400,"g"),("Creme de leite",300,"g"),("Biscoito maisena",100,"g"),("Manteiga",100,"g"),("@Geleia de morango",1,"un")], 5+28.13+38.8)
rec("Torta de limão", D, 16, 10, [("Leite condensado",700,"g"),("Creme de leite",400,"g"),("Limão",800,"g"),("Biscoito maisena",200,"g"),("Manteiga",200,"g")], 5+9.38+38.8)
rec("Bolo de cenoura", D, 9, 10, [("Ovos",3,"un"),("Açúcar",350,"g"),("Óleo de soja",200,"ml"),("Farinha de trigo",600,"g"),("Água filtrada",200,"ml"),("Cenoura",200,"g"),("@Cobertura de chocolate",0.5,"un"),("Fermento em pó",10,"g")], 2.5+18.75+38.8)
rec("Bolo de banana", D, 9, 10, [("Ovos",3,"un"),("Açúcar",350,"g"),("Óleo de soja",200,"ml"),("Farinha de trigo",600,"g"),("Água filtrada",200,"ml"),("Banana",200,"g"),("Canela em pó",5,"g"),("Fermento em pó",10,"g")], 2.5+18.75+38.8)
rec("Bolo de chocolate", D, 9, 10, [("Ovos",3,"un"),("Açúcar",350,"g"),("Óleo de soja",200,"ml"),("Farinha de trigo",600,"g"),("Água filtrada",200,"ml"),("Achocolatado",200,"g"),("@Cobertura de chocolate",0.5,"un"),("Fermento em pó",10,"g")], 2.5+18.75+38.8)
rec("Bolo de fubá", D, 10, 10, [("Ovos",4,"un"),("Manteiga",300,"g"),("Farinha de trigo",300,"g"),("Fubá",200,"g"),("Queijo meia cura (Seu Noel)",200,"g"),("Açúcar",400,"g"),("Leite integral",100,"ml"),("Fermento em pó",10,"g")], 5+18.75+38.8)
rec("Bolo gelado", D, 14, 20, [("@Bolo (massa base)",20,"un"),("Leite integral",100,"ml"),("Açúcar",400,"g"),("Coco ralado",200,"g"),("Leite de coco",200,"ml"),("Papel alumínio (rolo)",0.3,"un")], 0)
rec("Tortinha", D, 12, 10, [("Tortinha (pronta)",1,"un")], 5+18.75+38.8)

S = "Pães e salgados"
rec("Pão de queijo", S, 9, 18, [("Pão de queijo congelado",1,"kg")], 5+18.75+69.84)
rec("Quiche", S, 12, 10, [("Quiche (pronta)",1,"un")], 5+18.75+38.8)
rec("Croissant", S, 12, 20, [("Croissant congelado (caixa)",1,"un")], 5+18.75+77.6)
rec("Biscoitão na chapa", S, 12, 1, [("Queijo meia cura (Seu Noel)",50,"g"),("Biscoitão",1,"un")], 0.5+3.88)
rec("Pão de queijo na chapa", S, 12, 1, [("@Pão de queijo",1,"un"),("Queijo meia cura (Seu Noel)",20,"g")], 0.8)
rec("Pão caipira com queijo", S, 14, 1, [("@Pão da casa",1,"un"),("Ovo caipira",1,"un"),("Manteiga",20,"g"),("Creme de leite",60,"g"),("Queijo meia cura (Seu Noel)",30,"g"),("Tomate cereja",1,"un")], 0.05+3.88)
rec("Pão caipira com bacon", S, 18, 1, [("@Pão da casa",1,"un"),("Ovo caipira",1,"un"),("Manteiga",20,"g"),("Creme de leite",60,"g"),("@Bacon frito",50,"un")], 0.05+3.88)
rec("Pão caipira com queijo e bacon", S, 18, 1, [("@Pão da casa",1,"un"),("Ovo caipira",1,"un"),("Manteiga",20,"g"),("Creme de leite",60,"g"),("Queijo meia cura (Seu Noel)",30,"g"),("@Bacon frito",50,"un")], 0.05+3.88)
rec("Pão caprese", S, 14, 1, [("@Pão da casa",1,"un"),("Queijo meia cura (Seu Noel)",50,"g"),("@Molho pesto",5,"un"),("Tomate cereja",1,"un")], 0.25+3.88)
rec("Pão com queijo meia cura", S, 12, 1, [("@Pão da casa",1,"un"),("Queijo meia cura (Seu Noel)",50,"g")], 0.25+3.88)
rec("Pão com manteiga", S, 8, 1, [("@Pão da casa",1,"un"),("Manteiga",20,"g")], 0.1+3.88)
rec("Pão com geleia", S, 11, 1, [("@Pão da casa",1,"un"),("@Geleia de morango",0.05,"un")], 3.88)
rec("Pão com requeijão", S, 10, 1, [("@Pão da casa",1,"un"),("Requeijão",30,"g")], 3.88)
rec("Pão com caponata", S, 18, 1, [("@Pão da casa",1,"un"),("@Caponata",100,"un")], 1+3.88)
rec("Pão com queijo e mel vegano", S, 19, 1, [("@Pão da casa",1,"un"),("Queijo vegano",50,"g"),("Mel vegano",20,"g")], 0.5+3.88)
rec("Pão do Corujinha", S, 26, 1, [("@Pão caprese",1,"un"),("Bacon",20,"g"),("Ovo caipira",2,"un")], 0.5)
rec("Flankurein calabresa com queijo meia cura", S, 22, 1, [("@Massa de Flankurein",1,"un"),("@Calabresa ralada",60,"un"),("Queijo meia cura (Seu Noel)",50,"g"),("Azeite",2,"ml"),("Tomate cereja",1,"un")], 0.5+3.88)
rec("Flankurein banana caramelada com canela", S, 24, 1, [("@Massa de Flankurein",1,"un"),("Banana",100,"g"),("Açúcar",30,"g"),("Canela em pó",1,"g")], 0.5+3.88)
rec("Ovos mexidos", S, 15, 1, [("Ovo caipira",2,"un"),("Queijo meia cura (Seu Noel)",50,"g"),("Sal",1,"g"),("Manteiga",10,"g")], 0.5+3.88)
rec("Humus vegano", S, 0, 1, [("@Humus",80,"un"),("@Pão da casa",1,"un"),("Azeite",10,"ml"),("Tomate cereja",1,"un")], 3.88)

C = "Cafés"
rec("Café coado especial", C, 7.50, 1, [("Café em grão",12,"g"),("Água filtrada",100,"ml")], 3.88, "balcao")
rec("Café da casa", C, 7.50, 1, [("Água filtrada",100,"ml"),("Café em grão",12,"g")], 0.19+3.88+1, "balcao")
rec("Café com leite", C, 12, 1, [("Água filtrada",100,"ml"),("Café em grão",12,"g"),("Leite integral",100,"ml")], 3.88+1, "balcao")
rec("Café com leite sem lactose", C, 14, 1, [("Água filtrada",100,"ml"),("Café em grão",12,"g"),("Leite sem lactose",100,"ml")], 1+3.88, "balcao")
rec("Café da roça tropeiro", C, 15, 1, [("Água filtrada",100,"ml"),("Café em grão",12,"g")], 0.05+3.88, "balcao")
rec("Cappuccino italiano", C, 0, 1, [("Café em grão",12,"g"),("Água filtrada",100,"ml"),("Leite integral",100,"ml"),("Canela em pó",5,"g")], 3.88, "balcao")
rec("Macchiato", C, 12, 1, [("Café em grão",12,"g"),("Água filtrada",100,"ml"),("Leite integral",60,"ml")], 3.88, "balcao")
rec("Cappuccino italiano sem lactose", C, 14, 1, [("Café em grão",12,"g"),("Água filtrada",100,"ml"),("Leite sem lactose",100,"ml"),("Canela em pó",5,"g")], 3.88, "balcao")
rec("Café da montanha", C, 20, 1, [("Leite integral",100,"ml"),("Café em grão",12,"g"),("Água filtrada",100,"ml"),("Doce de leite",100,"g")], 1+3.88, "balcao")
rec("Café Nutella", C, 20, 1, [("Leite integral",100,"ml"),("Café em grão",12,"g"),("Água filtrada",100,"ml"),("Nutella",100,"g")], 1+3.88, "balcao")
rec("Café bom bom", C, 20, 1, [("@Cobertura de chocolate",0.03,"un"),("Café em grão",12,"g"),("Leite integral",200,"ml"),("Ovomaltine",5,"g")], 3.88+1, "balcao")
rec("Chá variado", C, 5, 1, [("Água filtrada",100,"ml"),("Chá (sachê)",1,"un")], 1+3.88, "balcao")
rec("Affogato", C, 22, 1, [("Sorvete de creme",200,"g"),("@Expresso simples",1,"un"),("Chantilly",20,"g")], 3.88+1, "balcao")
rec("Frappé", C, 20, 1, [("Sorvete de creme",200,"g"),("@Expresso simples",1,"un"),("Chantilly",20,"g")], 3.88+1, "balcao")
rec("Expresso tônica", C, 17, 1, [("@Expresso simples",1,"un"),("Água tônica (lata)",1,"un")], 3.88, "balcao")
rec("Chocolate quente", C, 17, 25, [("Leite em pó",400,"g"),("Chocolate em pó",1,"kg"),("Amido de milho",300,"g"),("Achocolatado",1,"kg")], 97, "balcao")
rec("Espresso tônica limão", C, 20, 1, [("@Expresso simples",1,"un"),("Água tônica (lata)",1,"un"),("Xarope Monin",50,"ml")], 3.88, "balcao")
rec("Espresso tônica frutas vermelhas", C, 20, 1, [("@Expresso simples",1,"un"),("Água tônica (lata)",1,"un"),("Xarope Monin",50,"ml")], 3.88, "balcao")
rec("Orange coffee", C, 20, 1, [("Laranja",4,"un"),("@Expresso simples",1,"un"),("Gelo (porção)",1,"un")], 3.88, "balcao")
rec("Pico da Raposa", C, 20, 1, [("Sorvete de creme",240,"g"),("Laranja",4,"un"),("@Expresso simples",1,"un"),("Chantilly",50,"g")], 3.88, "balcao")
rec("Chocolate gelado", C, 20, 25, [("Leite em pó",400,"g"),("Chocolate em pó",1,"kg"),("Achocolatado",1,"kg")], 97, "balcao")
rec("Café com leite vegano", C, 20, 1, [("Leite vegetal (aveia)",150,"ml"),("@Expresso simples",1,"un")], 3.88, "balcao")
rec("Chocolate quente vegano", C, 20, 1, [("Leite vegetal (aveia)",200,"ml"),("Cacau em pó",30,"g")], 3.88, "balcao")

B = "Bebidas geladas"
rec("Suco natural de laranja", B, 12, 1, [("Laranja",4,"un"),("Gelo (porção)",1,"un")], 3.88, "bar")
rec("Suco de frutas congeladas", B, 12, 1, [("Polpa de fruta congelada",1,"un"),("Água filtrada",200,"ml")], 1+3.88, "bar")

G = "Bebidas em garrafa e lata"
rec("Água mineral", G, 0, 1, [("Água mineral 500 ml",1,"un")], 3.88, "nenhum")
rec("Água com gás", G, 0, 1, [("Água com gás",1,"un")], 3.88, "nenhum")
rec("Refrigerante lata", G, 0, 1, [("Refrigerante lata",1,"un")], 3.88, "nenhum")
rec("Guaraná", G, 0, 1, [("Guaraná lata",1,"un")], 3.88, "nenhum")
rec("Água tônica lata", G, 0, 1, [("Água tônica (lata)",1,"un")], 3.88, "nenhum")
rec("Isotônico", G, 0, 1, [("Isotônico",1,"un")], 3.88, "nenhum")
rec("Suco Kapo", G, 0, 1, [("Suco Kapo",1,"un")], 3.88, "nenhum")

# ---- validação
nomes_rec = {r["nome"] for r in R}
for r in R:
    for (n,q,u) in r["itens"]:
        if n.startswith("@"):
            assert n[1:] in nomes_rec, f"preparo desconhecido {n} em {r['nome']}"
        else:
            assert n in INSUMOS, f"insumo desconhecido {n} em {r['nome']}"
            cu = INSUMOS[n][0]
            ok = (u==cu) or (cu=="kg" and u=="g") or (cu=="l" and u=="ml")
            assert ok, f"unidade {u} incompatível com {n} ({cu}) em {r['nome']}"

def q(s): return "'" + s.replace("'", "''") + "'"
sql = []
sql.append("begin;")
sql.append("create unique index if not exists insumos_nome_unico on insumos (lower(nome));")
# limpa cardápio de exemplo (não há fichas nem vendas ainda)
sql.append("delete from ficha_itens; delete from fichas; delete from opcoes; delete from grupos_opcoes; delete from produtos; delete from categorias;")
# insumos de exemplo que a planilha não usa: desativa (não apaga, caso alguém já tenha olhado)
sql.append("update insumos set ativo = false where nome in ('Pão de forma');")
# categorias
for i,c in enumerate(CATEGORIAS, start=1):
    sql.append(f"insert into categorias (nome, ordem, ativo) values ({q(c)}, {i}, {'false' if c=='Preparos da casa' else 'true'});")
# insumos: cria os que faltam, atualiza unidade/custo de referência dos que existem sem lote
for nome,(un,cat,custo,tipo) in INSUMOS.items():
    sql.append(f"""insert into insumos (nome, unidade, categoria, tipo, ultimo_custo, estoque_minimo, contar_semanal, localizacao)
select {q(nome)}, {q(un)}, {q(cat)}, {q(tipo)}, {custo if custo>0 else 'null'}, 0, false, 'Café'
where not exists (select 1 from insumos where lower(nome) = lower({q(nome)}));""")
    sql.append(f"""update insumos set unidade = {q(un)}, categoria = {q(cat)}, tipo = {q(tipo)}, ultimo_custo = coalesce(ultimo_custo, {custo if custo>0 else 'null'}) where nome = {q(nome)};""")
# produtos + fichas
for r in R:
    sql.append(f"""insert into produtos (categoria_id, nome, preco, destino, ativo, preparo, ordem)
values ((select id from categorias where nome = {q(r['cat'])}), {q(r['nome'])}, {r['preco']}, {q(r['destino'])}, true, {'true' if r['preparo'] else 'false'}, 0);""")
    sql.append(f"""insert into fichas (produto_id, rendimento, custo_extra) values ((select id from produtos where nome = {q(r['nome'])}), {r['rend']}, {r['extras']});""")
for r in R:
    for k,(n,qt,u) in enumerate(r["itens"], start=1):
        if n.startswith("@"):
            sql.append(f"""insert into ficha_itens (produto_id, sub_produto_id, quantidade, unidade, quantidade_base, ordem)
values ((select id from produtos where nome = {q(r['nome'])}), (select id from produtos where nome = {q(n[1:])}), {qt}, 'un', {qt}, {k});""")
        else:
            sql.append(f"""insert into ficha_itens (produto_id, insumo_id, quantidade, unidade, quantidade_base, ordem)
values ((select id from produtos where nome = {q(r['nome'])}), (select id from insumos where nome = {q(n)}), {qt}, {q(u)}, 0, {k});""")
sql.append("commit;")
open("carga.sql","w",encoding="utf-8").write("\n".join(sql))
print("receitas:", len(R), "insumos:", len(INSUMOS), "linhas de ficha:", sum(len(r["itens"]) for r in R))
json.dump({"query": "\n".join(sql)}, open("q.json","w",encoding="utf-8"))
