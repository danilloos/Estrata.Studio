/**
 * GradeFichaPanel — defaults de select entram no estado (revisão final
 * T-187, SPECS §Qualidade-Formulas-R3). A célula exibe `value ?? default`;
 * sem semear o estado, recálculo e auto-save nunca viam o default.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const gradeProps: { values?: Record<string, unknown> }[] = [];
const autoSaveOpts: { watchedValues?: { atributos: Record<string, unknown> } }[] = [];
let autoSaveExtra: Record<string, unknown> = {};

vi.mock("../GradeFicha", () => ({
  GradeFicha: (props: { values: Record<string, unknown> }) => {
    gradeProps.push(props);
    return null;
  },
}));
vi.mock("../actions", () => ({ updateFichaBodyAction: vi.fn() }));
vi.mock("@/components/fichas/GradeSidebar", () => ({ GradeSidebar: () => null }));
vi.mock("@/components/fichas/GradeActionBar", () => ({ GradeActionBar: () => null }));
vi.mock("../../EquipamentosDaFicha", () => ({ EquipamentosDaFicha: () => null }));
vi.mock("@/lib/hooks/useFichaAutoSave", () => ({
  useFichaAutoSave: (opts: { watchedValues: { atributos: Record<string, unknown> } }) => {
    autoSaveOpts.push(opts);
    return { status: "idle", lastSavedAt: null, lastError: null, versao: null, flush: vi.fn(), ...autoSaveExtra };
  },
}));

import { GradeFichaPanel } from "../GradeFichaPanel";

function fichaFE20(atributos: Record<string, unknown>, resultado_bruto: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    fe_code: "FE20",
    variante: null,
    status: "rascunho",
    obra: "Obra",
    atributos,
    resultado_bruto,
  } as unknown as FichaDetalheRow;
}

describe("GradeFichaPanel — defaults de select no estado inicial", () => {
  beforeEach(() => {
    gradeProps.length = 0;
    autoSaveOpts.length = 0;
  });

  it("FE20 sem faixa/método salvos → recálculo e auto-save veem B_19 e SOXHLET", () => {
    render(<GradeFichaPanel ficha={fichaFE20({}, { tl_m14: 2000, tl_m16: 1900 })} />);
    const values = gradeProps.at(-1)?.values ?? {};
    expect(values.faixa_granulometrica).toBe("B_19");
    expect(values.metodo_teor).toBe("SOXHLET");
    // recálculo live usou o método default (SOXHLET, sem fator)
    expect(values.tl_teor_bruto).toBeCloseTo(5.0, 5);
    const watched = autoSaveOpts.at(-1)?.watchedValues?.atributos ?? {};
    expect(watched.faixa_granulometrica).toBe("B_19");
    expect(watched.metodo_teor).toBe("SOXHLET");
  });

  it("valor salvo prevalece sobre o default", () => {
    render(<GradeFichaPanel ficha={fichaFE20({ faixa_granulometrica: "C_12_5" })} />);
    expect(gradeProps.at(-1)?.values?.faixa_granulometrica).toBe("C_12_5");
  });

  it("number com default (teor_projeto) não é semeado", () => {
    render(<GradeFichaPanel ficha={fichaFE20({})} />);
    expect(gradeProps.at(-1)?.values?.teor_projeto).toBeUndefined();
  });
});

describe("GradeFichaPanel — motivo da decisão (DECISÃO-456)", () => {
  it("mostra o motivo a quem abre a ficha e o status por extenso", () => {
    const ficha = { ...fichaFE20({}), status: "reprovado", motivo_reprovacao: "Teor de ligante fora da faixa." } as FichaDetalheRow;
    render(<GradeFichaPanel ficha={ficha} />);
    const bloco = screen.getByTestId("grade-ficha-motivo");
    expect(bloco).toHaveTextContent("Motivo da reprovação");
    expect(bloco).toHaveTextContent("Teor de ligante fora da faixa.");
    expect(screen.getByTestId("grade-ficha-panel-header")).toHaveTextContent("Reprovado");
  });
  it("sem motivo não mostra o bloco", () => {
    render(<GradeFichaPanel ficha={fichaFE20({})} />);
    expect(screen.queryByTestId("grade-ficha-motivo")).toBeNull();
  });
});

describe("GradeFichaPanel — P-03 sessão expirada ao salvar", () => {
  afterEach(() => {
    autoSaveExtra = {};
  });

  it("mostra a frase em português e o link para entrar de novo", () => {
    autoSaveExtra = {
      status: "error",
      lastError: "Sua sessão expirou. Entre de novo para continuar.",
      sessaoExpirada: true,
    };
    window.history.pushState({}, "", "/fichas/f1?aba=1");
    const { getByTestId, getByRole } = render(<GradeFichaPanel ficha={fichaFE20({})} />);
    expect(getByTestId("grade-ficha-autosave-status")).toHaveTextContent(/sessão expirou/i);
    // F5: o link volta à ficha (mesmo endereço de retorno saneado do aviso geral).
    expect(getByRole("link", { name: "Entrar" })).toHaveAttribute(
      "href",
      "/login?motivo=inatividade&next=%2Ffichas%2Ff1%3Faba%3D1",
    );
  });

  it("erro comum não mostra o link", () => {
    autoSaveExtra = { status: "error", lastError: "RLS blocked", sessaoExpirada: false };
    const { queryByRole } = render(<GradeFichaPanel ficha={fichaFE20({})} />);
    expect(queryByRole("link", { name: "Entrar" })).toBeNull();
  });
});

describe("GradeFichaPanel — S3a.4 valor de projeto do traço", () => {
  beforeEach(() => {
    gradeProps.length = 0;
    autoSaveOpts.length = 0;
  });

  it("valoresProjeto vence o digitado, entra no auto-save e trava o campo com a origem", () => {
    render(
      <GradeFichaPanel
        ficha={{ ...fichaFE20({}), fe_code: "FE18", atributos: { temp_mistura_projeto_c: 100 } } as unknown as FichaDetalheRow}
        valoresProjeto={{ temp_mistura_projeto_c: 160 }}
      />
    );
    expect(gradeProps.at(-1)?.values?.temp_mistura_projeto_c).toBe(160);
    expect(autoSaveOpts.at(-1)?.watchedValues?.atributos?.temp_mistura_projeto_c).toBe(160);
    const spec = (gradeProps.at(-1) as unknown as { spec: { atributos: { name: string; travado?: unknown; tooltip?: string }[] } }).spec;
    const campo = spec.atributos.find((c) => c.name === "temp_mistura_projeto_c");
    expect(campo?.travado).toBe(true);
    expect(campo?.tooltip).toContain("do projeto de dosagem");
    // DECISÃO-53 g: a dica original do catálogo continua junto com o texto da trava.
    expect(campo?.tooltip).toContain("DNIT 031/2024-ES");
  });

  it("sem valoresProjeto o campo segue digitado e destravado", () => {
    render(
      <GradeFichaPanel
        ficha={{ ...fichaFE20({}), fe_code: "FE18", atributos: { temp_mistura_projeto_c: 100 } } as unknown as FichaDetalheRow}
      />
    );
    expect(gradeProps.at(-1)?.values?.temp_mistura_projeto_c).toBe(100);
    const spec = (gradeProps.at(-1) as unknown as { spec: { atributos: { name: string; travado?: unknown }[] } }).spec;
    expect(spec.atributos.find((c) => c.name === "temp_mistura_projeto_c")?.travado).toBeUndefined();
  });
});

describe("GradeFichaPanel — T-245 curva de projeto do traço (FE20)", () => {
  const CURVA = { retida_acumulada: { "1": 0, "4": 40, "200": 94 } };

  beforeEach(() => {
    gradeProps.length = 0;
    autoSaveOpts.length = 0;
  });

  it("brutoProjeto vence o digitado, entra no estado e trava a tabela com a origem no tooltip", () => {
    render(
      <GradeFichaPanel
        ficha={fichaFE20({}, { gr_projeto: { retida_acumulada: { "4": 10 } } })}
        brutoProjeto={{ gr_projeto: CURVA }}
      />
    );
    expect(gradeProps.at(-1)?.values?.gr_projeto).toEqual(CURVA);
    const spec = (gradeProps.at(-1) as unknown as { spec: { resultado_bruto: { name: string; travado?: unknown; tooltip?: string }[] } }).spec;
    const campo = spec.resultado_bruto.find((c) => c.name === "gr_projeto");
    expect(campo?.travado).toBe(true);
    expect(campo?.tooltip).toContain("do projeto de dosagem");
  });

  it("sem brutoProjeto a curva segue digitada e destravada", () => {
    render(<GradeFichaPanel ficha={fichaFE20({}, { gr_projeto: { retida_acumulada: { "4": 10 } } })} />);
    expect(gradeProps.at(-1)?.values?.gr_projeto).toEqual({ retida_acumulada: { "4": 10 } });
    const spec = (gradeProps.at(-1) as unknown as { spec: { resultado_bruto: { name: string; travado?: unknown }[] } }).spec;
    expect(spec.resultado_bruto.find((c) => c.name === "gr_projeto")?.travado).toBeUndefined();
  });
});
