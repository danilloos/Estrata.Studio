import { describe, it, expect } from "vitest";
import { filhasQueSomem, mensagemTrocaDeTipo, mensagemTrocaInvestigacao } from "../troca_tipo";

describe("troca de tipo × filhas", () => {
  it("quais listas somem em cada tipo", () => {
    expect(filhasQueSomem("trado")).toEqual(["spt", "manobras", "dcp"]);
    expect(filhasQueSomem("pavimento")).toEqual(["spt", "na", "manobras", "dcp"]);
    expect(filhasQueSomem("spt")).toEqual(["manobras", "dcp"]);
    expect(filhasQueSomem("mista")).toEqual(["dcp"]);
    expect(filhasQueSomem("dcp")).toEqual(["spt", "na", "manobras"]);
  });

  it("mensagem nomeia o que apagar e o tipo de destino", () => {
    expect(mensagemTrocaDeTipo("trado", { spt: 12 })).toBe(
      "Este furo tem 12 cravações SPT gravadas. Apague-as antes de mudar o tipo para Trado."
    );
    expect(mensagemTrocaDeTipo("pavimento", { spt: 1, na: 2 })).toBe(
      "Este furo tem 1 cravação SPT gravada e 2 leituras de nível d'água gravadas. Apague-as antes de mudar o tipo para Sondagem de pavimento."
    );
    expect(mensagemTrocaDeTipo("spt", { manobras: 1 })).toContain("Apague-a antes");
  });

  it("sem linhas nas listas que somem, ou só em listas que ficam → null", () => {
    expect(mensagemTrocaDeTipo("trado", { spt: 0, na: 3 })).toBeNull();
    expect(mensagemTrocaDeTipo("mista", { spt: 5, manobras: 5, na: 5 })).toBeNull();
  });
});

describe("troca de tipo × janela de pavimento e testemunho (migration 0224/0225)", () => {
  const vazio = { janela: false, testemunho: false, camadas: false, local: false };

  it("sem dado de janela nem de testemunho, troca livre", () => {
    expect(mensagemTrocaInvestigacao("pavimento", "trado", vazio)).toBeNull();
    expect(mensagemTrocaInvestigacao("testemunho", "pavimento", vazio)).toBeNull();
    expect(mensagemTrocaInvestigacao("spt", "pavimento", vazio)).toBeNull();
  });

  it("janela com dados: sair de pavimento é barrado, para qualquer tipo", () => {
    const d = { ...vazio, janela: true };
    expect(mensagemTrocaInvestigacao("pavimento", "trado", d)).toBe(
      "Este furo tem dados da janela de pavimento (dimensões ou defeitos). Apague-os antes de mudar o tipo para Trado."
    );
    // Quem não é pavimento não tem janela: a regra só vale ao sair de pavimento.
    expect(mensagemTrocaInvestigacao("pavimento", "pavimento", d)).toBeNull();
  });

  it("testemunho com extração gravada: sair de testemunho é barrado", () => {
    const d = { ...vazio, testemunho: true };
    expect(mensagemTrocaInvestigacao("testemunho", "pavimento", d)).toBe(
      "Este furo tem dados da extração do testemunho (produção, extração ou tapamento). Apague-os antes de mudar o tipo para Sondagem de pavimento."
    );
    expect(mensagemTrocaInvestigacao("testemunho", "testemunho", d)).toBeNull();
    expect(mensagemTrocaInvestigacao("pavimento", "trado", d)).toBeNull();
  });

  it("camada com material/estado ou local de pavimento: sair do par pavimento/testemunho é barrado", () => {
    expect(mensagemTrocaInvestigacao("pavimento", "trado", { ...vazio, camadas: true })).toContain("material ou estado de pavimento");
    expect(mensagemTrocaInvestigacao("testemunho", "spt", { ...vazio, local: true })).toContain("local de pavimento");
    // Do testemunho para pavimento a camada e o local continuam valendo.
    expect(mensagemTrocaInvestigacao("testemunho", "pavimento", { ...vazio, camadas: true, local: true })).toBeNull();
  });

  it("nenhum furo vira testemunho: o banco trocaria o código dele", () => {
    for (const atual of ["pavimento", "trado", "spt"] as const) {
      expect(mensagemTrocaInvestigacao(atual, "testemunho", { ...vazio, janela: true })).toBe(
        "Esta sondagem não pode virar testemunho: o código dela mudaria. Cadastre um testemunho novo."
      );
    }
  });

  it("vários dados juntos: uma frase só, lista com e", () => {
    const m = mensagemTrocaInvestigacao("pavimento", "trado", { janela: true, testemunho: false, camadas: true, local: true });
    expect(m).toBe(
      "Este furo tem dados da janela de pavimento (dimensões ou defeitos), material ou estado de pavimento nas camadas e local de pavimento (via, faixa ou sentido). Apague-os antes de mudar o tipo para Trado."
    );
  });
});
