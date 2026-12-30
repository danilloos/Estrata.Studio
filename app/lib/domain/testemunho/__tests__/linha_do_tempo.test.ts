import { describe, expect, it } from "vitest";
import { linhaDoTempo, type FatosDoTestemunho } from "../linha_do_tempo";

const vazio: FatosDoTestemunho = { extracao: null, fechamento: null, reaberturas: [], envios: [], retiradas: [], recebimentos: [], eventos: [] };
const ev = (extra: object) => ({
  id: "e1", numero: 1, tipo: "dispensar" as const, sondagemId: "s", recebimentoId: null, camadaId: "c1", sufixo: "B", motivo: "Camada fina", antes: null, depois: null, por: "Bia", em: "2026-01-05T12:00:00Z", ...extra,
});

describe("linhaDoTempo", () => {
  it("sem fato, sem linha", () => expect(linhaDoTempo(vazio)).toEqual([]));

  it("junta tudo, do mais novo ao mais antigo", () => {
    const itens = linhaDoTempo({
      extracao: { em: "2026-01-02T12:00:00Z", por: "Ana" },
      fechamento: { em: "2026-01-02T13:00:00Z", por: "Ana", material: "Massa fria" },
      reaberturas: [{ id: "a", em: "2026-01-01T18:00:00Z", por: "Gil", motivo: "Data errada", extraidoEm: "2026-01-01T12:00:00Z", tapadoEm: null }],
      envios: [{ id: "g", codigo: "G-0001", em: "2026-01-03T12:00:00Z", por: "Ana", laboratorio: "Lab Um", transportadoPor: "João" }],
      retiradas: [],
      recebimentos: [{ id: "r", envio: "G-0001", em: "2026-01-04T12:00:00Z", por: "Lia", situacao: "quebrada", observacao: "Partida ao meio", motivoCorrecao: null, visto: null }],
      eventos: [ev({ tipo: "ensaiar", recebimentoId: "r", camadaId: null, sufixo: null, motivo: "Dá para ensaiar" })],
    });
    expect(itens.map((i) => i.titulo)).toEqual([
      "Gestor decidiu ensaiar assim mesmo",
      "Laboratório conferiu: Quebrada",
      "Enviado ao laboratório no envio G-0001",
      "Furo fechado",
      "Extraído",
      "Reaberto",
    ]);
    expect(itens[0]).toMatchObject({ por: "Bia", detalhes: ["Motivo: Dá para ensaiar"] });
    expect(itens[1].detalhes).toEqual(["Envio G-0001", "Partida ao meio"]);
    expect(itens[2].detalhes).toEqual(["Laboratório: Lab Um", "Levado por João"]);
    expect(itens[3].detalhes).toEqual(["Material: Massa fria"]);
    expect(itens[5].detalhes).toEqual(["Motivo: Data errada", "Estava extraído em 01/01/2026 09:00 e sem fechamento"]);
    expect(new Set(itens.map((i) => i.id)).size).toBe(6);
  });

  it("correção de profundidade diz a letra, o antes e o depois", () => {
    const [i] = linhaDoTempo({ ...vazio, eventos: [ev({ tipo: "profundidade", motivo: null, antes: { de: 0, ate: 0.12 }, depois: { de: 0, ate: 0.15 } })] });
    expect(i.titulo).toBe("Profundidade da camada B corrigida");
    expect(i.detalhes).toEqual(["De 0,00 a 0,12 m para 0,00 a 0,15 m. A letra continua a mesma."]);
  });

  it("não ensaiar, voltar a ensaiar, retirada, cancelamento, correção e peça que não chegou", () => {
    const t = (f: Partial<FatosDoTestemunho>) => linhaDoTempo({ ...vazio, ...f }).map((i) => [i.titulo, ...i.detalhes]);
    expect(t({ eventos: [ev({})] })).toEqual([["Camada B não será ensaiada", "Motivo: Camada fina"]]);
    expect(t({ eventos: [ev({ tipo: "voltar_a_ensaiar", motivo: null })] })).toEqual([["Camada B voltou a ser ensaiada"]]);
    const r = { id: "x", envio: "G-0002", em: "2026-01-03T12:00:00Z", por: null, motivo: "Trocar", porCancelamento: false };
    expect(t({ retiradas: [r] })).toEqual([["Retirado do envio G-0002", "Motivo: Trocar"]]);
    expect(t({ retiradas: [{ ...r, porCancelamento: true }] })).toEqual([["Envio G-0002 cancelado", "Motivo: Trocar"]]);
    const c = { id: "r", envio: "G-0002", em: "2026-01-04T12:00:00Z", por: null, situacao: "integra" as const, observacao: null, motivoCorrecao: "Marquei errado", visto: null };
    expect(t({ recebimentos: [c] })).toEqual([["Laboratório corrigiu o registro: Íntegra", "Envio G-0002", "Motivo da correção: Marquei errado"]]);
    expect(t({ recebimentos: [{ ...c, situacao: "nao_chegou", motivoCorrecao: null }] })).toEqual([["Não chegou ao laboratório", "Envio G-0002"]]);
  });

  it("ciência vira linha só quando não veio junto com a decisão", () => {
    const r = { id: "r", envio: "G-0001", em: "2026-01-04T12:00:00Z", por: "Lia", situacao: "quebrada" as const, observacao: null, motivoCorrecao: null, visto: { por: "Bia", em: "2026-01-05T12:00:00+00:00" } };
    expect(linhaDoTempo({ ...vazio, recebimentos: [r] }).map((i) => i.titulo)).toEqual(["Gestor deu ciência", "Laboratório conferiu: Quebrada"]);
    expect(linhaDoTempo({ ...vazio, recebimentos: [r], eventos: [ev({ tipo: "nova_extracao", recebimentoId: "r", camadaId: null, sufixo: null })] }).map((i) => i.titulo)).toEqual([
      "Gestor pediu nova extração",
      "Laboratório conferiu: Quebrada",
    ]);
  });
});
