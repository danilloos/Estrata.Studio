/**
 * S3b.3 (DECISÃO-57): FE04 escolhe a FE02 validada da obra como referência;
 * dens_seca_max_ref e umidade_otima_ref viram valores travados com a origem.
 * getSpec é mockado: a FE04 real é da S3b.2.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

type Cb = { name: string; travado?: unknown; tooltip?: string };
const gradeProps: { values?: Record<string, unknown>; spec?: { atributos: Cb[] } }[] = [];
const autoSaveOpts: { watchedValues?: { atributos: Record<string, unknown> } }[] = [];

vi.mock("../GradeFicha", () => ({
  GradeFicha: (props: { values: Record<string, unknown> }) => {
    gradeProps.push(props as never);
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
    return { status: "idle", lastSavedAt: null, lastError: null, versao: null, flush: vi.fn() };
  },
}));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({
  getSpec: () => ({
    fe_code: "FE04",
    titulo: "Compactação in situ",
    norma_principal: "DNIT 458/2025-ME",
    atributos: [
      { name: "fe02_ref_id", label: "FE02", tipo: "text", required: false },
      { name: "dens_seca_max_ref", label: "Dens", tipo: "number", required: false },
      { name: "umidade_otima_ref", label: "Umid", tipo: "number", required: false },
    ],
    resultado_bruto: [],
    formulas: [],
  }),
  calcular: () => ({}),
  validar: () => [],
  comDefaultsDeSelect: (_c: unknown, v: Record<string, unknown>) => v,
}));

import { GradeFichaPanel } from "../GradeFichaPanel";

const ficha = (atributos: Record<string, unknown> = {}, status = "rascunho") =>
  ({ id: "f1", fe_code: "FE04", variante: null, status, obra: "Obra", atributos, resultado_bruto: {} }) as unknown as FichaDetalheRow;
const OPCOES = [
  { id: "r1", codigo: "FE02-0007", densSecaMax: 1.95, umidadeOtima: 11.2 },
  { id: "r2", codigo: "FE02-0009", densSecaMax: 2.01, umidadeOtima: 9.8 },
];

describe("GradeFichaPanel — FE04 com FE02 de referência", () => {
  beforeEach(() => {
    gradeProps.length = 0;
    autoSaveOpts.length = 0;
  });

  it("seletor lista as FE02 recebidas e escolher trava os dois campos com a origem", () => {
    render(<GradeFichaPanel ficha={ficha()} fe02Opcoes={OPCOES} />);
    const sel = screen.getByRole("combobox") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.text)).toEqual(["Digitar manualmente", "FE02-0007", "FE02-0009"]);
    fireEvent.change(sel, { target: { value: "r1" } });
    const v = gradeProps.at(-1)?.values ?? {};
    expect(v.dens_seca_max_ref).toBe(1.95);
    expect(v.umidade_otima_ref).toBe(11.2);
    const atr = autoSaveOpts.at(-1)?.watchedValues?.atributos ?? {};
    expect(atr).toMatchObject({ fe02_ref_id: "r1", dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 });
    const campos = gradeProps.at(-1)?.spec?.atributos ?? [];
    for (const n of ["dens_seca_max_ref", "umidade_otima_ref"]) {
      const c = campos.find((x) => x.name === n);
      expect(c?.travado).toBe(true);
      expect(c?.tooltip).toContain("FE02 FE02-0007");
    }
    expect(campos.find((x) => x.name === "fe02_ref_id")?.travado).toBeUndefined();
  });

  it("sem FE02 escolhida os campos seguem digitados e destravados", () => {
    render(<GradeFichaPanel ficha={ficha({ dens_seca_max_ref: 1.8 })} fe02Opcoes={OPCOES} />);
    expect(gradeProps.at(-1)?.values?.dens_seca_max_ref).toBe(1.8);
    const campos = gradeProps.at(-1)?.spec?.atributos ?? [];
    expect(campos.find((x) => x.name === "dens_seca_max_ref")?.travado).toBeUndefined();
  });

  const travado = (n: string) =>
    (gradeProps.at(-1)?.spec?.atributos ?? []).find((x) => x.name === n)?.travado;

  it("FE04 já ligada: 'Digitar manualmente' destrava os dois campos e mantém o último valor (DECISÃO-58)", () => {
    render(
      <GradeFichaPanel
        ficha={ficha({ fe02_ref_id: "r1", dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 })}
        fe02Opcoes={OPCOES}
      />
    );
    expect(travado("dens_seca_max_ref")).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    expect(travado("dens_seca_max_ref")).toBeUndefined();
    expect(travado("umidade_otima_ref")).toBeUndefined();
    expect(gradeProps.at(-1)?.values).toMatchObject({ dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 });
    expect(autoSaveOpts.at(-1)?.watchedValues?.atributos.fe02_ref_id).toBeNull();
  });

  it("FE04 já ligada: escolher outra FE02 substitui os dois valores juntos", () => {
    render(
      <GradeFichaPanel
        ficha={ficha({ fe02_ref_id: "r1", dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 })}
        fe02Opcoes={OPCOES}
      />
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "r2" } });
    expect(gradeProps.at(-1)?.values).toMatchObject({ dens_seca_max_ref: 2.01, umidade_otima_ref: 9.8 });
    expect(travado("dens_seca_max_ref")).toBe(true);
  });

  it("FE02 de referência que não vale mais: avisa, solta a ligação e deixa os campos livres", () => {
    render(
      <GradeFichaPanel
        ficha={ficha({ fe02_ref_id: "morta", dens_seca_max_ref: 1.9, umidade_otima_ref: 10 })}
        fe02Opcoes={OPCOES}
        fe02RefInvalida
      />
    );
    expect(screen.getByRole("alert").textContent).toBe("A FE02 de referência não vale mais; confira os valores.");
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("");
    expect(travado("dens_seca_max_ref")).toBeUndefined();
    expect(gradeProps.at(-1)?.values).toMatchObject({ dens_seca_max_ref: 1.9, umidade_otima_ref: 10 });
  });

  it("ficha terminal não mostra o seletor", () => {
    render(<GradeFichaPanel ficha={ficha({}, "validado")} fe02Opcoes={OPCOES} />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
