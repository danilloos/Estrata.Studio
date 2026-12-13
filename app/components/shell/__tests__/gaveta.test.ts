import { describe, it, expect } from "vitest";
import { decideGaveta, GAVETA_LARGURA } from "../gaveta";

describe("decideGaveta — soltar a gaveta depois de arrastar (T-275 M4)", () => {
  it("arrasto curto e lento: volta (fica aberta)", () => {
    expect(decideGaveta({ deslocamento: -30, velocidade: -50, largura: GAVETA_LARGURA })).toBe("ficar");
  });

  it("arrasto longo: fecha, mesmo parado", () => {
    expect(decideGaveta({ deslocamento: -120, velocidade: 0, largura: GAVETA_LARGURA })).toBe("fechar");
  });

  it("flick rápido a partir de arrasto curto: fecha (velocidade projetada)", () => {
    expect(decideGaveta({ deslocamento: -20, velocidade: -800, largura: GAVETA_LARGURA })).toBe("fechar");
  });

  it("arrasto para a direita nunca fecha", () => {
    expect(decideGaveta({ deslocamento: 10, velocidade: 900, largura: GAVETA_LARGURA })).toBe("ficar");
  });

  it("sem movimento: fica", () => {
    expect(decideGaveta({ deslocamento: 0, velocidade: 0, largura: GAVETA_LARGURA })).toBe("ficar");
  });
});
