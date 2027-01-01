import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: h.rpc }) }));

import { COLUNAS_MONITORACAO, cabecalhoDaColuna } from "../colunas";
import { analisarCarga, gravarCarga } from "../importar";

const PROJETO = "00000000-0000-0000-0000-0000000000a1";
const CAMPANHA = "00000000-0000-0000-0000-0000000000c1";

type Linha = Record<string, string | number | Date | null>;

/** Linha do modelo padrão: só o que o teste muda; o resto é um segmento válido da rodovia inventada BR-999. */
function linha(p: Linha = {}): Linha {
  return {
    rodovia: "BR-999",
    uf: "BA",
    pista: "principal",
    sentido: "crescente",
    faixa: "1",
    km_ini: 10,
    km_fim: 10.2,
    parametro: "IRI",
    valor: 2.5,
    medido_em: new Date(Date.UTC(2026, 2, 10)),
    ...p,
  };
}

async function xlsx(abas: Record<string, Linha[]>, extras: Record<string, string[][]> = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const [nome, linhas] of Object.entries(abas)) {
    const ws = wb.addWorksheet(nome);
    ws.addRow(COLUNAS_MONITORACAO.map(cabecalhoDaColuna));
    for (const l of linhas) ws.addRow(COLUNAS_MONITORACAO.map((c) => l[c.campo] ?? null));
  }
  for (const [nome, linhas] of Object.entries(extras)) {
    const ws = wb.addWorksheet(nome);
    for (const l of linhas) ws.addRow(l);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

interface Ponto {
  n: number;
  km_ini: number;
  km_fim: number;
}
/** O banco respondendo à conversão: km escrito para todos, ou sem correspondência nos `semCorrespondencia`. */
function banco(opcoes: { semCorrespondencia?: number[]; metodo?: (n: number) => string; gravar?: unknown } = {}) {
  h.rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    if (nome === "pavimento_converter") {
      const pontos = args.p_pontos as Ponto[];
      return {
        data: pontos.map((p) => ({
          n: p.n,
          trecho_snv: "T1",
          km_snv_ini: p.km_ini,
          km_snv_fim: p.km_fim,
          km_per_ini: p.km_ini,
          km_per_fim: p.km_fim,
          afastamento_m: null,
          metodo: opcoes.semCorrespondencia?.includes(p.n) ? "sem_correspondencia" : (opcoes.metodo?.(p.n) ?? "km_escrito"),
        })),
        error: null,
      };
    }
    if (nome === "gravar_carga_pavimento") return opcoes.gravar ?? { data: "carga-1", error: null };
    throw new Error(`rpc inesperada ${nome}`);
  });
}

const gravacoes = () => h.rpc.mock.calls.filter((c) => c[0] === "gravar_carga_pavimento");
const conversoes = () => h.rpc.mock.calls.filter((c) => c[0] === "pavimento_converter");

beforeEach(() => {
  h.rpc.mockReset();
});

describe("analisarCarga: recusa antes de falar com o banco", () => {
  it("arquivo acima de 10 MB", async () => {
    const r = await analisarCarga(PROJETO, "SNV", Buffer.alloc(10 * 1024 * 1024 + 1), "grande.xlsx");
    expect(r.ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("arquivo vazio", async () => {
    const r = await analisarCarga(PROJETO, "SNV", Buffer.alloc(0), "vazio.xlsx");
    expect(r).toEqual({ ok: false, error: "O arquivo está vazio." });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("arquivo que não é xlsx", async () => {
    const r = await analisarCarga(PROJETO, "SNV", Buffer.from("rodovia;uf\nBR-999;BA\n"), "dados.xlsx");
    expect(r.ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("xlsx de formato desconhecido", async () => {
    const bytes = await xlsx({}, { Notas: [["nada", "aqui"]] });
    const r = await analisarCarga(PROJETO, "SNV", bytes, "notas.xlsx");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/formato/i);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("arquivo sem nenhuma leitura e sem nenhum problema é erro, não prévia vazia", async () => {
    const bytes = await xlsx({ Leituras: [] });
    const r = await analisarCarga(PROJETO, "SNV", bytes, "so-cabecalho.xlsx");
    expect(r.ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe("analisarCarga: prévia", () => {
  it("resume o arquivo: hash do arquivo, formato, contagens e abas puladas", async () => {
    banco({ metodo: (n) => (n === 1 ? "coordenada" : "km_escrito") });
    const bytes = await xlsx(
      {
        Leituras: [
          linha(),
          linha({ km_ini: 10.2, km_fim: 10.4 }),
          linha({ km_ini: 10.4, km_fim: 10.6, valor: null, observacao: "Obra de arte" }),
          linha({ parametro: "ATR", valor: 4.1 }),
        ],
      },
      { Graficos: [["só um gráfico"]] }
    );
    const r = await analisarCarga(PROJETO, "SNV", bytes, "campanha.xlsx");
    expect(r).toMatchObject({
      ok: true,
      hash: sha(bytes),
      formato: "padrao",
      segmentos: 4,
      porParametro: { IRI: 3, ATR: 1 },
      semLeitura: 1,
      porKmEscrito: 3,
      problemas: [],
      abasPuladas: ["Graficos"],
    });
  });

  it("uma chamada de conversão por rodovia, UF e aba, nunca uma por linha", async () => {
    banco();
    const bytes = await xlsx({
      Leituras: [
        linha(),
        linha({ km_ini: 10.2, km_fim: 10.4 }),
        linha({ km_ini: 10.4, km_fim: 10.6 }),
        linha({ rodovia: "BR-998", km_ini: 3, km_fim: 3.2 }),
        linha({ uf: "SE", km_ini: 5, km_fim: 5.2 }),
      ],
      Segunda: [linha({ km_ini: 20, km_fim: 20.2 })],
    });
    const r = await analisarCarga(PROJETO, "PER", bytes, "varias.xlsx");
    expect(r.ok).toBe(true);
    const chamadas = conversoes().map(([, a]) => [a.p_rodovia, a.p_uf, (a.p_pontos as Ponto[]).length, a.p_referencia, a.p_projeto]);
    expect(chamadas).toHaveLength(4);
    expect(chamadas).toEqual(
      expect.arrayContaining([
        ["BR-999", "BA", 3, "PER", PROJETO],
        ["BR-998", "BA", 1, "PER", PROJETO],
        ["BR-999", "SE", 1, "PER", PROJETO],
        ["BR-999", "BA", 1, "PER", PROJETO],
      ])
    );
  });

  it("ponto sem correspondência vira problema com aba e linha, sem esconder os problemas de leitura", async () => {
    banco({ semCorrespondencia: [2] });
    const bytes = await xlsx({
      Leituras: [linha(), linha({ km_ini: 10.2, km_fim: 10.4 }), linha({ km_ini: "abc", km_fim: 10.6 })],
    });
    const r = await analisarCarga(PROJETO, "SNV", bytes, "x.xlsx");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const doBanco = r.problemas.find((p) => p.linha === 3);
    expect(doBanco).toMatchObject({ aba: "Leituras", linha: 3 });
    expect(doBanco?.mensagem).toMatch(/correspond/i);
    expect(r.problemas.some((p) => p.linha === 4 && /km inicial/.test(p.mensagem))).toBe(true);
  });

  it("erro do banco na conversão: recusa com frase fixa, sem o texto cru", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "relation km_referencia is broken at 0x7f" } });
    const bytes = await xlsx({ Leituras: [linha()] });
    const r = await analisarCarga(PROJETO, "SNV", bytes, "x.xlsx");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toMatch(/0x7f|km_referencia/);
  });
});

describe("gravarCarga", () => {
  it("hash diferente do esperado: recusa e não grava", async () => {
    banco();
    const bytes = await xlsx({ Leituras: [linha()] });
    const r = await gravarCarga(CAMPANHA, PROJETO, "SNV", bytes, "x.xlsx", "0".repeat(64));
    expect(r).toEqual({ ok: false, error: "O arquivo mudou depois da conferência. Confira de novo." });
    expect(gravacoes()).toHaveLength(0);
  });

  it("com problema em uma linha a análise lista e a gravação não grava", async () => {
    banco();
    const bytes = await xlsx({ Leituras: [linha(), linha({ km_ini: 10.2, km_fim: 10.4, valor: -1 })] });
    const a = await analisarCarga(PROJETO, "SNV", bytes, "x.xlsx");
    expect(a.ok && a.problemas).toHaveLength(1);
    const r = await gravarCarga(CAMPANHA, PROJETO, "SNV", bytes, "x.xlsx", a.ok ? a.hash : "");
    expect(r.ok).toBe(false);
    expect(gravacoes()).toHaveLength(0);
  });

  it("arquivo com mais de 10 MB: recusa sem chamar o banco", async () => {
    const r = await gravarCarga(CAMPANHA, PROJETO, "SNV", Buffer.alloc(10 * 1024 * 1024 + 1), "x.xlsx", "a".repeat(64));
    expect(r.ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("grava relendo o arquivo: manda a campanha, a carga e as leituras lidas do arquivo", async () => {
    banco();
    const bytes = await xlsx({ Leituras: [linha({ lat: -12.5, lon: -41.5, observacao: "Pista molhada" })] });
    const r = await gravarCarga(CAMPANHA, PROJETO, "PER", bytes, "campanha.xlsx", sha(bytes));
    expect(r).toEqual({ ok: true, cargaId: "carga-1" });
    const [[, args]] = gravacoes();
    expect(args.p_campanha).toBe(CAMPANHA);
    expect(args.p_carga).toEqual({ arquivo_nome: "campanha.xlsx", sha256: sha(bytes), formato: "padrao", referencia_km: "PER" });
    expect(args.p_leituras).toHaveLength(1);
    expect(args.p_leituras[0]).toMatchObject({
      aba: "Leituras",
      linha: 2,
      rodovia: "BR-999",
      uf: "BA",
      sentido: "crescente",
      pista: "principal",
      faixa: "1",
      km_ini: 10,
      km_fim: 10.2,
      lat: -12.5,
      lon: -41.5,
      parametro: "IRI",
      valor: 2.5,
      medido_em: "2026-03-10",
      observacao: "Pista molhada",
    });
    expect(args.p_leituras[0]).toHaveProperty("detalhe");
  });

  describe("erros do banco", () => {
    async function comErro(error: { code: string; message: string }) {
      banco({ gravar: { data: null, error } });
      const bytes = await xlsx({ Leituras: [linha()] });
      return gravarCarga(CAMPANHA, PROJETO, "SNV", bytes, "x.xlsx", sha(bytes));
    }

    it("23505: frase fixa de trecho repetido", async () => {
      expect(await comErro({ code: "23505", message: "duplicate key value violates unique constraint" })).toEqual({
        ok: false,
        error: "Este trecho já tem leitura nesta campanha. Cancele a carga anterior antes de enviar a corrigida.",
      });
    });

    it("22023: a frase do banco já traz aba e linha e vai à tela", async () => {
      const frase = "Aba Leituras, linha 7: sobrepõe outra linha da mesma carga (mesmo parâmetro, rodovia, sentido, pista e faixa).";
      expect(await comErro({ code: "22023", message: frase })).toEqual({ ok: false, error: frase });
    });

    it("42501: frase de permissão, não o texto do banco", async () => {
      const r = await comErro({ code: "42501", message: "new row violates row-level security policy for table x" });
      expect(r).toEqual({ ok: false, error: "Seu papel nesta concessão não grava carga de pavimento." });
    });

    it("P0002 e erro inesperado: frase padrão, sem o texto cru", async () => {
      for (const code of ["P0002", "XX000"]) {
        const r = await comErro({ code, message: "internal detail password=abc relation x" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error).not.toMatch(/password|relation/);
      }
    });
  });
});
