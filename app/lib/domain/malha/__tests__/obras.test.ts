import { describe, it, expect } from "vitest";
import {
  foraDaFatia,
  normalizarCandidatasObras,
  sugerirLote,
  type IntervaloFaixaObra,
} from "@/lib/domain/malha/obras";
import type { FaixaLote } from "@/lib/domain/malha/particao";
import type { PlacemarkBruto } from "@/lib/domain/malha/kml";
import { tipoObraPorChave } from "@/lib/domain/malha/tipos_obra";

const faixaLote = (rodovia: string, km_inicial: number, km_final: number, lote = "L001"): FaixaLote => ({
  rodovia,
  km_inicial,
  km_final,
  lote,
});

const intervalo = (
  rodovia: string,
  km_inicial: number,
  km_final: number,
  resto: Partial<IntervaloFaixaObra> = {}
): IntervaloFaixaObra => ({ rodovia, km_inicial, km_final, ...resto });

describe("T-169 f6 foraDaFatia (§6.3)", () => {
  it("faixa contida numa faixa do lote: dentro", () => {
    expect(foraDaFatia(intervalo("BR-116/BA", 10, 12), [faixaLote("BR-116/BA", 0, 428.93)])).toBe(false);
  });

  it("faixa que cruza o fim do lote: fora", () => {
    expect(foraDaFatia(intervalo("BR-116/BA", 428, 429), [faixaLote("BR-116/BA", 0, 428.93)])).toBe(true);
  });

  it("faixa que começa antes do lote: fora", () => {
    expect(foraDaFatia(intervalo("BR-116/BA", -0.1, 1), [faixaLote("BR-116/BA", 0, 428.93)])).toBe(true);
  });

  it("rodovia sem faixa nenhuma no lote: fora", () => {
    expect(foraDaFatia(intervalo("BR-116/PE", 25.7, 91.7), [faixaLote("BR-116/BA", 0, 428.93)])).toBe(true);
  });

  it("faixa coberta por cadeia de faixas encostadas: dentro", () => {
    expect(
      foraDaFatia(intervalo("BR-116/BA", 100, 300), [
        faixaLote("BR-116/BA", 0, 150, "L001"),
        faixaLote("BR-116/BA", 150, 250, "L001"),
        faixaLote("BR-116/BA", 250, 428.93, "L002"),
      ])
    ).toBe(false);
  });

  it("faixa que cruza lacuna entre faixas do lote: fora", () => {
    expect(
      foraDaFatia(intervalo("BR-116/BA", 140, 160), [
        faixaLote("BR-116/BA", 0, 150, "L001"),
        faixaLote("BR-116/BA", 155, 428.93, "L001"),
      ])
    ).toBe(true);
  });

  it("faixa pontual (km_final = km_inicial) dentro do lote: dentro", () => {
    expect(foraDaFatia(intervalo("BR-116/BA", 23.4, 23.4), [faixaLote("BR-116/BA", 0, 428.93)])).toBe(false);
  });

  it("faixa pontual em km fora do lote: fora", () => {
    expect(foraDaFatia(intervalo("BR-116/BA", 500, 500), [faixaLote("BR-116/BA", 0, 428.93)])).toBe(true);
  });

  it("coberta pelo endereço COINCIDENTE quando o intervalo o declara (§2.1: qualquer um dos dois endereços)", () => {
    expect(
      foraDaFatia(
        intervalo("BR-116/BA", 422.5, 428.9, {
          rodovia_coincidente: "BR-324/BA",
          km_coincidente_inicial: 512.9,
          km_coincidente_final: 519.3,
        }),
        [faixaLote("BR-324/BA", 512.9, 519.338)]
      )
    ).toBe(false);
  });

  it("…e segue fora quando o coincidente declarado também não está no lote", () => {
    expect(
      foraDaFatia(
        intervalo("BR-116/BA", 422.5, 428.9, {
          rodovia_coincidente: "BR-324/BA",
          km_coincidente_inicial: 512.9,
          km_coincidente_final: 519.3,
        }),
        [faixaLote("BR-324/BA", 400, 500)]
      )
    ).toBe(true);
  });

  it("lista de faixas vazia: fora", () => {
    expect(foraDaFatia(intervalo("BR-116/BA", 0, 1), [])).toBe(true);
  });
});

/** Placemark PER de linha (duplicação) com campos do perfil §6.2. */
function placemarkLinha(nome: string, dados: Record<string, string>): PlacemarkBruto {
  return { nome, geometria: "LineString", lon: null, lat: null, dados };
}

function placemarkPonto(nome: string, dados: Record<string, string>): PlacemarkBruto {
  return { nome, geometria: "Point", lon: -38.5, lat: -12.9, dados };
}

const DUPLICACAO = tipoObraPorChave("duplicacao")!;
const PRACA = tipoObraPorChave("praca_pedagio")!;

describe("T-169 f6 normalizarCandidatasObras (§6.2)", () => {
  it("candidata de LINHA completa: km inicial/final PER, sentido, ano e resto em origem_per", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Duplicação km 10–20", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "10+000",
          "km final (PER)": "20,500",
          "Sentido/Tipo": "Norte–Sul",
          "Ano de concessão": "3",
          "Observação do PER": "interferência X",
        }),
      ],
      DUPLICACAO
    );
    expect(r.total).toBe(1);
    expect(r.relatorio).toEqual([]);
    expect(r.candidatas[0]).toMatchObject({
      linha: 1,
      nome: "Duplicação km 10–20",
      rodovia: "BR-116/BA",
      km_inicial: 10,
      km_final: 20.5,
      sentido: "Norte–Sul",
      ano_concessao: 3,
    });
    expect(r.candidatas[0].origem_per).toEqual({ "Observação do PER": "interferência X" });
  });

  it("candidata de PONTO: km referencial vira km_inicial = km_final", () => {
    const r = normalizarCandidatasObras(
      [placemarkPonto("Praça de pedágio", { Rodovia: "BR-116/BA", "km (referencial PER)": "23+400" })],
      PRACA
    );
    expect(r.relatorio).toEqual([]);
    expect(r.candidatas[0]).toMatchObject({ km_inicial: 23.4, km_final: 23.4, sentido: null, ano_concessao: null });
    expect(r.candidatas[0].origem_per).toEqual({});
  });

  it("campos ausentes (—) não viram erro: sentido e ano ficam null", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Trecho", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "0+000",
          "km final (PER)": "1+000",
          "Sentido/Tipo": "—",
          "Ano de concessão": "—",
        }),
      ],
      DUPLICACAO
    );
    expect(r.relatorio).toEqual([]);
    expect(r.candidatas[0]).toMatchObject({ sentido: null, ano_concessao: null });
  });

  it("erro: rodovia ausente", () => {
    const r = normalizarCandidatasObras(
      [placemarkLinha("Sem rodovia", { "km inicial (PER)": "0+000", "km final (PER)": "1+000" })],
      DUPLICACAO
    );
    expect(r.candidatas).toEqual([]);
    expect(r.relatorio[0]).toMatchObject({ linha: 1, nivel: "erro", codigo: "obrigatorio_ausente" });
  });

  it("erro: rodovia ilegível", () => {
    const r = normalizarCandidatasObras(
      [placemarkLinha("Rodovia ruim", { Rodovia: "BR-116", "km inicial (PER)": "0", "km final (PER)": "1" })],
      DUPLICACAO
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "rodovia_ilegivel" });
  });

  it("erro: km inicial ilegível em obra de linha", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Km ruim", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "abc",
          "km final (PER)": "1+000",
        }),
      ],
      DUPLICACAO
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "km_ilegivel" });
  });

  it("erro: km final antes do inicial", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Invertido", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "20+000",
          "km final (PER)": "10+000",
        }),
      ],
      DUPLICACAO
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "km_final_antes_inicial" });
  });

  it("erro: obra de linha sem km final (PER)", () => {
    const r = normalizarCandidatasObras(
      [placemarkLinha("Sem fim", { Rodovia: "BR-116/BA", "km inicial (PER)": "10+000" })],
      DUPLICACAO
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "obrigatorio_ausente" });
  });

  it("erro: km referencial ilegível em obra de ponto", () => {
    const r = normalizarCandidatasObras(
      [placemarkPonto("Ponto ruim", { Rodovia: "BR-116/BA", "km (referencial PER)": "—" })],
      PRACA
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "obrigatorio_ausente" });
  });

  it("erro: ano de concessão presente mas ilegível", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Ano ruim", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "0+000",
          "km final (PER)": "1+000",
          "Ano de concessão": "terceiro",
        }),
      ],
      DUPLICACAO
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "ano_ilegivel" });
  });

  it("erro: ano de concessão fora do CHECK da obra (1–50)", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Ano enorme", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "0+000",
          "km final (PER)": "1+000",
          "Ano de concessão": "99",
        }),
      ],
      DUPLICACAO
    );
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "ano_ilegivel" });
  });

  it("ano de concessão com ordinal + período do PER real: '8º (set/2033-set/2034)' → 8, período preservado em origem_per", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Ano ordinal", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "0+000",
          "km final (PER)": "1+000",
          "Ano de concessão": "8º (set/2033-set/2034)",
        }),
      ],
      DUPLICACAO
    );
    expect(r.relatorio).toEqual([]);
    expect(r.candidatas[0].ano_concessao).toBe(8);
    expect(r.candidatas[0].origem_per["Ano de concessão"]).toBe("8º (set/2033-set/2034)");
  });

  it("ano numérico simples não duplica no origem_per", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Ano simples", {
          Rodovia: "BR-116/BA",
          "km inicial (PER)": "0+000",
          "km final (PER)": "1+000",
          "Ano de concessão": "3",
          Obs: "x",
        }),
      ],
      DUPLICACAO
    );
    expect(r.candidatas[0].ano_concessao).toBe(3);
    expect(r.candidatas[0].origem_per).toEqual({ Obs: "x" });
  });

  it("aviso: leito coincidente no Rodovia usa só o endereço principal", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Coincidente", {
          Rodovia: "BR-116+BR-324/BA",
          "km inicial (PER)": "422+500",
          "km final (PER)": "428+900",
          "Km coincidente": "512,671",
        }),
      ],
      DUPLICACAO
    );
    expect(r.candidatas[0]).toMatchObject({ rodovia: "BR-116/BA", km_inicial: 422.5, km_final: 428.9 });
    expect(r.relatorio[0]).toMatchObject({ nivel: "aviso" });
  });

  it("nome ausente vira erro (a obra precisa de nome)", () => {
    const r = normalizarCandidatasObras(
      [placemarkPonto("", { Rodovia: "BR-116/BA", "km (referencial PER)": "1+000" })],
      PRACA
    );
    expect(r.candidatas).toEqual([]);
    expect(r.relatorio[0]).toMatchObject({ nivel: "erro", codigo: "obrigatorio_ausente" });
  });

  it("relatório ordenado por linha e total conta tudo", () => {
    const r = normalizarCandidatasObras(
      [
        placemarkLinha("Boa", { Rodovia: "BR-116/BA", "km inicial (PER)": "0", "km final (PER)": "1" }),
        placemarkLinha("Ruim", { "km inicial (PER)": "0" }),
        placemarkLinha("Boa 2", { Rodovia: "BR-324/BA", "km inicial (PER)": "512,900", "km final (PER)": "519,338" }),
      ],
      DUPLICACAO
    );
    expect(r.total).toBe(3);
    expect(r.candidatas).toHaveLength(2);
    expect(r.relatorio.map((i) => i.linha)).toEqual([2]);
  });
});

describe("T-169 f6 sugerirLote (§6.2)", () => {
  const lotes = [
    { id: "u1", codigo: "LT01", faixas: [faixaLote("BR-116/BA", 0, 150, "LT01")] },
    {
      id: "u2",
      codigo: "LT02",
      faixas: [faixaLote("BR-116/BA", 150, 428.93, "LT02"), faixaLote("BR-324/BA", 512.9, 519.338, "LT02")],
    },
  ];

  it("km dentro da faixa do lote sugere o lote", () => {
    expect(sugerirLote("BR-116/BA", 300, lotes)).toEqual({ id: "u2", codigo: "LT02" });
    expect(sugerirLote("BR-116/BA", 100, lotes)).toEqual({ id: "u1", codigo: "LT01" });
  });

  it("km na borda (endpoint da faixa) sugere o lote", () => {
    expect(sugerirLote("BR-116/BA", 150, lotes)).toEqual({ id: "u2", codigo: "LT02" });
  });

  it("rodovia sem cobertura → null", () => {
    expect(sugerirLote("BR-116/PE", 50, lotes)).toBeNull();
  });

  it("km fora de qualquer faixa da rodovia → null", () => {
    expect(sugerirLote("BR-116/BA", 429, lotes)).toBeNull();
  });
});
