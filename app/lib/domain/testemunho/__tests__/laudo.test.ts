import { describe, expect, it } from "vitest";
import { ensaioConcluido, faltasDoLaudo, intervaloM, marcasNaoEnsaiar, pedeDecisao, type EventoTestemunho } from "../laudo";

const ok = { parecer: "aprovado", resultado_valor: 10 };
const camada = (letra: string, extra = {}) => ({ letra, dispensada: false, ensaios: [ok], ...extra });
const pronta = { envio: "G-0001", situacao: "integra" as const, decisao: null, camadas: [camada("A"), camada("B")] };

describe("ensaioConcluido (a mesma regra da função testemunho_camada_ensaiar, 0246)", () => {
  it.each([
    [{ parecer: "aprovado", resultado_valor: null }, true],
    [{ parecer: "reprovado", resultado_valor: 3 }, true],
    [{ parecer: null, resultado_valor: 0 }, true],
    [{ parecer: null, resultado_valor: "5.0" }, true],
    [{ parecer: null, resultado_valor: null }, false],
    [{ parecer: null, resultado_valor: "" }, false],
    [{ parecer: "em_curso", resultado_valor: 5 }, false],
    [{ parecer: "repetir", resultado_valor: 5 }, false],
  ])("%j → %s", (e, esperado) => expect(ensaioConcluido(e)).toBe(esperado));
});

describe("faltasDoLaudo", () => {
  it("peça íntegra recebida e toda camada com ensaio: nada falta", () => {
    expect(faltasDoLaudo(pronta)).toEqual([]);
  });

  it("camada marcada para não ensaiar conta como resolvida", () => {
    expect(faltasDoLaudo({ ...pronta, camadas: [camada("A"), camada("B", { dispensada: true, ensaios: [] })] })).toEqual([]);
  });

  it("diz cada camada sem ensaio concluído, com a letra", () => {
    const camadas = [camada("A", { ensaios: [] }), camada("B", { ensaios: [{ parecer: "em_curso", resultado_valor: 5 }] })];
    expect(faltasDoLaudo({ ...pronta, camadas })).toEqual([expect.stringMatching(/Camada A/), expect.stringMatching(/Camada B/)]);
  });

  it("sem envio, sem conferência e peça que não chegou têm frases próprias", () => {
    expect(faltasDoLaudo({ ...pronta, envio: null, situacao: undefined })).toEqual([expect.stringMatching(/não está em um envio/i)]);
    expect(faltasDoLaudo({ ...pronta, situacao: undefined })).toEqual([expect.stringMatching(/laboratório ainda não conferiu.*G-0001/i)]);
    expect(faltasDoLaudo({ ...pronta, situacao: "nao_chegou" })).toEqual([expect.stringMatching(/não chegou/i)]);
  });

  it("peça danificada espera a decisão do gestor; ensaiar assim mesmo libera; nova extração não", () => {
    expect(faltasDoLaudo({ ...pronta, situacao: "quebrada" })).toEqual([expect.stringMatching(/gestor/i)]);
    expect(faltasDoLaudo({ ...pronta, situacao: "quebrada", decisao: "ensaiar" })).toEqual([]);
    expect(faltasDoLaudo({ ...pronta, situacao: "quebrada", decisao: "nova_extracao" })).toEqual([expect.stringMatching(/nova extração/i)]);
  });

  it("sem camada lançada não há laudo", () => {
    expect(faltasDoLaudo({ ...pronta, camadas: [] })).toEqual([expect.stringMatching(/camadas/i)]);
  });
});

describe("pedeDecisao", () => {
  it("só a peça danificada ainda sem decisão", () => {
    expect(pedeDecisao({ situacao: "trincada", decisao: null })).toBe(true);
    expect(pedeDecisao({ situacao: "trincada", decisao: { tipo: "ensaiar" } })).toBe(false);
    expect(pedeDecisao({ situacao: "nao_chegou", decisao: null })).toBe(false);
    expect(pedeDecisao(undefined)).toBe(false);
  });
});

describe("marcasNaoEnsaiar", () => {
  const ev = (numero: number, tipo: EventoTestemunho["tipo"], camadaId: string): EventoTestemunho => ({
    id: `e${numero}`, numero, tipo, sondagemId: "s", recebimentoId: null, camadaId, sufixo: "A", motivo: `m${numero}`, antes: null, depois: null, por: null, em: "2026-01-01T00:00:00Z",
  });
  it("vale a última marca de cada camada; correção de profundidade não mexe nela", () => {
    const m = marcasNaoEnsaiar([ev(1, "dispensar", "c1"), ev(4, "profundidade", "c1"), ev(3, "voltar_a_ensaiar", "c2"), ev(2, "dispensar", "c2")]);
    expect([...m.keys()]).toEqual(["c1"]);
    expect(m.get("c1")?.motivo).toBe("m1");
  });
});

it("intervaloM mostra o zero como dado", () => {
  expect(intervaloM(0, 0.125)).toBe("0,00 a 0,13 m");
});
