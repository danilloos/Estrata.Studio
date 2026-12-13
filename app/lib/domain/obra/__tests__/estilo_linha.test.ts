import { describe, expect, it } from "vitest";
import {
  LARGURA_PADRAO, LIMIAR_AMBIGUIDADE, estiloDaFaixa, ladoDoSentido,
} from "../estilo_linha";

type Linha = [number, number][];
// A linha sempre aponta para o km crescente.
const PARA_NORTE: Linha = [[-40, -12], [-40, -11]];
const PARA_SUL: Linha = [[-40, -11], [-40, -12]];
const PARA_LESTE: Linha = [[-40, -12], [-39, -12]];
const PARA_OESTE: Linha = [[-39, -12], [-40, -12]];

describe("ladoDoSentido", () => {
  it("Norte: pista que viaja para o norte é a da direita de quem anda para o norte", () => {
    expect(ladoDoSentido("Norte", PARA_NORTE)).toBe(1);
    expect(ladoDoSentido("Norte", PARA_SUL)).toBe(-1);
  });
  it("Sul é o oposto de Norte", () => {
    expect(ladoDoSentido("Sul", PARA_NORTE)).toBe(-1);
    expect(ladoDoSentido("Sul", PARA_SUL)).toBe(1);
  });
  it("Leste e Oeste usam o eixo leste-oeste", () => {
    expect(ladoDoSentido("Leste", PARA_LESTE)).toBe(1);
    expect(ladoDoSentido("Leste", PARA_OESTE)).toBe(-1);
    expect(ladoDoSentido("Oeste", PARA_LESTE)).toBe(-1);
    expect(ladoDoSentido("oeste ", PARA_OESTE)).toBe(1);
  });
  it("crescente/decrescente mapeiam direto, sem olhar a linha", () => {
    expect(ladoDoSentido("crescente", PARA_NORTE)).toBe(1);
    expect(ladoDoSentido("Decrescente", null)).toBe(-1);
  });
  it("ambos devolve 'ambos'", () => {
    expect(ladoDoSentido("ambos", PARA_NORTE)).toBe("ambos");
  });
  it("linha leste-oeste é ambígua para Norte/Sul; linha norte-sul é ambígua para Leste/Oeste", () => {
    expect(ladoDoSentido("Norte", PARA_LESTE)).toBe(0);
    expect(ladoDoSentido("Sul", PARA_OESTE)).toBe(0);
    expect(ladoDoSentido("Leste", PARA_NORTE)).toBe(0);
  });
  it("o limiar de ambiguidade é nomeado e vale 0,3", () => {
    expect(LIMIAR_AMBIGUIDADE).toBe(0.3);
    // dy = 0,29 · dx (corrigido por cos lat ≈ 1 perto do equador) → ambígua
    const quase: Linha = [[0, 0], [1, 0.29]];
    expect(ladoDoSentido("Norte", quase)).toBe(0);
    const passa: Linha = [[0, 0], [1, 0.31]];
    expect(ladoDoSentido("Norte", passa)).toBe(1);
  });
  it("desconhecido, vazio, sem linha ou linha degenerada = 0", () => {
    expect(ladoDoSentido(null, PARA_NORTE)).toBe(0);
    expect(ladoDoSentido("", PARA_NORTE)).toBe(0);
    expect(ladoDoSentido("Nordeste", PARA_NORTE)).toBe(0);
    expect(ladoDoSentido("Norte", null)).toBe(0);
    expect(ladoDoSentido("Norte", [[1, 1]])).toBe(0);
    expect(ladoDoSentido("Norte", [[1, 1], [1, 1]])).toBe(0);
  });
});

describe("estiloDaFaixa", () => {
  it("tipo sem desenho especial: 1 linha no eixo, largura de hoje, lado informado", () => {
    for (const t of [null, "restauracao_pavimento", "acessos", "oae"]) {
      expect(estiloDaFaixa(t, "Norte", PARA_NORTE, null)).toEqual([
        { lado: 0, largura: LARGURA_PADRAO, tracejada: false, ladoInformado: true },
      ]);
    }
  });

  describe("duplicação", () => {
    it("pista nova à direita: nova tracejada em +1, existente contínua em -1", () => {
      const e = estiloDaFaixa("duplicacao", "Norte", PARA_NORTE, "direito");
      expect(e).toHaveLength(2);
      expect(e.filter((x) => x.tracejada)).toEqual([{ lado: 1, largura: 3, tracejada: true, ladoInformado: true }]);
      expect(e.filter((x) => !x.tracejada)).toEqual([{ lado: -1, largura: 3, tracejada: false, ladoInformado: true }]);
    });
    it("pista nova à esquerda inverte", () => {
      const e = estiloDaFaixa("duplicacao", null, PARA_NORTE, "esquerdo");
      expect(e.find((x) => x.tracejada)?.lado).toBe(-1);
      expect(e.find((x) => !x.tracejada)?.lado).toBe(1);
    });
    it("o sentido NÃO decide o lado da pista nova", () => {
      const a = estiloDaFaixa("duplicacao", "Sul", PARA_NORTE, "direito");
      const b = estiloDaFaixa("duplicacao", "Norte", PARA_NORTE, "direito");
      expect(a).toEqual(b);
    });
    it("sem lado informado: duas linhas centradas (±0,75, T-282), ladoInformado false", () => {
      const e = estiloDaFaixa("duplicacao", "Norte", PARA_NORTE, null);
      expect(e).toHaveLength(2);
      expect(e.map((x) => Math.abs(x.lado))).toEqual([0.75, 0.75]);
      expect(e.some((x) => x.lado > 0)).toBe(true);
      expect(e.some((x) => x.lado < 0)).toBe(true);
      expect(e.filter((x) => x.tracejada)).toHaveLength(1);
      expect(e.every((x) => x.ladoInformado === false)).toBe(true);
    });
  });

  describe("faixa adicional", () => {
    it("1 linha de 4 px no lado do sentido", () => {
      expect(estiloDaFaixa("faixa_adicional", "Norte", PARA_NORTE, null)).toEqual([
        { lado: 1, largura: 4, tracejada: false, ladoInformado: true },
      ]);
      expect(estiloDaFaixa("faixa_adicional", "Norte", PARA_SUL, null)[0].lado).toBe(-1);
      expect(estiloDaFaixa("faixa_adicional", "crescente", PARA_SUL, null)[0].lado).toBe(1);
    });
    it("sem sentido, ambíguo ou 'ambos': no eixo e ladoInformado false", () => {
      for (const s of [null, "Norte", "ambos", "xyz"]) {
        const linha = s === "Norte" ? PARA_LESTE : PARA_NORTE;
        expect(estiloDaFaixa("faixa_adicional", s, linha, null)).toEqual([
          { lado: 0, largura: 4, tracejada: false, ladoInformado: false },
        ]);
      }
    });
  });

  describe("vias marginais", () => {
    it("1 linha fina (2,5 px) mais afastada (1,8) no lado do sentido", () => {
      expect(estiloDaFaixa("vias_marginais", "Sul", PARA_NORTE, null)).toEqual([
        { lado: -1.8, largura: 2.5, tracejada: false, ladoInformado: true },
      ]);
      expect(estiloDaFaixa("vias_marginais", "Sul", PARA_SUL, null)[0].lado).toBe(1.8);
    });
    it("'ambos' desenha as duas marginais", () => {
      const e = estiloDaFaixa("vias_marginais", "ambos", PARA_NORTE, null);
      expect(e.map((x) => x.lado).sort()).toEqual([-1.8, 1.8]);
      expect(e.every((x) => x.largura === 2.5 && x.ladoInformado)).toBe(true);
    });
    it("sentido desconhecido: no eixo e não informado", () => {
      expect(estiloDaFaixa("vias_marginais", null, PARA_NORTE, null)).toEqual([
        { lado: 0, largura: 2.5, tracejada: false, ladoInformado: false },
      ]);
    });
  });
});
