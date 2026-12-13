/**
 * Testes do GradeTableReplicates (T-40.B Phase 2a).
 *
 * Cobre:
 * - Render N CPs × M leituras
 * - Inputs editáveis com valores iniciais
 * - Cálculo de média (propaga null quando algum CP tem valor null)
 * - Modo somente-leitura
 * - onChange propaga (col, row, newValue)
 * - Severidade aplica borda
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { GradeTableReplicates } from "../GradeTableReplicates";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";

function buildCampo(overrides: Partial<Campo> = {}): Campo {
return {
name: "ms_cp_tabela",
label: "Marshall — 3 CPs × 4 leituras",
tipo: "table_replicates",
required: true,
tableConfig: {
cols: ["cp1", "cp2", "cp3"],
rows: ["estabilidade", "fluxo", "massa_ar", "massa_submersa"],
aliasPrefix: "ms",
},
...overrides,
};
}

describe("GradeTableReplicates — render", () => {
it("renderiza 4 linhas × 3 CPs + coluna média", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-table-replicates-ms_cp_tabela")).toBeDefined();
for (const row of ["estabilidade", "fluxo", "massa_ar", "massa_submersa"]) {
expect(screen.getByTestId(`grade-table-replicates-row-${row}`)).toBeDefined();
}
for (const col of ["cp1", "cp2", "cp3"]) {
for (const row of ["estabilidade", "fluxo"]) {
expect(
screen.getByTestId(`grade-table-replicates-input-${col}-${row}`)
).toBeDefined();
}
}
});

it("renderiza labels humanos (CP1, CP2, Estabilidade)", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByText("CP1")).toBeDefined();
expect(screen.getByText("CP2")).toBeDefined();
expect(screen.getByText("CP3")).toBeDefined();
expect(screen.getByText("Estabilidade (kN)")).toBeDefined();
});
});

describe("GradeTableReplicates — FE34 (Rice, 3 determinações × A/B/C/A_sss)", () => {
it("renderiza 4 linhas rotuladas e 3 colunas de determinação", () => {
render(
<GradeTableReplicates
campo={buildCampo({
name: "determinacoes",
label: "Determinações — A, B, C e A_sss (g)",
tableConfig: {
cols: ["det1", "det2", "det3"],
rows: ["A", "B", "C", "A_sss"],
aliasPrefix: "rice",
},
})}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
for (const row of ["A", "B", "C", "A_sss"]) {
expect(screen.getByTestId(`grade-table-replicates-row-${row}`)).toBeDefined();
}
expect(screen.getByText("Det. 1")).toBeDefined();
expect(screen.getByText("Det. 3")).toBeDefined();
expect(screen.getByText("A — amostra seca (g)")).toBeDefined();
expect(screen.getByText("A_sss — superfície seca (g)")).toBeDefined();
expect(screen.getByTestId("grade-table-replicates-input-det2-C")).toBeDefined();
});
});

describe("GradeTableReplicates — FE20 (Marshall, espessura e fator f — T-187)", () => {
it("rotula as linhas espessura_mm e fator_f", () => {
render(
<GradeTableReplicates
campo={buildCampo({
name: "ms_cp_tabela",
label: "Marshall — 3 CPs × 7 leituras",
tableConfig: {
cols: ["cp1", "cp2", "cp3"],
rows: ["estabilidade", "fluxo", "massa_ar", "massa_submersa", "massa_ssd", "espessura_mm", "fator_f"],
aliasPrefix: "ms",
},
})}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByText("Espessura média (mm)")).toBeDefined();
expect(screen.getByText("Fator f (Tab. A1)")).toBeDefined();
expect(screen.getByTestId("grade-table-replicates-input-cp2-fator_f")).toBeDefined();
});
});

describe("GradeTableReplicates — valores + média", () => {
it("exibe valores iniciais e calcula média = 12", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={{
values: {
cp1: { estabilidade: 12 },
cp2: { estabilidade: 12 },
cp3: { estabilidade: 12 },
},
}}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(
(screen.getByTestId("grade-table-replicates-input-cp1-estabilidade") as HTMLInputElement)
.value
).toBe("12");
expect(screen.getByTestId("grade-table-replicates-media-estabilidade").textContent).toBe(
"12.000"
);
});

it("média = 10 quando CPs têm 10, 10, 10", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={{
values: {
cp1: { estabilidade: 10 },
cp2: { estabilidade: 10 },
cp3: { estabilidade: 10 },
},
}}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-table-replicates-media-estabilidade").textContent).toBe(
"10.000"
);
});

it("média propaga '—' quando algum CP é null", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={{
values: {
cp1: { estabilidade: 12 },
cp2: { estabilidade: null },
cp3: { estabilidade: 12 },
},
}}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-table-replicates-media-estabilidade").textContent).toBe(
"—"
);
});

it("média = (12+14+10)/3 = 12", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={{
values: {
cp1: { estabilidade: 12 },
cp2: { estabilidade: 14 },
cp3: { estabilidade: 10 },
},
}}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-table-replicates-media-estabilidade").textContent).toBe(
"12.000"
);
});
});

describe("GradeTableReplicates — onChange", () => {
it("onChange propaga (col, row, newValue)", () => {
const onChange = vi.fn();
render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-replicates-input-cp2-fluxo"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "3.5" } });
expect(onChange).toHaveBeenCalledWith("cp2", "fluxo", 3.5);
});

it("onChange envia null para input vazio", () => {
const onChange = vi.fn();
render(
<GradeTableReplicates
campo={buildCampo()}
value={{
values: { cp1: { estabilidade: 12 }, cp2: {}, cp3: {} },
}}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-replicates-input-cp1-estabilidade"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "" } });
expect(onChange).toHaveBeenCalledWith("cp1", "estabilidade", null);
});

it("onChange aceita vírgula decimal", () => {
const onChange = vi.fn();
render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-replicates-input-cp1-fluxo"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "2,8" } });
expect(onChange).toHaveBeenCalledWith("cp1", "fluxo", 2.8);
});
});

describe("GradeTableReplicates — read-only + severidade", () => {
it("isReadOnly desabilita inputs", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={true}
onChange={() => {}}
/>
);
const input = screen.getByTestId(
"grade-table-replicates-input-cp1-estabilidade"
) as HTMLInputElement;
expect(input.disabled).toBe(true);
});

it("isReadOnly oculta fill handle buttons", () => {
const { container } = render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={true}
onChange={() => {}}
/>
);
expect(
container.querySelectorAll('[data-testid^="grade-table-replicates-fill-"]')
).toHaveLength(0);
});

it("severidade erro aplica borda status-block-dot", () => {
render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade="erro"
isReadOnly={false}
onChange={() => {}}
/>
);
const input = screen.getByTestId(
"grade-table-replicates-input-cp1-estabilidade"
) as HTMLInputElement;
expect(input.className).toContain("border-status-block-dot");
});
});

describe("GradeTableReplicates — fill handle (T-40.B Phase 2a)", () => {
it("renderiza 12 fill handle buttons (4 leituras × 3 CPs)", () => {
const { container } = render(
<GradeTableReplicates
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
const handles = container.querySelectorAll(
'[data-testid^="grade-table-replicates-fill-"]'
);
expect(handles).toHaveLength(12);
});

it("onFillApply copia valor origem entre CPs (horizontal copy)", () => {
const onFillApply = vi.fn();
render(
<GradeTableReplicates
campo={buildCampo()}
value={{
values: {
cp1: { estabilidade: 12 },
cp2: {},
cp3: {},
},
}}
severidade={null}
isReadOnly={false}
onChange={() => {}}
onFillApply={onFillApply}
/>
);
// Clica no fill handle de CP1+estabilidade (row 0, col 0)
const handle = screen.getByTestId(
"grade-table-replicates-fill-cp1-estabilidade"
);
fireEvent.pointerDown(handle, {
button: 0,
clientX: 100,
clientY: 100,
});
// Simula drag horizontal (2 células para direita, 56px)
act(() => {
window.dispatchEvent(
new PointerEvent("pointermove", { clientX: 156, clientY: 100 })
);
});
act(() => {
window.dispatchEvent(new PointerEvent("pointerup"));
});
expect(onFillApply).toHaveBeenCalled();
const updates = onFillApply.mock.calls[0][0];
// Copiou valor 12 de cp1 para cp2 e cp3
expect(updates).toContainEqual(["cp2", "estabilidade", 12]);
expect(updates).toContainEqual(["cp3", "estabilidade", 12]);
// Origem cp1 não está nas updates
expect(
updates.find((u: readonly (string | number)[]) => u[0] === "cp1")
).toBeUndefined();
});
});

describe("GradeTableReplicates — rowLabels do catálogo", () => {
  it("usa o rótulo legível da linha (com unidade) quando a tabela declara rowLabels", () => {
    render(
      <GradeTableReplicates
        campo={buildCampo({ tableConfig: { cols: ["cp1"], rows: ["carga_kgf", "diametro_cm"], aliasPrefix: "fc", rowLabels: { carga_kgf: "Carga de ruptura (kgf)", diametro_cm: "Diâmetro (cm)" } } })}
        value={null}
        severidade={null}
        isReadOnly={false}
        onChange={() => {}}
      />
    );
    expect(screen.getByText("Carga de ruptura (kgf)")).toBeDefined();
    expect(screen.getByText("Diâmetro (cm)")).toBeDefined();
  });
});

describe("GradeTableReplicates — T-232 FE09 (peneiras × retido/faixa)", () => {
  const campoFe09 = (): Campo => ({
    name: "pn_tabela",
    label: "Peneiramento",
    tipo: "table_replicates",
    required: true,
    tableConfig: { cols: ["retido_g", "fx_min", "fx_max"], rows: ["3_4", "200"], aliasPrefix: "pn", semMedia: true },
  });

  it("semMedia oculta a coluna Média (cabeçalho e células)", () => {
    render(<GradeTableReplicates campo={campoFe09()} value={null} severidade={null} isReadOnly={false} onChange={() => {}} />);
    expect(screen.queryByText("Média")).toBeNull();
    expect(screen.queryByTestId("grade-table-replicates-media-3_4")).toBeNull();
  });

  it("sem semMedia a Média continua aparecendo", () => {
    render(<GradeTableReplicates campo={buildCampo()} value={null} severidade={null} isReadOnly={false} onChange={() => {}} />);
    expect(screen.getByText("Média")).toBeDefined();
  });

  it("rótulos legíveis: peneira com abertura e colunas retido/faixa", () => {
    render(<GradeTableReplicates campo={campoFe09()} value={null} severidade={null} isReadOnly={false} onChange={() => {}} />);
    expect(screen.getByText(/3\/4"/)).toBeDefined();
    expect(screen.getByText(/19,1 mm/)).toBeDefined();
    expect(screen.getByText(/nº 200/)).toBeDefined();
    expect(screen.getByText("Retido acum. (g)")).toBeDefined();
    expect(screen.getByText("Faixa mín. (%)")).toBeDefined();
    expect(screen.getByText("Faixa máx. (%)")).toBeDefined();
  });

  it("edita retido de uma peneira: onChange(col, row, valor)", () => {
    const onChange = vi.fn();
    render(<GradeTableReplicates campo={campoFe09()} value={null} severidade={null} isReadOnly={false} onChange={onChange} />);
    fireEvent.change(screen.getByTestId("grade-table-replicates-input-retido_g-3_4"), { target: { value: "89,2" } });
    expect(onChange).toHaveBeenCalledWith("retido_g", "3_4", 89.2);
  });
});
