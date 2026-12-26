import { describe, expect, it } from "vitest";
import { precificarIfood, type EntradaIfood } from "@/lib/calc/delivery";

const base: EntradaIfood = {
  plano: "entrega",
  taxaPagamentoOnline: 3.2,
  pedidosOnline: 100,
  custoProduto: 15,
  embalagem: 2,
  desconto: 0,
  impostos: 6,
  pedidosMes: 300,
  custosFixosMes: 1500,
  margem: 15,
};

const destaque = (r: ReturnType<typeof precificarIfood>, rotulo: string) =>
  r.destaques.find((d) => d.rotulo === rotulo)?.valor;

describe("Precificação iFood", () => {
  it("calcula preço sugerido, mínimo e lucro no plano Entrega", () => {
    const r = precificarIfood(base);
    // (15 + 2 + 1500/300 + 150/300) ÷ (1 − 23% − 3,2% − 6% − 15%)
    expect(destaque(r, "Preço sugerido no iFood")).toBe(42.62);
    expect(destaque(r, "Preço mínimo (lucro zero)")).toBe(33.19);
    expect(destaque(r, "Lucro por pedido")).toBe(6.4);
    expect(destaque(r, "Lucro no mês")).toBe(1920);
  });

  it("inclui o motoboy próprio no plano Básico", () => {
    const r = precificarIfood({ ...base, plano: "basico", entregaPropria: 6 });
    expect(destaque(r, "Preço sugerido no iFood")).toBe(44.47);
  });

  it("dispensa a mensalidade quando as vendas ficam até R$ 1.800", () => {
    const r = precificarIfood({ ...base, pedidosMes: 20, embalagem: 0, custosFixosMes: 0 });
    expect(destaque(r, "Preço sugerido no iFood")).toBe(28.41);
    expect(r.memoria.some((m) => m.includes("sem mensalidade"))).toBe(true);
  });

  it("usa comissão negociada só no plano escolhido", () => {
    const r = precificarIfood({ ...base, comissao: 20 });
    const comparativo = r.tabelas.find((t) => t.titulo.startsWith("Comparativo"))!;
    expect(comparativo.linhas.map((l) => l[1])).toEqual(["12,00%", "20,00%"]);
  });

  it("aponta prejuízo no preço atual", () => {
    const r = precificarIfood({ ...base, precoAtual: 30 });
    expect(Number(destaque(r, "Lucro por pedido no preço atual"))).toBeLessThan(0);
    expect(r.alertas.some((a) => a.includes("perde"))).toBe(true);
  });

  it("compara com a venda direta", () => {
    const r = precificarIfood(base);
    const t = r.tabelas.find((x) => x.titulo.startsWith("iFood x"))!;
    expect(t.linhas[1][1]).toBe("R$ 27,85");
  });

  it("recusa percentuais que somam 100% ou mais", () => {
    expect(() => precificarIfood({ ...base, margem: 70 })).toThrow(/abaixo de 100%/);
  });
});
