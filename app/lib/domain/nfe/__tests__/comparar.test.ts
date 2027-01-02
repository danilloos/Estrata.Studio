import { describe, it, expect } from "vitest";
import { lerNfeXml } from "../xml";
import type { NotaLida } from "../tipos";
import { compararNotas, type NotaGravada } from "../comparar";
import { nfeXml } from "./exemplo";

function lida(): NotaLida {
  const r = lerNfeXml(nfeXml());
  if (!r.ok) throw new Error(r.erro);
  return r.nota;
}

/** A nota gravada que repete o arquivo (o que `criar` grava). */
function gravadaIgual(n: NotaLida): NotaGravada {
  return {
    numero: n.cabecalho.numero,
    data_nf: n.cabecalho.data_nf,
    quantidade_t: n.cabecalho.quantidade_t,
    chave_acesso: n.cabecalho.chave_acesso,
    serie: n.cabecalho.serie,
    modelo: n.cabecalho.modelo,
    natureza_operacao: n.cabecalho.natureza_operacao,
    ...n.emitente,
    ...n.totais,
    ...n.transporte,
  };
}

describe("compararNotas", () => {
  it("sem diferença quando a nota gravada repete o arquivo", () => {
    const n = lida();
    expect(compararNotas(n, gravadaIgual(n))).toEqual([]);
  });

  it("série diferente entra na lista, com o valor do arquivo e o gravado", () => {
    const n = lida();
    const g = { ...gravadaIgual(n), serie: "2" };
    expect(compararNotas(n, g)).toEqual([{ campo: "serie", arquivo: "1", gravado: "2" }]);
  });

  it("valor igual com casas diferentes não é diferença (decimal, não texto)", () => {
    const n = lida();
    const g: NotaGravada = { ...gravadaIgual(n), valor_total: "91500.0", valor_frete: 1500, quantidade_t: 30.5, peso_liquido_kg: "30500" };
    expect(n.totais.valor_total).toBe("91500.00");
    expect(compararNotas(n, g)).toEqual([]);
  });

  it("valor decimal diferente é diferença", () => {
    const n = lida();
    const g: NotaGravada = { ...gravadaIgual(n), valor_total: "91500.01" };
    expect(compararNotas(n, g)).toEqual([{ campo: "valor_total", arquivo: "91500.00", gravado: "91500.01" }]);
  });

  it("campo vazio no arquivo não é diferença", () => {
    const n = lida();
    n.cabecalho.serie = null;
    n.transporte.veiculo_placa = null;
    const g: NotaGravada = { ...gravadaIgual(n), serie: "9", veiculo_placa: "ZZZ9Z99" };
    expect(compararNotas(n, g)).toEqual([]);
  });

  it("campo vazio na nota gravada não é diferença (o completar preenche)", () => {
    const n = lida();
    const g: NotaGravada = { ...gravadaIgual(n), serie: null, emitente_cnpj: "", valor_total: undefined };
    expect(compararNotas(n, g)).toEqual([]);
  });

  it("texto é comparado sem diferença de caixa e de espaços nas pontas", () => {
    const n = lida();
    const g: NotaGravada = { ...gravadaIgual(n), emitente_nome: `  ${n.emitente.emitente_nome!.toUpperCase()} `, numero: ` ${n.cabecalho.numero} ` };
    expect(compararNotas(n, g)).toEqual([]);
  });

  it("número da nota e CNPJ diferentes entram na lista", () => {
    const n = lida();
    const g: NotaGravada = { ...gravadaIgual(n), numero: "9999", emitente_cnpj: "99999999000199" };
    const campos = compararNotas(n, g).map((d) => d.campo);
    expect(campos).toEqual(["numero", "emitente_cnpj"]);
  });
});
