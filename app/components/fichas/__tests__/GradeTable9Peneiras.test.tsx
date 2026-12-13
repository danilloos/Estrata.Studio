/**
 * Testes do GradeTable9Peneiras (T-40.B Phase 2a).
 *
 * Cobre:
 * - Render das 9 peneiras (5/8" a #200)
 * - Inputs editáveis com valores iniciais
 * - Cálculo de % passante = 100 - retida
 * - Modo somente-leitura desabilita inputs
 * - onChange propaga (row, newValue)
 * - Severidade aplica borda danger/attention
 * - Estado inicial vazio (value null/undefined)
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { GradeTable9Peneiras } from "../GradeTable9Peneiras";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { FE20_TEOR_GRANUL_MARSHALL } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";

// Helper — monta um Campo table_9peneiras válido.
function buildCampo(overrides: Partial<Campo> = {}): Campo {
return {
name: "gr_tabela",
label: "Granulometria residual",
tipo: "table_9peneiras",
required: true,
tableConfig: {
rows: ["5_8", "1_2", "3_8", "4", "10", "40", "80", "100", "200"],
aliasPrefix: "gr_peneira",
},
...overrides,
};
}

describe("GradeTable9Peneiras — render", () => {
it("renderiza 9 linhas (uma por peneira)", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
// Testid do container
expect(screen.getByTestId("grade-table-9peneiras-gr_tabela")).toBeDefined();
// Cada peneira
for (const code of ["5_8", "1_2", "3_8", "4", "10", "40", "80", "100", "200"]) {
expect(screen.getByTestId(`grade-table-9peneiras-row-${code}`)).toBeDefined();
}
});

it("renderiza label humano das peneiras (5/8, #4, #200)", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
// Labels humanizados do PENEIRA_LABELS
expect(screen.getByText('5/8"')).toBeDefined();
expect(screen.getByText("#4")).toBeDefined();
expect(screen.getByText("#200")).toBeDefined();
});
});

describe("GradeTable9Peneiras — valores", () => {
it("exibe valores iniciais de retida_acumulada", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={{ retida_acumulada: { "5_8": 5, "4": 40, "200": 95 } }}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
const input58 = screen.getByTestId(
"grade-table-9peneiras-input-5_8"
) as HTMLInputElement;
const input4 = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
expect(input58.value).toBe("5");
expect(input4.value).toBe("40");
});

it("calcula % passante = 100 - retida", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={{ retida_acumulada: { "4": 40 } }}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
// 100 - 40 = 60.0
expect(screen.getByTestId("grade-table-9peneiras-passante-4").textContent).toBe(
"60.0"
);
});

it("exibe '—' quando retida é null", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={{ retida_acumulada: { "4": null } }}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-table-9peneiras-passante-4").textContent).toBe(
"—"
);
});

it("retida ausente do mapa também vira '—'", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={{}}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-table-9peneiras-passante-4").textContent).toBe(
"—"
);
});
});

describe("GradeTable9Peneiras — onChange", () => {
it("onChange propaga (row, newValue number)", () => {
const onChange = vi.fn();
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "42" } });
expect(onChange).toHaveBeenCalledWith("4", 42);
});

it("onChange aceita vírgula decimal (parse '12,5' → 12.5)", () => {
const onChange = vi.fn();
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-10"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "12,5" } });
expect(onChange).toHaveBeenCalledWith("10", 12.5);
});

it("onChange envia null quando input vazio", () => {
const onChange = vi.fn();
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={{ retida_acumulada: { "4": 40 } }}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "" } });
expect(onChange).toHaveBeenCalledWith("4", null);
});

// T-197: texto inválido não apaga o valor em silêncio — fica no campo, marcado.
it("texto não-numérico não chama onChange e marca o campo", () => {
const onChange = vi.fn();
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={onChange}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
fireEvent.change(input, { target: { value: "abc" } });
expect(onChange).not.toHaveBeenCalled();
expect(input.getAttribute("aria-invalid")).toBe("true");
});
});

describe("GradeTable9Peneiras — read-only + severidade", () => {
it("isReadOnly desabilita inputs", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={true}
onChange={() => {}}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
expect(input.disabled).toBe(true);
});

it("isReadOnly oculta fill handle buttons", () => {
const { container } = render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={true}
onChange={() => {}}
/>
);
// Sem fill handle em modo read-only
expect(container.querySelectorAll('[data-testid^="grade-table-9peneiras-fill-"]')).toHaveLength(0);
});

it("severidade erro aplica borda status-block-dot", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade="erro"
isReadOnly={false}
onChange={() => {}}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
expect(input.className).toContain("border-status-block-dot");
});

it("severidade alerta aplica borda status-warn-dot", () => {
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade="alerta"
isReadOnly={false}
onChange={() => {}}
/>
);
const input = screen.getByTestId(
"grade-table-9peneiras-input-4"
) as HTMLInputElement;
expect(input.className).toContain("border-status-warn-dot");
});
});

describe("GradeTable9Peneiras — fill handle (T-40.B Phase 2a Princípio 9)", () => {
it("renderiza 9 fill handle buttons (um por peneira)", () => {
const { container } = render(
<GradeTable9Peneiras
campo={buildCampo()}
value={null}
severidade={null}
isReadOnly={false}
onChange={() => {}}
/>
);
const handles = container.querySelectorAll(
'[data-testid^="grade-table-9peneiras-fill-"]'
);
expect(handles).toHaveLength(9);
});

it("onFillApply copia valor origem para células destino (vertical copy)", () => {
const onFillApply = vi.fn();
render(
<GradeTable9Peneiras
campo={buildCampo()}
value={{ retida_acumulada: { "5_8": 5 } }}
severidade={null}
isReadOnly={false}
onChange={() => {}}
onFillApply={onFillApply}
/>
);
// Clica no fill handle da 1ª peneira (5_8 → index 0)
const handle = screen.getByTestId("grade-table-9peneiras-fill-5_8");
fireEvent.pointerDown(handle, {
button: 0,
clientX: 100,
clientY: 100,
});
// Simula drag vertical (2 células para baixo, 56px)
act(() => {
window.dispatchEvent(
new PointerEvent("pointermove", { clientX: 100, clientY: 156 })
);
});
// Soltar → auto-commit copy
act(() => {
window.dispatchEvent(new PointerEvent("pointerup"));
});
expect(onFillApply).toHaveBeenCalled();
const updates = onFillApply.mock.calls[0][0];
// Copiou valor 5 da peneira 5_8 para 1_2 e 3_8 (indices 1 e 2)
expect(updates).toContainEqual(["1_2", 5]);
expect(updates).toContainEqual(["3_8", 5]);
// Origem 5_8 não está nas updates (não muda)
expect(updates.find((u: readonly string[]) => u[0] === "5_8")).toBeUndefined();
});
});

describe("GradeTable9Peneiras — série DNIT 031/2024-ES Tab. 1 (FE20, T-187)", () => {
  it("renderiza os 12 rótulos da gr_tabela da FE20 (1\" a #200)", () => {
    const campo = FE20_TEOR_GRANUL_MARSHALL.resultado_bruto.find(
      (c) => c.name === "gr_tabela"
    );
    render(
      <GradeTable9Peneiras
        campo={campo!}
        value={null}
        severidade={null}
        isReadOnly={false}
        onChange={() => {}}
      />
    );
    for (const label of ['1"', '3/4"', '1/2"', '3/8"', '1/4"', "#4", "#8", "#16", "#30", "#50", "#100", "#200"]) {
      expect(screen.getByText(label)).toBeDefined();
    }
    expect(screen.getAllByTestId(/^grade-table-9peneiras-row-/)).toHaveLength(12);
  });
});
