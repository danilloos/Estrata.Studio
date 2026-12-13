import { describe, it, expect } from "vitest";
import {
  COTA_MAX_M,
  COTA_MIN_M,
  decodificarCsv,
  lerCsvCota,
  lerPlanilhaCota,
  MAX_LINHAS_COTA,
  resumirCobertura,
} from "../cota";

const l = (linha: number, rodovia: string, km: string, cota: string) => ({ linha, rodovia, km, cota });

describe("lerPlanilhaCota", () => {
  it("lê estaca 56+300 e decimal com vírgula", () => {
    const r = lerPlanilhaCota([l(2, "BR-116/BA", "56+300", "212,35"), l(3, "BR-116/BA", "56,4", "212.9")]);
    expect(r.problemas).toEqual([]);
    expect(r.pontos).toEqual([
      { rodovia: "BR-116/BA", km: 56.3, cota_m: 212.35 },
      { rodovia: "BR-116/BA", km: 56.4, cota_m: 212.9 },
    ]);
  });

  it("cota fora de -100..3000 é erro; nos limites é aceita", () => {
    const r = lerPlanilhaCota([
      l(2, "BR-116/BA", "1", "3000,1"),
      l(3, "BR-116/BA", "2", "-100,5"),
      l(4, "BR-116/BA", "3", String(COTA_MAX_M)),
      l(5, "BR-116/BA", "4", String(COTA_MIN_M)),
    ]);
    expect(r.problemas.filter((p) => p.codigo === "cota_fora_faixa").map((p) => p.linha)).toEqual([2, 3]);
    expect(r.pontos.map((p) => p.km)).toEqual([3, 4]);
  });

  it("linha duplicada (rodovia + km) é erro em todas as ocorrências, mesmo escrita diferente", () => {
    const r = lerPlanilhaCota([l(2, "BR-116/BA", "56+300", "10"), l(3, "br-116/ba", "56,3", "11"), l(4, "BR-116/BA", "57", "12")]);
    expect(r.problemas.filter((p) => p.codigo === "duplicado").map((p) => p.linha)).toEqual([2, 3]);
    expect(r.pontos).toEqual([{ rodovia: "BR-116/BA", km: 57, cota_m: 12 }]);
  });

  it("km ilegível, cota ilegível e rodovia vazia são um erro por linha", () => {
    const r = lerPlanilhaCota([l(2, "BR-116/BA", "abc", "10"), l(3, "BR-116/BA", "5", "x"), l(4, "", "5", "10")]);
    expect(r.problemas.map((p) => [p.linha, p.codigo, p.nivel])).toEqual([
      [2, "km_ilegivel", "erro"],
      [3, "cota_ilegivel", "erro"],
      [4, "rodovia_vazia", "erro"],
    ]);
    expect(r.pontos).toEqual([]);
  });

  it("recusa mais de MAX_LINHAS_COTA linhas", () => {
    const muitas = Array.from({ length: MAX_LINHAS_COTA + 1 }, (_, i) => l(i + 2, "BR-1/BA", String(i), "10"));
    const r = lerPlanilhaCota(muitas);
    expect(r.pontos).toEqual([]);
    expect(r.problemas[0].codigo).toBe("limite");
  });
});

describe("lerCsvCota", () => {
  it("separador ; com decimal vírgula, cabeçalho em qualquer caixa e BOM", () => {
    const r = lerCsvCota("﻿Rodovia;KM;Cota\r\nBR-116/BA;56+300;212,35\r\n\r\nBR-116/BA;56,4;212,9\r\n");
    expect(r.problemas).toEqual([]);
    expect(r.linhas).toEqual([
      { linha: 2, rodovia: "BR-116/BA", km: "56+300", cota: "212,35" },
      { linha: 4, rodovia: "BR-116/BA", km: "56,4", cota: "212,9" },
    ]);
  });

  it("separador vírgula com campos entre aspas e variantes do nome da coluna", () => {
    const r = lerCsvCota('rodovia,km,"Cota (m)"\nBR-116/BA,"56,3","212,35"\nBR-116/BA,57.0,213.1');
    expect(r.problemas).toEqual([]);
    expect(lerPlanilhaCota(r.linhas).pontos).toEqual([
      { rodovia: "BR-116/BA", km: 56.3, cota_m: 212.35 },
      { rodovia: "BR-116/BA", km: 57, cota_m: 213.1 },
    ]);
  });

  it("cabeçalho sem a coluna cota é erro único", () => {
    const r = lerCsvCota("rodovia;km\nBR-116/BA;1");
    expect(r.linhas).toEqual([]);
    expect(r.problemas).toHaveLength(1);
    expect(r.problemas[0]).toMatchObject({ codigo: "cabecalho", nivel: "erro", linha: 1 });
  });

  it("arquivo vazio é erro", () => {
    expect(lerCsvCota("\n\n").problemas[0].codigo).toBe("cabecalho");
  });
});

describe("decodificarCsv", () => {
  it("UTF-8 com BOM", () => {
    const b = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("rodovia;km;cota")]);
    expect(decodificarCsv(b)).toBe("rodovia;km;cota");
  });
  it("cai para Windows-1252 quando não é UTF-8", () => {
    const b = new Uint8Array([...new TextEncoder().encode("rodov"), 0xed, ...new TextEncoder().encode("a")]);
    expect(decodificarCsv(b)).toBe("rodoví" + "a");
  });
});

describe("saída documentada do script anadem_amostrar.py", () => {
  it("é aceita pelo parser sem problemas", () => {
    const amostra = "rodovia;km;cota\nBR-116/BA;56,300;212,35\nBR-116/BA;56,400;213,10\nBR-324/BA;0,000;45,00\n";
    const r = lerCsvCota(amostra);
    const p = lerPlanilhaCota(r.linhas);
    expect(r.problemas).toEqual([]);
    expect(p.problemas).toEqual([]);
    expect(p.pontos).toHaveLength(3);
    expect(p.pontos[0]).toEqual({ rodovia: "BR-116/BA", km: 56.3, cota_m: 212.35 });
  });
});

describe("resumirCobertura", () => {
  const marcos = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `m${n}`, rodovia: "BR-116/BA", km: n / 10 }));
  it("conta por fonte e acha os trechos sem cota", () => {
    const r = resumirCobertura(marcos, [
      { malha_marco_id: "m1", fonte: "mdt_anadem" },
      { malha_marco_id: "m1", fonte: "topografia_projeto" },
      { malha_marco_id: "m2", fonte: "mdt_anadem" },
      { malha_marco_id: "m5", fonte: "topografia_projeto" },
    ]);
    expect(r).toEqual([
      {
        rodovia: "BR-116/BA",
        marcos: 6,
        mdt: 2,
        topografia: 2,
        semCota: 3,
        lacunas: [
          { de: 0.3, ate: 0.4, marcos: 2 },
          { de: 0.6, ate: 0.6, marcos: 1 },
        ],
      },
    ]);
  });
});
