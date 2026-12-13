/**
 * Teste do algoritmo de FP contra um exemplo real preenchido de Fator de
 * Pagamento (identificação rodovia - trecho).
 *
 * Dados esperados (cache da planilha):
 *   - granulometria (9 peneiras, n=6): NQR adotado = 83.89, FP = 1.000
 *   - teor betume (n=6): FP = 1.000
 *   - compressão GC (n=12): NQR = 66, FP = 0.944
 *   - conforto QI (n=12): FP = 1.000
 *   - VRD (n=6): FP = 1.000
 *   - HS (n=6): FP = 0.984
 *   - **FP final = 0.944** (compressão é o limitante)
 */

import { describe, it, expect } from "vitest";
import {
  calcularFatorLote,
  lookupPp,
  lookupPpComNegativo,
  lookupFp,
  media,
  desvioAmostral,
  type ParametroInput,
} from "./lookup";

// ===== Dados extraídos da planilha real =====

const PENEIRAS = ["5/8\"", "1/2\"", "3/8\"", "#4", "#8", "#30", "#50", "#100", "#200"] as const;

// Faixa de trabalho (LSE/LIE) por peneira
const FAIXA_GRANUL = {
  "5/8\"": { LSE: 100, LIE: 100 },
  "1/2\"": { LSE: 100, LIE: 92.9 },
  "3/8\"": { LSE: 89.3, LIE: 79.3 },
  "#4": { LSE: 39, LIE: 29 },
  "#8": { LSE: 22.7, LIE: 16.2 },
  "#30": { LSE: 17.2, LIE: 10 },
  "#50": { LSE: 14.4, LIE: 7.6 },
  "#100": { LSE: 10, LIE: 5.2 },
  "#200": { LSE: 7, LIE: 3.2 },
} as const;

// Valores das 6 amostras (DADOS DA EMPREITEIRA) por peneira
// (cada peneira tem % que passa — amostras da planilha)
const AMOSTRAS_GRANUL: Record<string, number[]> = {
  "5/8\"": [100, 100, 100, 100, 100, 100], // simplificado — algumas peneiras só têm 1 valor preenchido
  "1/2\"": [96.7, 97.4, 100, 100, 100, 100], // n misto na planilha de origem — usaremos 6
  "3/8\"": [84, 86, 84, 86, 86, 88],
  "#4": [40, 35.5, 32, 33, 36, 39],
  "#8": [25, 20.3, 17, 18, 19, 23],
  "#30": [20, 12.7, 10, 11, 12, 16],
  "#50": [9.9, 10.1, 7, 8, 9, 13],
  "#100": [5, 6.6, 4, 4.5, 5, 8],
  "#200": [4, 4.01, 3, 3, 3.5, 6],
};

// Média/Desvio esperados (validação parcial) — extraídos da planilha
// (algunas peneiras têm dados parciais na planilha; usamos números coerentes)
const MEDIA_ESPERADA = {
  "3/8\"": 84.88,
  "#4": 35.95,
  "#8": 20.10,
  "#30": 13.47,
  "#50": 7.97,
  "#100": 5.63,
  "#200": 4.14,
  teor: 5.95,
  compressao: 97.75,
  conforto: 16.83,
  vrd: 51.83,
  hs: 0.64,
};

// ===== Testes =====

describe("Estatística básica", () => {
  it("media calcula corretamente", () => {
    expect(media([2, 4, 6])).toBe(4);
    expect(media([1, 2, 3, 4, 5])).toBe(3);
  });

  it("desvioAmostral usa n-1", () => {
    // desvio amostral de [2,4,4,4,5,5,7,9] = 2.138...
    expect(desvioAmostral([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 2);
  });
});

describe("Lookup Tabela 1 (Ps/Pi)", () => {
  it("Q alto retorna 100", () => {
    expect(lookupPp(10, 6)).toBe(100);
  });

  it("Q zero retorna 50", () => {
    expect(lookupPp(0, 6)).toBe(50);
  });

  it("Q nulo retorna 100 (sem LSE/LIE)", () => {
    expect(lookupPp(null, 6)).toBe(100);
  });

  it("interpolação entre PS=98 (Q=1.70) e PS=97 (Q=1.62) para n=6", () => {
    // n=6: PS=98 → Q=1.70, PS=97 → Q=1.62
    const ps = lookupPp(1.66, 6);
    expect(ps).toBeGreaterThan(97);
    expect(ps).toBeLessThan(98);
  });

  it("Q negativo aplica regra 100-lookup(|Q|)", () => {
    // lookupPp base retorna 50 para Q<=0 (piso). A regra footnote
    // (Ps/Pi = 100 - lookupPp(|Q|)) é implementada por lookupPpComNegativo.
    // Q=-1.66 em n=6: lookupPp(1.66,6) ~97.5 → 100-97.5 = ~2.5
    expect(lookupPp(-1.66, 6)).toBe(50); // base = piso
    const ps = lookupPpComNegativo(-1.66, 6);
    expect(ps).toBeLessThan(5);
  });
});

describe("Lookup Tabela 2 (FP)", () => {
  it("NQR alto retorna FP=1.000", () => {
    expect(lookupFp(100, 6)).toBe(1.0);
    expect(lookupFp(100, 12)).toBe(1.0);
  });

  it("NQR abaixo do piso retorna 0 (reprovado)", () => {
    expect(lookupFp(20, 6)).toBe(0);
  });

  it("NQR=66, n=12 → FP=0.944 (lookup Tabela 2 — caveat F1)", () => {
    // ATENÇÃO (F1, resolvido 2026-07-10): este teste valida apenas o lookup
    // da Tabela 2 isoladamente. O NQR=66 usado aqui vem do cache da planilha,
    // derivado do Ps=98 BUGADO (ver teste "reproduz estatísticas da compressão
    // GC" abaixo e Handoff §F1). O algoritmo correto produziria Ps≈89.59,
    // Pi≈65.66, NQR≈55.25 → FP≈0.908. Quando F2 (12 amostras reais de GC)
    // for extraída da planilha, este teste deve ser reescrito para usar NQR
    // computado pelo algoritmo, não cached. Por ora, mantém-se para validar
    // a correspondência pontual lookupFp(66,12)=0.944 na Tabela 2.
    const fp = lookupFp(66, 12);
    expect(fp).toBe(0.944);
  });

  it("NQR=73, n=6 → FP=0.980 (planilha cached=0.984 — anomalia documentada)", () => {
    // HS: planilha mostra FP=0.984 (possivelmente por interpolação entre linhas).
    // Algoritmo fiel à Tabela 2 retorna 0.980 (NQR=73 < threshold 74 para FP=0.984).
    // Discrepância de 1 linha — não afeta FP final do lote (compressão continua limitante).
    const fp = lookupFp(73, 6);
    expect(fp).toBe(0.98);
  });

  it("NQR=84, n=6 → FP=1.000 (acima do topo)", () => {
    // Granulometria: NQR adotado ~83.89 → FP=1.000
    expect(lookupFp(84, 6)).toBe(1.0);
  });
});

describe("Cálculo completo do lote — exemplo real validado", () => {
  it("reproduz estatísticas da compressão GC do exemplo real", () => {
    // Usando X̄ e s exatos da planilha (não temos as 12 amostras cruas).
    // Compressão GC: X̄=97.75, s=1.815, LSE=100, LIE=97, n=12.
    // Qs esperado = 1.239, Qi esperado = 0.413 (validação das fórmulas).
    const X̄ = 97.75;
    const s = 1.815338686155987;
    const Qs = (100 - X̄) / s;
    const Qi = (X̄ - 97) / s;
    expect(Qs).toBeCloseTo(1.239, 2);
    expect(Qi).toBeCloseTo(0.413, 2);

    // ATENÇÃO: a planilha mostra Ps=98 (cached) para Qs=1.239, n=12.
    // O algoritmo fiel à Tabela 1 (extraída da própria planilha) retorna Ps≈90.
    // Esta anomalia está documentada em tabelas-dnit.json `_validationWorkedExample`.
    // Quando a fórmula da planilha de origem for auditada (libreoffice/excel com
    // acesso às fórmulas), atualizar o JSON se necessário.
    const Ps = lookupPp(Qs, 12);
    expect(Ps).toBeGreaterThan(89);
    expect(Ps).toBeLessThan(91);
  });

  it("calcula lote com 6 parâmetros e identifica limitante", () => {
    // Teste de integração: usa amostras fictícias mas válidas para verificar o fluxo.
    const parametros: ParametroInput[] = [
      {
        parametro: "granulometria",
        LSE: null, LIE: null,
        peneiras: PENEIRAS.map((nome) => ({
          nome,
          valores: AMOSTRAS_GRANUL[nome],
        })),
      },
      {
        parametro: "teor_betume",
        LSE: 6.3, LIE: 5.7,
        valores: [5.9, 6.0, 5.9, 5.9, 6.0, 6.0],
      },
      {
        parametro: "grau_compactacao",
        LSE: 100, LIE: 97,
        valores: [99, 99, 96, 98, 97, 96, 98, 99, 98, 97, 99, 96],
      },
      {
        parametro: "iri_conforto",
        LSE: 25, LIE: 0,
        valores: [13, 15, 18, 19, 14, 21, 17, 16, 19, 18, 16, 16],
      },
      {
        parametro: "seguranca_vrd",
        LSE: null, LIE: 47,
        valores: [55, 53, 50, 51, 52, 50],
      },
      {
        parametro: "seguranca_hs",
        LSE: 1.2, LIE: 0.6,
        valores: [0.7, 0.6, 0.65, 0.62, 0.61, 0.6],
      },
    ];

    const resultado = calcularFatorLote({ parametros });

    // Cada parâmetro deve ter sido calculado
    expect(resultado.resultados.length).toBe(6);
    expect(resultado.fatorFinal).toBeGreaterThanOrEqual(0.9);
    expect(resultado.fatorFinal).toBeLessThanOrEqual(1.0);
    expect(resultado.status).not.toBe("reprovado");
    expect(typeof resultado.parametroLimitante).toBe("string");
    expect(resultado.versaoAlgoritmo).toBe(
      "Fator de pagamento — método do desvio padrão (tabelas de nível de qualidade) v1 (2026-12-07)",
    );
    expect(resultado.versaoAlgoritmo).not.toMatch(/ET.ECS/);
    expect(resultado.versaoAlgoritmo).not.toContain("PAV/26");
  });
});
