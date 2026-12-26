import { IFOOD } from "./tabelas";
import type { Resultado } from "./tipos";
import { brl, pct, r2 } from "./util";

export type PlanoIfood = keyof typeof IFOOD.planos;

export type EntradaIfood = {
  plano: PlanoIfood;
  /** Comissão própria negociada (%). Vazio usa a do plano. */
  comissao?: number;
  taxaPagamentoOnline: number;
  /** Parte dos pedidos paga pelo app (%). */
  pedidosOnline: number;
  /** Mensalidade própria. Vazio usa a do plano. */
  mensalidade?: number;
  custoProduto: number;
  embalagem: number;
  /** Custo do motoboy próprio por pedido (só no Básico). */
  entregaPropria?: number;
  /** Desconto ou cupom bancado pela loja (%). */
  desconto: number;
  impostos: number;
  pedidosMes: number;
  custosFixosMes: number;
  margem: number;
  precoAtual?: number;
};

type Composicao = {
  plano: PlanoIfood;
  comissao: number;
  mensalidade: number;
  entrega: number;
};

type Pedido = {
  preco: number;
  comissao: number;
  taxaOnline: number;
  desconto: number;
  impostos: number;
  custoProduto: number;
  embalagem: number;
  entrega: number;
  mensalidade: number;
  fixos: number;
  lucro: number;
  margem: number;
  /** Mensalidade cobrada no mês com esse preço. */
  cobraMensalidade: boolean;
};

function composicao(e: EntradaIfood, plano: PlanoIfood): Composicao {
  const ref = IFOOD.planos[plano];
  const escolhido = plano === e.plano;
  return {
    plano,
    comissao: escolhido && e.comissao !== undefined ? e.comissao : ref.comissao,
    mensalidade: escolhido && e.mensalidade !== undefined ? e.mensalidade : ref.mensalidade,
    entrega: plano === "basico" ? (e.entregaPropria ?? 0) : 0,
  };
}

/** Soma dos percentuais que incidem sobre o preço, sem a margem. */
function percentuais(e: EntradaIfood, c: Composicao): number {
  return (c.comissao + (e.taxaPagamentoOnline * e.pedidosOnline) / 100 + e.desconto + e.impostos) / 100;
}

function cobraMensalidade(preco: number, e: EntradaIfood): boolean {
  return preco * e.pedidosMes > IFOOD.isencaoMensalidadeAte;
}

/** Decompõe um pedido vendido por `preco`. */
function pedido(preco: number, e: EntradaIfood, c: Composicao): Pedido {
  const cobra = cobraMensalidade(preco, e);
  const comissao = r2(preco * (c.comissao / 100));
  const taxaOnline = r2(preco * ((e.taxaPagamentoOnline / 100) * (e.pedidosOnline / 100)));
  const desconto = r2(preco * (e.desconto / 100));
  const impostos = r2(preco * (e.impostos / 100));
  const mensalidade = cobra ? r2(c.mensalidade / e.pedidosMes) : 0;
  const fixos = r2(e.custosFixosMes / e.pedidosMes);
  const lucro = r2(
    preco - comissao - taxaOnline - desconto - impostos - e.custoProduto - e.embalagem - c.entrega - mensalidade - fixos,
  );
  return {
    preco,
    comissao,
    taxaOnline,
    desconto,
    impostos,
    custoProduto: e.custoProduto,
    embalagem: e.embalagem,
    entrega: c.entrega,
    mensalidade,
    fixos,
    lucro,
    margem: preco > 0 ? (lucro / preco) * 100 : 0,
    cobraMensalidade: cobra,
  };
}

/** Preço que entrega a margem pedida (margem 0 = ponto de equilíbrio). Arredonda para cima ao centavo. */
function precoPara(margem: number, e: EntradaIfood, c: Composicao): number {
  const divisor = 1 - percentuais(e, c) - margem / 100;
  if (divisor <= 0) return Number.NaN;
  const variaveis = e.custoProduto + e.embalagem + c.entrega + e.custosFixosMes / e.pedidosMes;
  const comMensalidade = (variaveis + c.mensalidade / e.pedidosMes) / divisor;
  const semMensalidade = variaveis / divisor;
  // Sem a mensalidade o preço cai; só vale se o faturamento continuar dentro da isenção.
  const preco = cobraMensalidade(semMensalidade, e) ? comMensalidade : semMensalidade;
  return Math.ceil(preco * 100 - 1e-6) / 100;
}

const linhasPedido = (p: Pedido, c: Composicao, e: EntradaIfood): string[][] => {
  const linhas: [string, number][] = [
    [`Comissão iFood (${pct(c.comissao)})`, p.comissao],
    [`Taxa de pagamento online (${pct(e.taxaPagamentoOnline)} em ${pct(e.pedidosOnline)} dos pedidos)`, p.taxaOnline],
    [`Desconto bancado pela loja (${pct(e.desconto)})`, p.desconto],
    [`Impostos (${pct(e.impostos)})`, p.impostos],
    ["Custo do produto (CMV)", p.custoProduto],
    ["Embalagem", p.embalagem],
    ["Entrega própria", p.entrega],
    ["Mensalidade iFood rateada", p.mensalidade],
    ["Custos fixos rateados", p.fixos],
  ];
  return [
    ["Preço de venda no app", brl(p.preco), "100,00%"],
    ...linhas
      .filter(([, v]) => v > 0)
      .map(([rotulo, v]) => [rotulo, `− ${brl(v)}`, pct((v / p.preco) * 100)]),
  ];
};

export function precificarIfood(e: EntradaIfood): Resultado {
  if (e.pedidosMes <= 0) throw new Error("Informe quantos pedidos a loja faz por mês no iFood.");
  if (e.pedidosOnline < 0 || e.pedidosOnline > 100) throw new Error("A parte dos pedidos pagos pelo app vai de 0% a 100%.");

  const atual = composicao(e, e.plano);
  const outro = composicao(e, e.plano === "basico" ? "entrega" : "basico");
  const soma = percentuais(e, atual);
  if (soma + e.margem / 100 >= 1)
    throw new Error(
      `Comissão, taxas, desconto, impostos e margem somam ${pct((soma * 100) + e.margem)} do preço: precisam ficar abaixo de 100%.`,
    );

  const sugerido = precoPara(e.margem, e, atual);
  const equilibrio = precoPara(0, e, atual);
  const pSug = pedido(sugerido, e, atual);
  const recebido = r2(sugerido - pSug.comissao - pSug.taxaOnline - pSug.desconto);

  // Preço de balcão com a mesma margem: sem comissão, taxa online, cupom, mensalidade nem entrega pelo app.
  const divBalcao = 1 - (e.impostos + e.margem) / 100;
  const balcao = r2((e.custoProduto + e.embalagem + e.custosFixosMes / e.pedidosMes) / divBalcao);

  const destaques: Resultado["destaques"] = [
    { rotulo: "Preço sugerido no iFood", valor: sugerido, formato: "moeda", principal: true },
    { rotulo: "Preço mínimo (lucro zero)", valor: equilibrio, formato: "moeda", tom: "negativo" },
    { rotulo: "Lucro por pedido", valor: pSug.lucro, formato: "moeda", tom: "positivo" },
    { rotulo: "Lucro no mês", valor: r2(pSug.lucro * e.pedidosMes), formato: "moeda", tom: "positivo" },
  ];

  const tabelas: Resultado["tabelas"] = [
    {
      titulo: `Para onde vai cada pedido de ${brl(sugerido)}`,
      colunas: ["Item", "Valor", "% do preço"],
      linhas: linhasPedido(pSug, atual, e),
      total: ["Lucro da loja", brl(pSug.lucro), pct(pSug.margem)],
    },
  ];

  const alertas: string[] = [];
  const memoria: string[] = [
    `Percentuais sobre o preço: comissão ${pct(atual.comissao)} + pagamento online ${pct((e.taxaPagamentoOnline * e.pedidosOnline) / 100)} + desconto ${pct(e.desconto)} + impostos ${pct(e.impostos)} + margem ${pct(e.margem)} = ${pct(soma * 100 + e.margem)}.`,
    `Custos por pedido: produto ${brl(e.custoProduto)} + embalagem ${brl(e.embalagem)}${atual.entrega ? ` + entrega ${brl(atual.entrega)}` : ""} + fixos ${brl(e.custosFixosMes)} ÷ ${e.pedidosMes} pedidos${pSug.cobraMensalidade ? ` + mensalidade ${brl(atual.mensalidade)} ÷ ${e.pedidosMes}` : ""}.`,
    `Preço = custos por pedido ÷ (1 − ${pct(soma * 100 + e.margem)}) = ${brl(sugerido)}.`,
    `O iFood repassa cerca de ${brl(recebido)} por pedido (antes dos impostos e custos), ou ${pct((recebido / sugerido) * 100)} do preço.`,
    `Markup sobre o custo do produto: ${e.custoProduto > 0 ? `${(sugerido / e.custoProduto).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}×` : "—"}.`,
  ];

  if (!pSug.cobraMensalidade)
    memoria.push(
      `Faturamento no app de ${brl(sugerido * e.pedidosMes)} no mês fica até ${brl(IFOOD.isencaoMensalidadeAte)}: sem mensalidade.`,
    );

  if (e.precoAtual !== undefined && e.precoAtual > 0) {
    const pAtual = pedido(e.precoAtual, e, atual);
    destaques.push({
      rotulo: "Lucro por pedido no preço atual",
      valor: pAtual.lucro,
      formato: "moeda",
      tom: pAtual.lucro >= 0 ? "positivo" : "negativo",
    });
    tabelas.push({
      titulo: `Pedido no preço atual de ${brl(e.precoAtual)}`,
      colunas: ["Item", "Valor", "% do preço"],
      linhas: linhasPedido(pAtual, atual, e),
      total: [pAtual.lucro >= 0 ? "Lucro da loja" : "Prejuízo da loja", brl(pAtual.lucro), pct(pAtual.margem)],
    });
    if (pAtual.lucro < 0)
      alertas.push(
        `No preço atual de ${brl(e.precoAtual)} a loja perde ${brl(-pAtual.lucro)} por pedido (${brl(-pAtual.lucro * e.pedidosMes)} no mês). O mínimo para não ter prejuízo é ${brl(equilibrio)}.`,
      );
    else if (e.precoAtual < sugerido)
      alertas.push(
        `O preço atual dá margem de ${pct(pAtual.margem)}, abaixo dos ${pct(e.margem)} desejados. Faltam ${brl(sugerido - e.precoAtual)} por pedido.`,
      );
  }

  // Comparativo entre os dois planos.
  const linhaPlano = (c: Composicao) => {
    const preco = precoPara(e.margem, e, c);
    if (!Number.isFinite(preco)) return [IFOOD.planos[c.plano].nome, pct(c.comissao), "—", "—", "—"];
    const p = pedido(preco, e, c);
    return [
      IFOOD.planos[c.plano].nome,
      pct(c.comissao),
      c.plano === "basico" ? `Própria (${brl(c.entrega)})` : "iFood",
      brl(preco),
      brl(p.lucro),
    ];
  };
  tabelas.push({
    titulo: `Comparativo de planos com margem de ${pct(e.margem)}`,
    colunas: ["Plano", "Comissão", "Entrega", "Preço sugerido", "Lucro por pedido"],
    linhas: (e.plano === "basico" ? [atual, outro] : [outro, atual]).map(linhaPlano),
  });
  tabelas.push({
    titulo: "iFood x venda direta (balcão, WhatsApp, site)",
    colunas: ["Canal", "Preço com a mesma margem"],
    linhas: [
      ["iFood", brl(sugerido)],
      ["Venda direta", brl(balcao)],
    ],
    total: ["Diferença", `${brl(sugerido - balcao)} (${pct(((sugerido - balcao) / balcao) * 100)})`],
  });

  if (!e.entregaPropria)
    alertas.push(
      e.plano === "basico"
        ? "No plano Básico a entrega é da loja: informe o custo do motoboy por pedido para não subestimar o preço."
        : "O comparativo calcula o plano Básico sem custo de entrega. Informe o custo do motoboy próprio para comparar os planos de forma justa.",
    );
  if (e.desconto > 0)
    alertas.push("Cupons bancados pela loja reduzem a receita, mas a comissão continua sobre o valor cheio do pedido.");
  alertas.push(
    "Comissões, taxa online e mensalidade são as condições de referência de 2026 e mudam por região, campanha e negociação. Confira o contrato no Portal do Parceiro e ajuste os campos.",
    "A comissão do iFood é despesa da loja: não reduz a receita bruta tributada no Simples Nacional.",
  );

  return {
    destaques,
    tabelas,
    memoria,
    alertas,
    baseLegal: [
      { norma: "LC 123/2006, art. 3º, § 1º", descricao: "Receita bruta do Simples é o produto da venda: comissões pagas a plataformas não são deduzidas." },
      { norma: "CDC (Lei 8.078/1990), art. 30 e art. 6º, III", descricao: "Preço anunciado no app vincula a loja e deve ser informado de forma clara." },
      { norma: "Termos e condições do iFood para parceiros", descricao: "Comissão, taxa de pagamento online, mensalidade e repasse seguem o contrato do plano escolhido." },
    ],
  };
}
