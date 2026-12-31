import { describe, expect, it } from "vitest";
import type { Envio } from "../api";
import { montarArquivo } from "../arquivo";
import { novaFicha } from "../ficha";
import type { Registro } from "../fila";
import type { FormRegistro } from "../foto";
import { novaJanela } from "../janela";
import { novaCamada } from "../registro";
import { novoTestemunho } from "../testemunho";

const G = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const HORA = new Date("2026-12-30T17:05:00.000Z");
const concessao = { id: G(9), rodovias: ["BR-000/BA"] };

const registro = (form: FormRegistro, extra: Partial<Registro> = {}): Registro => ({
  id: form.id,
  usuarioId: G(8),
  usuarioNome: "Fiscal de Teste",
  criadoEm: HORA.toISOString(),
  form,
  ops: [],
  enviadas: 0,
  semResposta: false,
  recusa: null,
  codigo: null,
  avisos: [],
  enviadoEm: null,
  ...extra,
});
const janela: FormRegistro = {
  ...novaJanela(G(1), concessao, HORA),
  km: "12+300",
  pavSentido: "crescente",
  pavFaixa: "acostamento",
  lado: "LD",
  comprimentoCm: "60",
  larguraCm: "40",
  defeitos: ["D"],
  ponto: { latitude: -12.654321, longitude: -39.123456, precisaoM: 4 },
  camadas: [{ ...novaCamada(G(2)), funcao: "revestimento", materialCod: "concreto_asfaltico", espessuraCm: "5", estados: ["sem_alteracao_visivel"] }],
  fotos: [{ id: G(3), tiradaEm: HORA.toISOString() }],
};
const enviarFoto = { kind: "foto", id: G(3), sondagemId: G(1), tipo: "foto", uri: "file:///x.jpg" } as Envio;

describe("arquivo com os registros que não chegaram ao sistema", () => {
  it("escreve em português o que a pessoa preencheu, com quem e quando", () => {
    const { nome, texto } = montarArquivo([registro(janela, { ops: [enviarFoto] })], HORA);
    expect(nome).toBe("registros-campo-2026-12-30-1405.zip");
    for (const parte of [
      "Gerado em 30/12/2026 14:05 (Brasília)",
      "Janela J-",
      "Situação: Guardado neste celular",
      "Preenchido por: Fiscal de Teste",
      "Rodovia: BR-000/BA",
      "Km: 12+300",
      "Lado do acostamento: Direito",
      "Posição: -12.654321, -39.123456 (erro de até 4 m)",
      "Comprimento, em cm: 60",
      "Defeitos: Desgaste",
      "1. Revestimento: Concreto asfáltico, 5 cm. Estado: Sem alteração visível",
    ])
      expect(texto).toContain(parte);
  });

  it("do testemunho leva extração, código da peça, letras das camadas e fechamento do furo", () => {
    const f: FormRegistro = {
      ...novoTestemunho(G(4), concessao, HORA),
      extraidoEm: HORA.toISOString(),
      etiqueta: "reservada",
      codigoReservado: "cpa-0005",
      furo: "fechado",
      tapadoEm: HORA.toISOString(),
      tapamentoMaterial: "Mistura a frio",
      camadas: [{ ...novaCamada(G(5)), funcao: "base", materialCod: "brita_graduada", espessuraCm: "15" }],
    };
    const { texto } = montarArquivo([registro(f)], HORA);
    for (const parte of [
      "Testemunho CPA-0005",
      "Situação: Rascunho",
      "Hora da extração: 30/12/2026 14:05 (Brasília)",
      "Situação do furo: Fechado",
      "Material usado para fechar: Mistura a frio",
      "A. Base: Brita graduada, 15 cm",
    ])
      expect(texto).toContain(parte);
  });

  it("campo em branco não aparece, e a recusa do sistema aparece", () => {
    const { texto } = montarArquivo([registro(novaJanela(G(1), { id: G(9), rodovias: [] }, HORA), { recusa: "Km fora da rodovia.", ops: [enviarFoto] })], HORA);
    expect(texto).toContain("Situação: O sistema não aceitou: Km fora da rodovia.");
    expect(texto).not.toMatch(/Km:|Defeitos:|Posição:|undefined|null/);
  });

  it("dá nome de gente às fotos: só as que iam subir; do rascunho, todas, que ainda precisam da estampa", () => {
    const salvo = montarArquivo([registro(janela, { ops: [enviarFoto] })], HORA);
    expect(salvo.fotos).toHaveLength(1);
    expect(salvo.fotos[0]).toMatchObject({ id: G(3), estampar: null });
    expect(salvo.fotos[0]!.nome).toMatch(/^1 J-[2-9A-Z]{6} foto 1\.jpg$/);
    expect(salvo.texto).toContain(salvo.fotos[0]!.nome);

    const rascunho = montarArquivo([registro(janela)], HORA);
    expect(rascunho.fotos[0]!.estampar?.linhas).toContain("Responsável: Fiscal de Teste");
  });

  it("dois registros com a mesma etiqueta não geram fotos de mesmo nome, e barra no código não vira pasta", () => {
    const peca = (n: number) =>
      registro({ ...novoTestemunho(G(n), concessao, HORA), etiqueta: "reservada", codigoReservado: "CPA/0005", fotos: [{ id: G(n + 1), tiradaEm: HORA.toISOString() }] });
    const nomes = montarArquivo([peca(1), peca(5)], HORA).fotos.map((f) => f.nome);
    expect(nomes).toHaveLength(2);
    expect(new Set(nomes).size).toBe(2);
    expect(nomes.join()).not.toContain("/");
  });

  it("ficha de ensaio sai por extenso, com os furos numerados e sem foto", () => {
    const obra = { id: G(6), nome: "Obra Norte", concessaoId: null, ensaios: ["FE04" as const], limites: {}, tracos: [], fe02: [] };
    const f = novaFicha(G(1), obra, "FE04", HORA, {});
    const form = { ...f, atributos: { camada: "base" }, linhas: [{ id: G(2), valores: { estaca: "10+00", umidade_pct: "" } }] };
    const { texto, fotos } = montarArquivo([registro(form)], HORA);
    for (const parte of ["Frasco de areia F-", "Começou em: 30/12/2026 14:05 (Brasília)", "Obra: Obra Norte", "Furo 1. ", "10+00"]) expect(texto).toContain(parte);
    expect(texto).not.toMatch(/undefined|null|Camadas, de cima/);
    expect(fotos).toEqual([]);
  });

  it("leva os dados completos em JSON, para recuperar sem redigitar", () => {
    const { dados } = montarArquivo([registro(janela)], HORA);
    expect(JSON.parse(dados)[0].form.km).toBe("12+300");
  });
});
