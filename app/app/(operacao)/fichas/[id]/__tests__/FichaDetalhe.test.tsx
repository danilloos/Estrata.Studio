/**
 * Testes do FichaDetalhe (T-40.0).
 *
 * Padrão espelhado em `lotes/[id]/__tests__/LoteDetalhe.test.tsx`:
 * - Mock mínimo do next/link (evita warnings de jsdom).
 * - Mock do Server Action updateFichaStatusAction (via FichaStatusActions).
 * - Fixture tipada FichaDetalheRow com `buildFicha(overrides)`.
 *
 * Cobre:
 * - Header com unique_id + fe_code chip + StatusBadge.
 * - Breadcrumb ‹ Fichas com link /fichas.
 * - Versão exibida no header.
 * - Estado terminal (descartado) mostra mensagem em vez de botões.
 * - Dados completos (obra, unidade, estaca_km, contrato, datas).
 * - jsonb vazio mostra empty state "Sem dados laboratoriais".
 * - Inconsistências renderizadas quando presentes.
 * - Vínculos (ensaio/projeto/lote) com empty state "—".
 * - Versões históricas (timeline) renderiza lista.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { FichaDetalhe } from "../FichaDetalhe";
import type {
FichaDetalheRow as FichaDetalheData,
FichaVersaoRow,
} from "@/lib/ficha/schema";

// Mock mínimo do next/link — evita warnings de jsdom.
vi.mock("next/link", () => ({
__esModule: true,
default: ({
href,
children,
className,
...rest
}: {
href: string;
children: React.ReactNode;
className?: string;
[key: string]: unknown;
}) => (
<a href={href} className={className} {...rest}>
{children}
</a>
),
}));

// Mock do Server Action updateFichaStatusAction (via FichaStatusActions).
vi.mock("../../actions", () => ({
updateFichaStatusAction: vi.fn(),
}));

// ---- Fixtures ----

function buildFicha(
overrides: Partial<FichaDetalheData> = {}
): FichaDetalheData {
return {
id: "ficha-1",
unique_id: "FE17-2026-000001",
codigo_exibicao: "PCS-000001",
fe_code: "FE17",
familia: "ligantes",
variante: null,
unidade: "Lab Central",
obra: "Obra BR-116",
rodovia: null,
pista: null,
registro_num: null,
estaca_km: "423+500",
faixa: null,
posicao: null,
hora_ensaio: null,
contrato: "001/2026",
data_coleta: "2026-08-01",
data_ensaio: "2026-08-02",
atributos: {},
resultado_bruto: {},
resultado_calc: null,
inconsistencias: null,
status: "rascunho",
parecer: null,
versao: 1,
motivo_reprovacao: null,
coletado_por: null,
ensaiado_por: null,
validado_por: null,
validado_em: null,
ensaio_id: null,
projeto_dosagem_id: null,
lote_usinagem_id: null,
nfe_id: null,
nfe_numero: null,
criado_por: null,
criado_em: "2026-08-01T10:00:00Z",
atualizado_em: "2026-08-01T10:00:00Z",
badge_status: "rascunho",
...overrides,
};
}

const VERSOES: FichaVersaoRow[] = [
{
id: "v-1",
versao: 1,
atributos: { origem: "JP" },
resultado_bruto: { valor: 65 },
resultado_calc: null,
alterado_por: "user-1",
alterado_em: "2026-08-01T10:00:00Z",
motivo: "Criação",
},
{
id: "v-2",
versao: 2,
atributos: { origem: "JP" },
resultado_bruto: { valor: 67 },
resultado_calc: null,
alterado_por: "user-2",
alterado_em: "2026-08-02T10:00:00Z",
motivo: "Reensaio",
},
];

describe("FichaDetalhe", () => {
beforeEach(() => {
vi.clearAllMocks();
});

// ------------------------------------------------------------------------
// Header + breadcrumb
// ------------------------------------------------------------------------

it("mostra codigo_exibicao no header (T-92 — unique_id vira tooltip) + chip com título da ficha (não o código) + StatusBadge", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
const heading = screen.getByRole("heading", { level: 1, name: /PCS-000001/ });
expect(heading).toBeInTheDocument();
expect(heading).toHaveAttribute("title", "ref. interna: FE17-2026-000001");
// Chip mostra o título amigável — "FE17" sozinho não diz nada ao usuário.
const chip = document.querySelector(
'[data-testid="ficha-detalhe-header"] .font-mono'
);
expect(chip?.textContent).not.toBe("FE17");
expect(chip?.getAttribute("title")).toBe("FE17");
// StatusBadge presente (data-status)
const badge = document.querySelector(
'[data-testid="ficha-detalhe-header"] [data-status]'
);
expect(badge).not.toBeNull();
});

it("renderiza breadcrumb ‹ Fichas com link /fichas", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
const link = screen.getByRole("link", { name: /Fichas/ });
expect(link).toHaveAttribute("href", "/fichas");
expect(link.querySelector("svg")).not.toBeNull(); // seta de voltar (antes o caractere ‹)
});

it("versão da ficha exibida no header (#1)", () => {
render(<FichaDetalhe ficha={buildFicha({ versao: 3 })} versoes={[]} />);
expect(screen.getByText(/#3/)).toBeInTheDocument();
});

// ------------------------------------------------------------------------
// Dados da ficha
// ------------------------------------------------------------------------

it("mostra dados completos no painel 'Dados da ficha'", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
const dados = document.querySelector('[data-testid="ficha-detalhe-dados"]');
expect(dados).not.toBeNull();
expect(dados?.textContent).toContain("PCS-000001");
expect(dados?.textContent).not.toContain("FE17-2026-000001");
expect(dados?.textContent).toContain("Lab Central");
expect(dados?.textContent).toContain("Obra BR-116");
expect(dados?.textContent).toContain("423+500");
expect(dados?.textContent).toContain("001/2026");
// Datas formatadas em dd/mm/aaaa
expect(dados?.textContent).toContain("01/08/2026");
expect(dados?.textContent).toContain("02/08/2026");
});

it("campos opcionais null NÃO renderizam (conditional render, sem '—' falso)", () => {
// FichaDetalhe usa `{ficha.rodovia && (<Field .../>)}` — quando null,
// o campo é omitido do DOM em vez de mostrar "—". Testamos que as
// testids específicas desses campos não aparecem.
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
// A seção Dados renderiza sempre (obra, unidade, estaca_km, etc.).
const dados = document.querySelector('[data-testid="ficha-detalhe-dados"]');
expect(dados).not.toBeNull();
// Campos opcionais com valor null não aparecem.
expect(dados?.textContent).not.toContain("Rodovia");
expect(dados?.textContent).not.toContain("Pista");
expect(dados?.textContent).not.toContain("Faixa");
expect(dados?.textContent).not.toContain("Posição");
expect(dados?.textContent).not.toContain("N° registro");
expect(dados?.textContent).not.toContain("Hora ensaio");
});

it("campos opcionais preenchidos renderizam normalmente", () => {
render(
<FichaDetalhe
ficha={buildFicha({
rodovia: "BR-116",
pista: "Marginal sul",
faixa: "Central",
posicao: "3ª camada",
registro_num: "REG-042",
hora_ensaio: "14:30",
})}
versoes={[]}
/>
);
const dados = document.querySelector('[data-testid="ficha-detalhe-dados"]');
expect(dados?.textContent).toContain("BR-116");
expect(dados?.textContent).toContain("Marginal sul");
expect(dados?.textContent).toContain("Central");
expect(dados?.textContent).toContain("3ª camada");
expect(dados?.textContent).toContain("REG-042");
expect(dados?.textContent).toContain("14:30");
});

// ------------------------------------------------------------------------
// Resultado (jsonb)
// ------------------------------------------------------------------------

it("jsonb vazio mostra empty state 'Sem dados laboratoriais'", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
expect(
screen.getByTestId("ficha-detalhe-resultado-empty")
).toBeInTheDocument();
expect(screen.getByText(/Sem dados laboratoriais/)).toBeInTheDocument();
});

it("atributos + resultado_bruto preenchidos renderizam dl lists", () => {
render(
<FichaDetalhe
ficha={buildFicha({
atributos: { origem: "JP", lote_fabricacao: "L42" },
resultado_bruto: { penetracao: 65 },
resultado_calc: { media: 65 },
})}
versoes={[]}
/>
);
expect(screen.getByTestId("ficha-detalhe-atributos")).toBeInTheDocument();
expect(
screen.getByTestId("ficha-detalhe-resultado-bruto")
).toBeInTheDocument();
expect(
screen.getByTestId("ficha-detalhe-resultado-calc")
).toBeInTheDocument();
// Empty state não deve aparecer
expect(
screen.queryByTestId("ficha-detalhe-resultado-empty")
).toBeNull();
});

it("inconsistências preenchidas renderizam alerta de validação", () => {
// ResultadoFicha early-returns empty state quando atributos/resultado_bruto
// são todos vazios. Precisamos popular pelo menos um para o bloco de
// inconsistências (que vive dentro de ResultadoFicha) renderizar.
render(
<FichaDetalhe
ficha={buildFicha({
atributos: { origem: "JP" },
inconsistencias: [
{
campo: "penetracao",
severidade: "atencao",
mensagem: "Valor fora da faixa esperada (60-70 dmm).",
},
],
})}
versoes={[]}
/>
);
const alerta = screen.getByTestId("ficha-detalhe-inconsistencias");
expect(alerta).toBeInTheDocument();
expect(alerta.textContent).toContain("penetracao");
expect(alerta.textContent).toContain("fora da faixa");
});

// ------------------------------------------------------------------------
// Vínculos
// ------------------------------------------------------------------------

it("vínculos com IDs null mostram '—' (sem link quebrado)", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
const vinculos = document.querySelector(
'[data-testid="ficha-detalhe-vinculos"]'
);
// 3 vínculos (ensaio, projeto, lote) — todos empty
const dashes = vinculos?.querySelectorAll("span.text-lichen");
const dashCount = Array.from(dashes ?? []).filter((s) =>
s.textContent?.includes("—")
).length;
expect(dashCount).toBeGreaterThanOrEqual(3);
});

it("ensaio_id preenchido renderiza link para /ensaios/[id]", () => {
render(
<FichaDetalhe
ficha={buildFicha({ ensaio_id: "ens-xyz" })}
versoes={[]}
/>
);
const vinculos = document.querySelector(
'[data-testid="ficha-detalhe-vinculos"]'
);
const link = vinculos?.querySelector('a[href="/ensaios/ens-xyz"]');
expect(link).not.toBeNull();
expect(link?.textContent).toContain("Ver ensaio vinculado");
});

// ------------------------------------------------------------------------
// Versões históricas (timeline)
// ------------------------------------------------------------------------

it("versoes=[] não renderiza seção de histórico", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
expect(
screen.queryByTestId("ficha-detalhe-versoes")
).toBeNull();
});

it("versoes preenchidas renderizam timeline com cada versão", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={VERSOES} />);
const secao = screen.getByTestId("ficha-detalhe-versoes");
expect(secao).toBeInTheDocument();
expect(screen.getByText("v1")).toBeInTheDocument();
expect(screen.getByText("v2")).toBeInTheDocument();
expect(secao.textContent).toContain("Reensaio");
});

// ------------------------------------------------------------------------
// Atributos data-* (contrato de integração com page/E2E)
// ------------------------------------------------------------------------

it("expõe data-ficha-id e data-ficha-status na raiz", () => {
render(
<FichaDetalhe
ficha={buildFicha({ id: "ficha-xyz", status: "validado" })}
versoes={[]}
/>
);
const root = document.querySelector('[data-testid="ficha-detalhe"]');
expect(root?.getAttribute("data-ficha-id")).toBe("ficha-xyz");
expect(root?.getAttribute("data-ficha-status")).toBe("validado");
});
});

// ------------------------------------------------------------------------
// Origem NF-e (unificação Recebimento de Carga, 2026-08-27)
// ------------------------------------------------------------------------

describe("Origem NF-e", () => {
it("ficha com nfe_id mostra link de volta pra NF-e", () => {
render(
<FichaDetalhe
ficha={buildFicha({ nfe_id: "nf-1", nfe_numero: "NF-2026-001" })}
versoes={[]}
/>
);
const link = screen.getByTestId("ficha-detalhe-nfe-origem");
expect(link).toHaveTextContent("NF-2026-001");
expect(link.getAttribute("href")).toBe("/nfe/nf-1");
});

it("ficha sem nfe_id (funil geral) não mostra o link", () => {
render(<FichaDetalhe ficha={buildFicha()} versoes={[]} />);
expect(screen.queryByTestId("ficha-detalhe-nfe-origem")).toBeNull();
});
});

describe("FichaDetalhe: pista e faixa", () => {
it("mostra o nome, não o código", () => {
render(<FichaDetalhe ficha={buildFicha({ pista: "principal", faixa: "faixa_1" })} versoes={[]} />);
expect(screen.getByText("Pista principal")).toBeTruthy();
expect(screen.getByText("Faixa 1")).toBeTruthy();
});
});
