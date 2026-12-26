import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// 0227 (M1): o laboratório preenche a ficha com as mesmas regras do escritório (limite da obra, valores travados
// do traço, ensaios habilitados da obra), lendo só as visões mínimas da concessão dele.
const soLab = vi.hoisted(() => ({ valor: true }));
vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn(),
  ehSoLaboratorio: async () => soLab.valor,
}));

const lidas: string[] = [];
const dados: Record<string, unknown[]> = {};
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      lidas.push(tabela);
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        is: () => b,
        order: () => b,
        maybeSingle: () => Promise.resolve({ data: (dados[tabela] ?? [])[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: dados[tabela] ?? [], error: null }).then(res),
      };
      return b;
    },
  }),
}));

import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import { getLimitesFichaFlatValues } from "@/lib/limite_aceite/ficha_gates";
import { listFeCodesHabilitadas } from "@/lib/fe_habilitada/queries";
import { valoresDeProjeto, brutoDeProjeto } from "@/lib/ficha/valores_projeto";

const OBRA = "00000000-0000-0000-0000-00000000a100";
const TRACO = "00000000-0000-0000-0000-0000000d0a05";

beforeEach(() => {
  soLab.valor = true;
  lidas.length = 0;
  for (const k of Object.keys(dados)) delete dados[k];
});

describe("laboratório: limite de aceite da obra no cálculo da ficha", () => {
  beforeEach(() => {
    dados.vw_laboratorio_limite_aceite = [
      { obra_id: OBRA, tipo: "dui_rrt", valores: { rrt_min_percent: 80 } },
      { obra_id: null, tipo: "dui_rrt", valores: { rrt_min_percent: 75 } },
    ];
    dados.limite_aceite = [];
  });

  it("lê da visão do laboratório e aplica o limite da obra (80), não a norma (70)", async () => {
    const v = await getLimiteEfetivo(OBRA, "dui_rrt");
    expect(v).toEqual({ rrt_min_percent: 80 });
    expect(lidas).toContain("vw_laboratorio_limite_aceite");
    expect(lidas).not.toContain("limite_aceite");
  });

  it("o cálculo da FE19 recebe lim_dui_rrt_min da obra", async () => {
    const lims = await getLimitesFichaFlatValues("FE19", OBRA);
    expect(lims.lim_dui_rrt_min).toBe(80);
  });

  it("outros papéis seguem lendo a tabela limite_aceite", async () => {
    soLab.valor = false;
    dados.limite_aceite = [{ obra_id: OBRA, tipo: "dui_rrt", valores: { rrt_min_percent: 85 } }];
    const v = await getLimiteEfetivo(OBRA, "dui_rrt");
    expect(v).toEqual({ rrt_min_percent: 85 });
    expect(lidas).toContain("limite_aceite");
    expect(lidas).not.toContain("vw_laboratorio_limite_aceite");
  });
});

describe("laboratório: ensaios habilitados da obra", () => {
  it("lê da visão e respeita a FE desligada na obra", async () => {
    dados.vw_laboratorio_fe_habilitada = [{ obra_id: OBRA, fe_code: "FE20", habilitada: false }];
    const codes = await listFeCodesHabilitadas(OBRA);
    expect(codes).not.toContain("FE20");
    expect(lidas).toContain("vw_laboratorio_fe_habilitada");
    expect(lidas).not.toContain("fe_habilitada");
  });
});

describe("laboratório: valores do traço da ficha", () => {
  it("temperatura de projeto vem da visão do traço", async () => {
    dados.vw_laboratorio_projeto_dosagem = [{ id: TRACO, temperatura_alvo: 155 }];
    const v = await valoresDeProjeto("FE18", TRACO);
    expect(v).toEqual({ temp_mistura_projeto_c: 155 });
    expect(lidas).toContain("vw_laboratorio_projeto_dosagem");
    expect(lidas).not.toContain("projeto_dosagem");
  });

  it("curva do traço vem da visão da curva", async () => {
    dados.vw_laboratorio_projeto_dosagem_curva = [];
    await brutoDeProjeto("FE20", TRACO);
    expect(lidas).toContain("vw_laboratorio_projeto_dosagem_curva");
    expect(lidas).not.toContain("projeto_dosagem_curva");
  });
});
