/**
 * Testes do GradeFicha (T-40.B Phase 1).
 *
 * Cobre princípios 1-7 da spec §6.5:
 * - Render básico para FE17 (1 banda CAP) e FE02 (4 bandas)
 * - Variante FE20 + b_19
 * - Toolbar formula bar (ativa para formula_output, vazia para input)
 * - Bandas colapsáveis (toggle arrow, body hide)
 * - Tipos de célula (number, text, date, select, boolean)
 * - Validation edges (borda erro/alerta)
 * - Read-only mode (status terminal desabilita inputs)
 * - Live calc (formula_output exibe valor computado)
 * - onChange propaga corretamente
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GradeFicha } from "../GradeFicha";
import type {
Campo,
FichaSpec,
Formula,
Inconsistencia,
} from "@/lib/domain/ficha_catalogo/_types";

// ----------------------------------------------------------------------------
// Specs de teste (mínimas, sem importar catálogo real)
// ----------------------------------------------------------------------------

const FE17_CAP_SIMPLES: Campo[] = [
{
name: "cap_rtfot_pa_pre",
label: "RTFOT pré",
tipo: "number",
unidade: "Pa·s",
required: true,
decimals: 2,
},
{
name: "cap_rtfot_pa_pos",
label: "RTFOT pós",
tipo: "number",
unidade: "Pa·s",
required: true,
decimals: 2,
},
];

const FE17_FORMULA: Formula = {
id: "f1",
output: "cap_idx_envelhecimento",
formula_tex: "\\frac{\\text{pré}}{\\text{pós}}",
formula_expr: "cap_rtfot_pa_pre / cap_rtfot_pa_pos",
vars: [
{ campo: "cap_rtfot_pa_pre", descricao: "RTFOT pré" },
{ campo: "cap_rtfot_pa_pos", descricao: "RTFOT pós" },
],
norma: "EN 12607-1",
};

const FE17_CAP_OUTPUT: Campo = {
name: "cap_idx_envelhecimento",
label: "Índice envelhecimento",
tipo: "formula_output",
unidade: "—",
};

const FE17_SPEC: FichaSpec = {
fe_code: "FE17",
familia: "ligantes",
titulo: "CAP 50/70 — RTFOT",
norma_principal: "EN 12607-1",
descricao_brief: "Teste spec",
regras_r: [],
atributos: [],
resultado_bruto: FE17_CAP_SIMPLES,
formulas: [FE17_FORMULA],
};

const FE17_SPEC_COMPLETO: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [...FE17_CAP_SIMPLES, FE17_CAP_OUTPUT],
};

const FE02_MULTI_BANDA: FichaSpec = {
fe_code: "FE02",
familia: "solos_agregados",
titulo: "Compactação + ISC + CBR + Expansão",
norma_principal: "DNIT 164/2013-ME",
descricao_brief: "Teste multi-banda",
regras_r: [],
atributos: [],
resultado_bruto: [
{ name: "comp_umidade_otima", label: "Umidade ótima", tipo: "number", unidade: "%" },
{ name: "comp_dens_sec_max", label: "Densidade seca máx", tipo: "number", unidade: "kg/m³" },
{ name: "isc_valor", label: "ISC", tipo: "number", unidade: "%" },
{ name: "cbr_valor", label: "CBR", tipo: "number", unidade: "%" },
{ name: "exp_expansao", label: "Expansão", tipo: "number", unidade: "%" },
],
formulas: [],
};

// ----------------------------------------------------------------------------
// Tests
// ----------------------------------------------------------------------------

describe("GradeFicha", () => {
beforeEach(() => {
vi.clearAllMocks();
});

// --- Render básico ---

it("renderiza container com data-fe-code", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const container = screen.getByTestId("grade-ficha");
expect(container.getAttribute("data-fe-code")).toBe("FE17");
expect(container.getAttribute("data-readonly")).toBe("false");
});

it("renderiza toolbar com formula bar", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-ficha-toolbar")).toBeInTheDocument();
});

it("renderiza tabela principal", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-ficha-table")).toBeInTheDocument();
});

// --- Bandas ---

it("FE17 (cap_) renderiza banda 'CAP 50/70'", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(
screen.getByTestId("grade-ficha-banda-cap-50-70")
).toBeInTheDocument();
});

it("FE02 (comp_/isc_/cbr_/exp_) renderiza 4 bandas distintas", () => {
render(
<GradeFicha
spec={FE02_MULTI_BANDA}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(
screen.getByTestId("grade-ficha-banda-compactacao")
).toBeInTheDocument();
expect(
screen.getByTestId("grade-ficha-banda-classificacao-isc")
).toBeInTheDocument();
expect(
screen.getByTestId("grade-ficha-banda-cbr")
).toBeInTheDocument();
expect(
screen.getByTestId("grade-ficha-banda-expansao")
).toBeInTheDocument();
});

it("banda colapsa ao clicar no header", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const header = screen.getByTestId("grade-ficha-banda-cap-50-70");
expect(header.getAttribute("data-collapsed")).toBe("false");
expect(
screen.getByTestId("grade-cell-cap_rtfot_pa_pre")
).toBeInTheDocument();

fireEvent.click(header);

expect(header.getAttribute("data-collapsed")).toBe("true");
expect(
screen.queryByTestId("grade-cell-cap_rtfot_pa_pre")
).toBeNull();
});

it("arrow indicador muda ▼ (expandido) → ▶ (colapsado)", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const arrow = screen.getByTestId("grade-ficha-banda-arrow-cap-50-70");
// a seta é um ícone girado: 90 graus (para baixo) expandida, 0 (para a direita) colapsada
const giro = () => arrow.querySelector("path")!.getAttribute("transform");
expect(arrow.querySelector("svg")).not.toBeNull();
expect(giro()).toContain("rotate(90 ");

fireEvent.click(screen.getByTestId("grade-ficha-banda-cap-50-70"));

expect(giro()).toContain("rotate(0 ");
});

it("contagem de campos aparece no header da banda", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const header = screen.getByTestId("grade-ficha-banda-cap-50-70");
expect(header.textContent).toMatch(/\(2\)/);
});

// --- Células por tipo ---

// T-197: texto + teclado decimal (type=number em pt-BR gravava "1.234,5" como 1,2345).
it("campo number renderiza input de texto com teclado decimal", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const input = screen.getByTestId("grade-cell-cap_rtfot_pa_pre") as HTMLInputElement;
expect(input.tagName).toBe("INPUT");
expect(input.type).toBe("text");
expect(input.inputMode).toBe("decimal");
});

it("campo text renderiza input[type=text]", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{ name: "cap_observacoes", label: "Observações", tipo: "text" },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const input = screen.getByTestId("grade-cell-cap_observacoes") as HTMLInputElement;
expect(input.type).toBe("text");
});

it("campo date renderiza input[type=date]", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{ name: "cap_data_ensaio", label: "Data", tipo: "date" },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const input = screen.getByTestId("grade-cell-cap_data_ensaio") as HTMLInputElement;
expect(input.type).toBe("date");
});

it("campo select renderiza <select> com options", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{
name: "cap_tipo",
label: "Tipo",
tipo: "select",
options: [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
],
},
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const select = screen.getByTestId("grade-cell-cap_tipo") as HTMLSelectElement;
expect(select.tagName).toBe("SELECT");
expect(select.querySelectorAll("option").length).toBe(3); // 2 + placeholder "—"
});

it("campo boolean renderiza checkbox", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{ name: "cap_aprovado", label: "Aprovado", tipo: "boolean" },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const checkbox = screen.getByTestId("grade-cell-cap_aprovado") as HTMLInputElement;
expect(checkbox.type).toBe("checkbox");
});

it("campo formula_output renderiza display read-only", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
...FE17_CAP_SIMPLES,
FE17_CAP_OUTPUT,
],
formulas: [FE17_FORMULA],
};
render(
<GradeFicha
spec={spec}
values={{ cap_idx_envelhecimento: 2.5 }}
inconsistencias={[]}
onChange={() => {}}
/>
);
const cell = screen.getByTestId("grade-cell-cap_idx_envelhecimento");
expect(cell.getAttribute("data-formula-output")).toBe("true");
expect(cell.textContent).toContain("2,5");
});

it("campo table_9peneiras renderiza GradeTable9Peneiras (T-40.B Phase 2a)", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{
name: "cap_granulometria",
label: "Granulometria",
tipo: "table_9peneiras",
tableConfig: {
rows: ["5_8", "1_2", "3_8", "4", "10", "40", "80", "100", "200"],
aliasPrefix: "gr_peneira",
},
},
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
// Sub-tabela com testid dedicado
const table = screen.getByTestId("grade-table-9peneiras-cap_granulometria");
expect(table.getAttribute("data-tipo")).toBe("table_9peneiras");
// Linha row-4 (peneira #4) presente
expect(screen.getByTestId("grade-table-9peneiras-row-4")).toBeDefined();
// Input editável para peneira #4
expect(screen.getByTestId("grade-table-9peneiras-input-4")).toBeDefined();
});

it("campo table_log_rows renderiza GradeTableLogRows (T-40.NN.6)", () => {
const spec: FichaSpec = {
...FE17_SPEC,
atributos: [],
resultado_bruto: [
{
name: "registros",
label: "Registros",
tipo: "table_log_rows",
logRowsConfig: {
colunas: [
{ name: "temp_1", label: "1ª leitura", tipo: "number" },
{ name: "temp_2", label: "2ª leitura", tipo: "number" },
{
name: "temp_media",
label: "Média",
tipo: "number",
formula_expr: "(temp_1 + temp_2) / 2",
},
],
},
},
],
formulas: [],
};
render(
<GradeFicha
spec={spec}
values={{ registros: [{ temp_1: 100, temp_2: 200 }] }}
inconsistencias={[]}
onChange={() => {}}
/>
);
const table = screen.getByTestId("grade-table-log-rows-registros");
expect(table.getAttribute("data-tipo")).toBe("table_log_rows");
// Coluna calculada usa o mesmo mecanismo de calcularLinhasLog.
expect(
screen.getByTestId("grade-table-log-rows-cell-registros-0-temp_media")
.textContent
).toBe("150");
});

it("edição de linha em table_log_rows propaga onChange com o array atualizado", () => {
const spec: FichaSpec = {
...FE17_SPEC,
atributos: [],
resultado_bruto: [
{
name: "registros",
label: "Registros",
tipo: "table_log_rows",
logRowsConfig: {
colunas: [
{ name: "temp_1", label: "1ª leitura", tipo: "number" },
],
},
},
],
formulas: [],
};
const onChange = vi.fn();
render(
<GradeFicha
spec={spec}
values={{ registros: [] }}
inconsistencias={[]}
onChange={onChange}
/>
);
fireEvent.click(screen.getByTestId("grade-table-log-rows-add-registros"));
expect(onChange).toHaveBeenCalledWith("registros", [{}]);
});

// --- Validation edges ---

it("inconsistência erro aplica borda status-block-dot", () => {
const incs: Inconsistencia[] = [
{
campo: "cap_rtfot_pa_pre",
severidade: "erro",
mensagem: "Fora da faixa 0.5-1.5",
},
];
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={incs}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre");
expect(row.getAttribute("data-severity")).toBe("erro");
const input = screen.getByTestId("grade-cell-cap_rtfot_pa_pre");
expect(input.className).toContain("border-status-block-dot");
});

it("inconsistência alerta aplica borda status-warn-dot", () => {
const incs: Inconsistencia[] = [
{
campo: "cap_rtfot_pa_pre",
severidade: "alerta",
mensagem: "Aproximando do limite",
},
];
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={incs}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre");
expect(row.getAttribute("data-severity")).toBe("alerta");
});

it("inconsistências são exibidas na coluna de validação", () => {
const incs: Inconsistencia[] = [
{
campo: "cap_rtfot_pa_pre",
severidade: "erro",
mensagem: "Fora da faixa",
},
];
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={incs}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre");
expect(row.textContent).toContain("Fora da faixa");
});

it("badge de alertas no toolbar mostra contagem", () => {
const incs: Inconsistencia[] = [
{ campo: "x", severidade: "erro", mensagem: "erro 1" },
{ campo: "y", severidade: "alerta", mensagem: "alerta 1" },
{ campo: "z", severidade: "info", mensagem: "info 1" },
];
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={incs}
onChange={() => {}}
/>
);
const badge = screen.getByTestId("grade-ficha-alerts-count");
expect(badge.textContent).toContain("3 alertas");
});

it("sem inconsistências, badge não aparece", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(screen.queryByTestId("grade-ficha-alerts-count")).toBeNull();
});

// --- Read-only mode ---

it("isReadOnly desabilita todos os inputs", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
isReadOnly={true}
/>
);
const input = screen.getByTestId("grade-cell-cap_rtfot_pa_pre") as HTMLInputElement;
expect(input.disabled).toBe(true);
});

it("isReadOnly renderiza badge 'Somente leitura'", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
isReadOnly={true}
/>
);
expect(screen.getByTestId("grade-ficha-readonly-badge")).toBeInTheDocument();
});

it("isReadOnly=true marca container com data-readonly='true'", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
isReadOnly={true}
/>
);
expect(
screen.getByTestId("grade-ficha").getAttribute("data-readonly")
).toBe("true");
});

// --- Travado (T-80) ---

const FE17_COM_TRAVADO: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
...FE17_CAP_SIMPLES,
{ name: "cap_constante_norma", label: "Constante da norma", tipo: "number", travado: true },
{
name: "cap_libera_apos_pre",
label: "Libera após pré",
tipo: "number",
travado: { ateExistir: "cap_rtfot_pa_pre" },
},
],
};

it("travado: true desabilita o input mesmo com isReadOnly=false", () => {
render(
<GradeFicha
spec={FE17_COM_TRAVADO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const input = screen.getByTestId("grade-cell-cap_constante_norma") as HTMLInputElement;
expect(input.disabled).toBe(true);
});

it("travado: true mostra o glifo de trava ao lado do rótulo", () => {
render(
<GradeFicha
spec={FE17_COM_TRAVADO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_constante_norma");
expect(row.textContent).toContain("⚿");
});

it("campo comum (não travado) não mostra o glifo de trava", () => {
render(
<GradeFicha
spec={FE17_COM_TRAVADO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre");
expect(row.textContent).not.toContain("⚿");
});

it("travado: {ateExistir} trava enquanto pré-requisito está vazio", () => {
render(
<GradeFicha
spec={FE17_COM_TRAVADO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const input = screen.getByTestId("grade-cell-cap_libera_apos_pre") as HTMLInputElement;
expect(input.disabled).toBe(true);
});

it("travado: {ateExistir} libera quando pré-requisito tem valor", () => {
render(
<GradeFicha
spec={FE17_COM_TRAVADO}
values={{ cap_rtfot_pa_pre: 12.3 }}
inconsistencias={[]}
onChange={() => {}}
/>
);
const input = screen.getByTestId("grade-cell-cap_libera_apos_pre") as HTMLInputElement;
expect(input.disabled).toBe(false);
});

// --- onChange ---

it("digitar em input chama onChange com valor numérico", () => {
const onChange = vi.fn();
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={onChange}
/>
);
const input = screen.getByTestId("grade-cell-cap_rtfot_pa_pre") as HTMLInputElement;
fireEvent.change(input, { target: { value: "12.5" } });
expect(onChange).toHaveBeenCalledWith("cap_rtfot_pa_pre", 12.5);
});

it("limpar input (string vazia) chama onChange com undefined", () => {
const onChange = vi.fn();
render(
<GradeFicha
spec={FE17_SPEC}
values={{ cap_rtfot_pa_pre: 10 }}
inconsistencias={[]}
onChange={onChange}
/>
);
const input = screen.getByTestId("grade-cell-cap_rtfot_pa_pre") as HTMLInputElement;
fireEvent.change(input, { target: { value: "" } });
expect(onChange).toHaveBeenCalledWith("cap_rtfot_pa_pre", undefined);
});

it("select change chama onChange com valor escolhido", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{
name: "cap_tipo",
label: "Tipo",
tipo: "select",
options: [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
],
},
],
};
const onChange = vi.fn();
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={onChange}
/>
);
const select = screen.getByTestId("grade-cell-cap_tipo") as HTMLSelectElement;
fireEvent.change(select, { target: { value: "b" } });
expect(onChange).toHaveBeenCalledWith("cap_tipo", "b");
});

it("checkbox change chama onChange com boolean", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{ name: "cap_aprovado", label: "Aprovado", tipo: "boolean" },
],
};
const onChange = vi.fn();
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={onChange}
/>
);
const checkbox = screen.getByTestId("grade-cell-cap_aprovado") as HTMLInputElement;
fireEvent.click(checkbox);
expect(onChange).toHaveBeenCalledWith("cap_aprovado", true);
});

// --- Formula bar (ativa cell) ---

it("toolbar exibe TeX da fórmula quando célula formula_output está ativa", () => {
render(
<GradeFicha
spec={FE17_SPEC_COMPLETO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
// Initial current = 0 (primeiro campo). Click no formula_output (índice 2).
const row = screen.getByTestId("grade-ficha-row-cap_idx_envelhecimento");
fireEvent.click(row);

const toolbar = screen.getByTestId("grade-ficha-toolbar");
// KaTeX renderiza a fórmula — pelo menos o container está presente.
expect(toolbar.textContent).toContain("Índice envelhecimento");
});

it("toolbar mostra mensagem 'Campo de entrada' quando célula ativa é input", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const toolbar = screen.getByTestId("grade-ficha-toolbar");
expect(toolbar.textContent).toMatch(/Campo de entrada/);
});

// --- Proveniência normativa (revisão 2026-08-29) ---
// A grade mostrava a fórmula mas nunca a FONTE. Numa conferência de
// auditoria isso obrigava a abrir o catálogo TS para saber de onde veio
// o critério.

it("toolbar exibe badge com a norma-fonte da fórmula ativa", () => {
render(
<GradeFicha
spec={FE17_SPEC_COMPLETO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
fireEvent.click(screen.getByTestId("grade-ficha-row-cap_idx_envelhecimento"));

const badge = screen.getByTestId("grade-ficha-formula-norma");
expect(badge).toHaveTextContent("EN 12607-1");
});

it("badge de norma some quando a célula ativa é campo de entrada", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(screen.queryByTestId("grade-ficha-formula-norma")).toBeNull();
});

it("marcador ƒ carrega fórmula + fonte no tooltip (conferência de auditoria)", () => {
render(
<GradeFicha
spec={FE17_SPEC_COMPLETO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const info = screen.getByTestId(
"grade-ficha-formula-info-cap_idx_envelhecimento"
);
const tip = info.getAttribute("title") ?? "";
expect(tip).toContain("cap_rtfot_pa_pre / cap_rtfot_pa_pos");
expect(tip).toContain("EN 12607-1");
});

// --- Required marker ---

it("campos required:true exibem asterisco vermelho", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre");
expect(row.textContent).toContain("*");
});

it("campos required:false omitem asterisco", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{ name: "cap_opcional", label: "Opcional", tipo: "text", required: false },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_opcional");
expect(row.textContent).not.toContain("*");
});

// --- Unidade ---

it("unidade aparece na coluna dedicada", () => {
render(
<GradeFicha
spec={FE17_SPEC}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre");
expect(row.textContent).toContain("Pa·s");
});

it("campo sem unidade mostra coluna vazia", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [
{ name: "cap_sem_un", label: "Sem un", tipo: "text" },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const row = screen.getByTestId("grade-ficha-row-cap_sem_un");
// Unidade vazia — apenas garante que não crasha
expect(row).toBeInTheDocument();
});

// --- Atributos (header) ---

it("atributos sem prefixo vão para banda 'Cabeçalho'", () => {
const spec: FichaSpec = {
...FE17_SPEC,
atributos: [
{ name: "material", label: "Material", tipo: "text" },
{ name: "equipamento", label: "Equipamento", tipo: "text" },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
expect(screen.getByTestId("grade-ficha-banda-cabecalho")).toBeInTheDocument();
expect(screen.getByTestId("grade-cell-material")).toBeInTheDocument();
expect(screen.getByTestId("grade-cell-equipamento")).toBeInTheDocument();
});

it("atributos aparecem ANTES das bandas (BANDA_HEADER first)", () => {
const spec: FichaSpec = {
...FE17_SPEC,
atributos: [
{ name: "material", label: "Material", tipo: "text" },
],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const table = screen.getByTestId("grade-ficha-table");
// Excluir arrow spans (também match o prefixo)
const bandas = table.querySelectorAll(
"[data-testid^='grade-ficha-banda-']:not([data-testid*='-arrow-'])"
);
// Primeiro = Cabeçalho, segundo = CAP 50/70
expect(bandas[0].getAttribute("data-testid")).toBe("grade-ficha-banda-cabecalho");
expect(bandas[1].getAttribute("data-testid")).toBe("grade-ficha-banda-cap-50-70");
});

// --- Formatadores ---

it("valores numéricos são exibidos em pt-BR no formula_output", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [FE17_CAP_OUTPUT],
formulas: [FE17_FORMULA],
};
render(
<GradeFicha
spec={spec}
values={{ cap_idx_envelhecimento: 1234.5678 }}
inconsistencias={[]}
onChange={() => {}}
/>
);
const cell = screen.getByTestId("grade-cell-cap_idx_envelhecimento");
// 1234.5678 → "1.234,5678" (pt-BR separator)
expect(cell.textContent).toContain("1.234,5");
});

it("formula_output vazio mostra em-dash", () => {
const spec: FichaSpec = {
...FE17_SPEC,
resultado_bruto: [FE17_CAP_OUTPUT],
formulas: [FE17_FORMULA],
};
render(
<GradeFicha
spec={spec}
values={{}}
inconsistencias={[]}
onChange={() => {}}
/>
);
const cell = screen.getByTestId("grade-cell-cap_idx_envelhecimento");
expect(cell.textContent).toContain("—");
});
});

// ----------------------------------------------------------------------------
// T-40.B Phase 2b — Tabs condicional + FillModeSelector + clamp keyboard
// ----------------------------------------------------------------------------

describe("GradeFicha — Phase 2b Tabs condicional", () => {
const SPEC_COM_ABAS: FichaSpec = {
...FE02_MULTI_BANDA,
atributos: [],
resultado_bruto: [
{ name: "comp_a", label: "Comp A", tipo: "number" },
{ name: "comp_b", label: "Comp B", tipo: "number" },
{ name: "cbr_x", label: "CBR X", tipo: "number" },
{ name: "cbr_y", label: "CBR Y", tipo: "number" },
],
abas: [
{
id: "compactacao",
label: "Compactação",
campos: ["comp_a", "comp_b"],
},
{
id: "isc_cbr_expansao",
label: "ISC/CBR/Expansão",
campos: ["cbr_x", "cbr_y"],
},
],
};

it("spec SEM abas mantém single-panel (data-has-tabs=false, regressão)", () => {
const { container } = render(
<GradeFicha spec={FE17_SPEC_COMPLETO} values={{}} inconsistencias={[]} onChange={() => {}} />
);
const root = container.querySelector("[data-testid='grade-ficha']") as HTMLElement;
expect(root.getAttribute("data-has-tabs")).toBe("false");
expect(container.querySelector("[data-testid='grade-ficha-tabs']")).toBeNull();
});

it("spec COM abas renderiza Tabs Radix (data-has-tabs=true)", () => {
const { container } = render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
const root = container.querySelector("[data-testid='grade-ficha']") as HTMLElement;
expect(root.getAttribute("data-has-tabs")).toBe("true");
expect(container.querySelector("[data-testid='grade-ficha-tabs']")).toBeTruthy();
});

it("Tabs List contém 1 trigger por aba", () => {
const { container } = render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
const trigger1 = container.querySelector("[data-testid='grade-ficha-tab-trigger-compactacao']");
const trigger2 = container.querySelector("[data-testid='grade-ficha-tab-trigger-isc_cbr_expansao']");
expect(trigger1).toBeTruthy();
expect(trigger2).toBeTruthy();
expect(trigger1?.textContent).toBe("Compactação");
expect(trigger2?.textContent).toBe("ISC/CBR/Expansão");
});

it("aba ativa default = primeira aba (compactacao)", () => {
const { container } = render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
const root = container.querySelector("[data-testid='grade-ficha']") as HTMLElement;
expect(root.getAttribute("data-active-tab")).toBe("compactacao");
});

// Celular (390 px): abas somam mais que a janela; a faixa rola dentro dela
// (e cada aba mantém o próprio tamanho) em vez de alargar a página.
it("faixa de abas rola dentro da janela no celular", () => {
render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
expect(screen.getByTestId("grade-ficha-tabs-list").className).toMatch(/max-lg:overflow-x-auto/);
expect(screen.getByTestId("grade-ficha-tab-trigger-compactacao").className).toMatch(/\bshrink-0\b/);
expect(screen.getByTestId("grade-ficha-tab-trigger-compactacao").className).toMatch(/whitespace-nowrap/);
});

it("renderiza apenas campos da aba ativa (compactacao)", () => {
render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
// comp_a e comp_b devem aparecer (aba compactacao ativa)
expect(screen.queryByTestId("grade-ficha-row-comp_a")).toBeTruthy();
expect(screen.queryByTestId("grade-ficha-row-comp_b")).toBeTruthy();
// cbr_x e cbr_y NÃO devem aparecer (aba isc_cbr_expansao inativa)
expect(screen.queryByTestId("grade-ficha-row-cbr_x")).toBeNull();
expect(screen.queryByTestId("grade-ficha-row-cbr_y")).toBeNull();
});

it("switch de aba filtra campos (clica em ISC/CBR/Expansão)", () => {
const { container } = render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
// Clica no trigger da aba ISC/CBR (Radix Tabs usa mouseDown com button=0)
const trigger = container.querySelector(
"[data-testid='grade-ficha-tab-trigger-isc_cbr_expansao']"
) as HTMLElement;
fireEvent.mouseDown(trigger, { button: 0 });
// Agora cbr_x/cbr_y devem aparecer, comp_a/comp_b somem
expect(screen.queryByTestId("grade-ficha-row-cbr_x")).toBeTruthy();
expect(screen.queryByTestId("grade-ficha-row-cbr_y")).toBeTruthy();
expect(screen.queryByTestId("grade-ficha-row-comp_a")).toBeNull();
expect(screen.queryByTestId("grade-ficha-row-comp_b")).toBeNull();
});

it("data-active-tab reflete aba ativa após switch", () => {
const { container } = render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
const root = container.querySelector("[data-testid='grade-ficha']") as HTMLElement;
expect(root.getAttribute("data-active-tab")).toBe("compactacao");
const trigger = container.querySelector(
"[data-testid='grade-ficha-tab-trigger-isc_cbr_expansao']"
) as HTMLElement;
fireEvent.mouseDown(trigger, { button: 0 });
expect(root.getAttribute("data-active-tab")).toBe("isc_cbr_expansao");
});

it("trigger ativa tem data-state=active, inativas data-state=inactive", () => {
const { container } = render(
<GradeFicha spec={SPEC_COM_ABAS} values={{}} inconsistencias={[]} onChange={() => {}} />
);
const t1 = container.querySelector(
"[data-testid='grade-ficha-tab-trigger-compactacao']"
) as HTMLElement;
const t2 = container.querySelector(
"[data-testid='grade-ficha-tab-trigger-isc_cbr_expansao']"
) as HTMLElement;
expect(t1.getAttribute("data-state")).toBe("active");
expect(t2.getAttribute("data-state")).toBe("inactive");
});

it("banda parcial slice por aba (campos da mesma banda divididos entre 2 abas)", () => {
// Spec onde todos os campos começam com prefixo comum mas são divididos entre abas
const spec: FichaSpec = {
...SPEC_COM_ABAS,
resultado_bruto: [
{ name: "comp_a", label: "A", tipo: "number" },
{ name: "comp_b", label: "B", tipo: "number" },
{ name: "comp_c", label: "C", tipo: "number" }, // vai para isc_cbr_expansao
],
abas: [
{
id: "compactacao",
label: "Compactação",
campos: ["comp_a", "comp_b"],
},
{
id: "isc_cbr_expansao",
label: "ISC/CBR/Expansão",
campos: ["comp_c"],
},
],
};
render(
<GradeFicha spec={spec} values={{}} inconsistencias={[]} onChange={() => {}} />
);
// Aba compactacao: deve ter comp_a, comp_b (mas não comp_c)
expect(screen.queryByTestId("grade-ficha-row-comp_a")).toBeTruthy();
expect(screen.queryByTestId("grade-ficha-row-comp_b")).toBeTruthy();
expect(screen.queryByTestId("grade-ficha-row-comp_c")).toBeNull();
});
});

describe("GradeFicha — Phase 2b FillModeSelector", () => {
it("FillModeSelector NÃO renderizado quando fillPattern undefined", () => {
render(
<GradeFicha spec={FE17_SPEC_COMPLETO} values={{}} inconsistencias={[]} onChange={() => {}} />
);
expect(screen.queryByTestId("grade-ficha-fill-mode")).toBeNull();
});

it("FillModeSelector renderizado quando fillPattern + onFillPatternChange passados", () => {
render(
<GradeFicha
spec={FE17_SPEC_COMPLETO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
fillPattern="copy"
onFillPatternChange={() => {}}
/>
);
expect(screen.queryByTestId("grade-ficha-fill-mode")).toBeTruthy();
// SegmentedControl com aria-label específico
expect(screen.getByRole("radiogroup", { name: /padrão do fill handle/i })).toBeTruthy();
});

it("clique em 'Série' propaga onFillPatternChange('series')", () => {
const onChange = vi.fn();
render(
<GradeFicha
spec={FE17_SPEC_COMPLETO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
fillPattern="copy"
onFillPatternChange={onChange}
/>
);
fireEvent.click(screen.getByText("Série"));
expect(onChange).toHaveBeenCalledWith("series");
});

it("clique em 'Copiar' propaga onFillPatternChange('copy')", () => {
const onChange = vi.fn();
render(
<GradeFicha
spec={FE17_SPEC_COMPLETO}
values={{}}
inconsistencias={[]}
onChange={() => {}}
fillPattern="series"
onFillPatternChange={onChange}
/>
);
fireEvent.click(screen.getByText("Copiar"));
expect(onChange).toHaveBeenCalledWith("copy");
});
});

// T-227 S3b (FE04): campo marcado `oculto` é dado do sistema (ex.: fe02_ref_id,
// gravado pelo seletor) e não vira célula da grade.
describe("GradeFicha — campo oculto", () => {
  it("não desenha linha para campo com oculto: true", () => {
    const spec = {
      ...FE17_SPEC,
      atributos: [...FE17_SPEC.atributos, { name: "ref_sistema", label: "Ref. sistema", tipo: "text", required: false, oculto: true } as Campo],
    };
    render(<GradeFicha spec={spec} values={{}} inconsistencias={[]} onChange={() => {}} />);
    expect(screen.queryByTestId("grade-ficha-row-ref_sistema")).toBeNull();
    expect(screen.getByTestId("grade-ficha-row-cap_rtfot_pa_pre")).toBeDefined();
  });
});
