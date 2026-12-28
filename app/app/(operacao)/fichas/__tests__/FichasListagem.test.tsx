/**
 * Testes do FichasListagem (T-40.0).
 *
 * Padrão espelhado em `lotes/__tests__/LoteListagem.test.tsx`:
 *   - Mock `next/navigation.useRouter` para verificar `push()` em click.
 *   - Render com fixtures tipadas (FichaListRow[]).
 *
 * Cobre:
 *   - Estado vazio (sem rows) com mensagem apropriada.
 *   - Render de 3 rows com codigo_exibicao (T-92, texto principal), fe_code, obra, status.
 *   - Filtro de categoria (vinda da URL) filtra rows; ver o bloco "categorias".
 *   - Filtro status (SegmentedControl) filtra rows.
 *   - Click na linha → router.push(`/fichas/[id]`).
 *   - Badge status é pré-computado (badge_status do servidor).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { FichasListagem } from "../FichasListagem";
import { waitFor } from "@testing-library/react";

const devolverMock = vi.fn();
vi.mock("../actions", () => ({
  devolverFichasEmLoteAction: (...a: unknown[]) => devolverMock(...a),
}));

/**
 * Helper — clica na opção do SegmentedControl pelo valor (não pelo label).
 *
 * Os botões do SegmentedControl têm role="radio" (não "button"), então
 * `getByRole("button", {name})` não encontra. Usamos o atributo
 * `data-segmented-option="value"` que é o contrato canônico do componente.
 */
function clickSegmented(container: HTMLElement, value: string) {
  const btn = container.querySelector(
    `[data-segmented-option="${value}"]`
  ) as HTMLElement;
  if (!btn) {
    throw new Error(`opção SegmentedControl "${value}" não encontrada`);
  }
  fireEvent.click(btn);
}
import type { FichaListRow } from "@/lib/ficha/schema";

// Mock next/navigation.useRouter
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));

// ---- Fixtures ----

const ROWS: FichaListRow[] = [
  {
    id: "1",
    unique_id: "FE17-2026-000001",
    codigo_exibicao: "PCS-000001",
    fe_code: "FE17",
    familia: "ligantes",
    variante: null,
    unidade: "Lab Central",
    obra: "Obra BR-116",
    estaca_km: "423+500",
    contrato: "C001/2026",
    data_coleta: "2026-08-01",
    data_ensaio: "2026-08-02",
    status: "rascunho",
    parecer: null,
    versao: 1,
    badge_status: "rascunho",
    criado_em: "2026-08-01T10:00:00Z",
    rodovia: "BR-116",
    conformidade: "sem_status",
  },
  {
    id: "2",
    unique_id: "FE17-2026-000002",
    codigo_exibicao: "PCS-000002",
    fe_code: "FE17",
    familia: "ligantes",
    variante: null,
    unidade: "Lab Sul",
    obra: "Obra SP-150",
    estaca_km: "120+000",
    contrato: "C002/2026",
    data_coleta: "2026-08-03",
    data_ensaio: "2026-08-04",
    status: "validado",
    parecer: "aprovado",
    versao: 3,
    badge_status: "aprovado",
    criado_em: "2026-08-03T10:00:00Z",
    rodovia: "BR-116",
    conformidade: "sem_status",
  },
  {
    id: "3",
    unique_id: "FE02-2026-000003",
    codigo_exibicao: "PCS-000003",
    fe_code: "FE02",
    familia: "solos_agregados",
    variante: null,
    unidade: "Lab Geotec",
    obra: "Obra MG-040",
    estaca_km: "50+200",
    contrato: "C003/2026",
    data_coleta: "2026-07-28",
    data_ensaio: "2026-07-30",
    status: "reprovado",
    parecer: "reprovado",
    versao: 2,
    badge_status: "reprovado",
    criado_em: "2026-07-28T10:00:00Z",
    rodovia: "BR-116",
    conformidade: "sem_status",
  },
];

describe("FichasListagem", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  // ------------------------------------------------------------------------
  // Renderização básica
  // ------------------------------------------------------------------------

  it("renderiza estado vazio com mensagem default quando rows=[]", () => {
    render(<FichasListagem rows={[]} />);
    expect(
      screen.getByText(/Nenhuma ficha cadastrada/i)
    ).toBeInTheDocument();
  });

  it("mostra contagem de registros no header", () => {
    render(<FichasListagem rows={ROWS} />);
    expect(screen.getByText(/3 registros/)).toBeInTheDocument();
  });

  it("renderiza codigo_exibicao em cada row (T-92 — texto principal, não unique_id)", () => {
    render(<FichasListagem rows={ROWS} />);
    expect(screen.getByText("PCS-000001")).toBeInTheDocument();
    expect(screen.getByText("PCS-000002")).toBeInTheDocument();
    expect(screen.getByText("PCS-000003")).toBeInTheDocument();
  });

  it("unique_id vira tooltip discreto (title), não texto visível", () => {
    const { container } = render(<FichasListagem rows={ROWS} />);
    const cell = screen.getByText("PCS-000001");
    expect(cell).toHaveAttribute("title", "ref. interna: FE17-2026-000001");
    expect(container.textContent).not.toContain("FE17-2026-000001");
  });

  it("renderiza fe_code + título amigável em cada row (T-83)", () => {
    render(<FichasListagem rows={ROWS} />);
    // FE17 aparece em 2 rows; FE02 em 1 — texto inclui " — <título>" do catálogo.
    expect(screen.getAllByText(/^FE17 — /).length).toBe(2);
    expect(screen.getByText(/^FE02 — /)).toBeInTheDocument();
  });

  it("formato de data é dd/mm/aaaa", () => {
    render(<FichasListagem rows={ROWS} />);
    expect(screen.getByText("02/08/2026")).toBeInTheDocument();
    expect(screen.getByText("04/08/2026")).toBeInTheDocument();
    expect(screen.getByText("30/07/2026")).toBeInTheDocument();
  });

  it("renderiza StatusBadge com badge_status do servidor", () => {
    const { container } = render(<FichasListagem rows={ROWS} />);
    // StatusBadge renderiza <span> com data-status; checamos presença
    const badges = container.querySelectorAll("[data-status]");
    expect(badges.length).toBeGreaterThanOrEqual(3);
  });

  // ------------------------------------------------------------------------
  // Filtros (SegmentedControl)
  // ------------------------------------------------------------------------

  it("categoria Asfalto (vinda da URL) mostra só as 2 fichas de ligantes", () => {
    render(<FichasListagem rows={ROWS} categoria="asfalto" />);
    expect(screen.getByText(/2 registros/)).toBeInTheDocument();
    expect(screen.getByText("PCS-000001")).toBeInTheDocument();
    expect(screen.getByText("PCS-000002")).toBeInTheDocument();
    // FE02 some (Solos e Agregados)
    expect(screen.queryByText("PCS-000003")).not.toBeInTheDocument();
  });

  it("categoria Solos e Agregados mostra só 1 row", () => {
    render(<FichasListagem rows={ROWS} categoria="solos" />);
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
    expect(screen.getByText("PCS-000003")).toBeInTheDocument();
  });

  it("filtro por status 'validado' mostra só 1 row", () => {
    const { container } = render(<FichasListagem rows={ROWS} />);
    clickSegmented(container, "validado");
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
    expect(screen.getByText("PCS-000002")).toBeInTheDocument();
  });

  it("filtro combinado categoria + status filtra corretamente", () => {
    const { container } = render(<FichasListagem rows={ROWS} categoria="asfalto" />);
    clickSegmented(container, "rascunho");
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
    expect(screen.getByText("PCS-000001")).toBeInTheDocument();
  });

  it("mostra mensagem de empty state com filtros ativos", () => {
    const { container } = render(<FichasListagem rows={ROWS} categoria="solos" />);
    clickSegmented(container, "validado");
    expect(
      screen.getByText(/Nenhuma ficha com os filtros selecionados/i)
    ).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Navegação (click row)
  // ------------------------------------------------------------------------

  it("click na linha navega para /fichas/[id]", () => {
    render(<FichasListagem rows={ROWS} />);
    // DataTable aplica onClick na <tr>; simulamos click no texto da row
    fireEvent.click(screen.getByText("PCS-000001"));
    expect(pushMock).toHaveBeenCalledWith("/fichas/1");
  });

  // ------------------------------------------------------------------------
  // Filtros iniciais (URL searchParams)
  // ------------------------------------------------------------------------

  it("initialFilters pré-seleciona o status no mount", () => {
    render(<FichasListagem rows={ROWS} initialFilters={{ status: "validado" }} />);
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
  });
});

// ----------------------------------------------------------------------------
// Categorias (Asfalto, Concreto, Solos e Agregados) e subgrupos de asfalto
// ----------------------------------------------------------------------------
describe("FichasListagem — categorias", () => {
  const mk = (id: string, fe_code: string, familia: FichaListRow["familia"]): FichaListRow =>
    ({ ...ROWS[0], id, codigo_exibicao: `PCS-${id}`, fe_code, familia }) as FichaListRow;
  const TODAS = [
    mk("L1", "FE17", "ligantes"),
    mk("M1", "FE20", "misturas_asfalticas"),
    mk("P1", "FE21", "misturas_asfalticas"),
    mk("C1", "FE07", "concreto_portland"),
    mk("S1", "FE02", "solos_agregados"),
  ];
  const noGrupo = (container: HTMLElement, grupo: string, valor: string) =>
    container.querySelector(`[aria-label="${grupo}"] [data-segmented-option="${valor}"]`) as HTMLElement;

  beforeEach(() => pushMock.mockReset());

  it("o filtro de categoria tem Todas, Asfalto, Concreto e Solos e Agregados, e Todas é o padrão", () => {
    const { container } = render(<FichasListagem rows={TODAS} />);
    const grupo = container.querySelector('[aria-label="Filtrar por categoria"]') as HTMLElement;
    expect(Array.from(grupo.querySelectorAll("button")).map((b) => b.textContent)).toEqual([
      "Todas",
      "Asfalto",
      "Concreto",
      "Solos e Agregados",
    ]);
    expect(grupo.getAttribute("data-value")).toBe("todos");
    expect(screen.getByText(/5 registros/)).toBeInTheDocument();
    expect(container.querySelector('[aria-label="Filtrar por subgrupo"]')).toBeNull();
  });

  it("trocar a categoria atualiza a URL (a página do servidor traz os dados dela)", () => {
    const { container } = render(<FichasListagem rows={TODAS} />);
    fireEvent.click(noGrupo(container, "Filtrar por categoria", "concreto"));
    expect(pushMock).toHaveBeenCalledWith("/fichas?categoria=concreto", { scroll: false });
    fireEvent.click(noGrupo(container, "Filtrar por categoria", "todos"));
    expect(pushMock).toHaveBeenLastCalledWith("/fichas", { scroll: false });
  });

  it("Concreto mostra só a ficha de concreto, sem filtro de subgrupo", () => {
    const { container } = render(<FichasListagem rows={TODAS} categoria="concreto" />);
    expect(screen.getByText("PCS-C1")).toBeInTheDocument();
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
    expect(container.querySelector('[aria-label="Filtrar por subgrupo"]')).toBeNull();
  });

  it("a escolha de categoria fica acima das moldagens, e as moldagens acima das fichas", () => {
    const { container } = render(
      <FichasListagem rows={TODAS} categoria="concreto">
        <p data-testid="moldagens">Moldagens</p>
      </FichasListagem>
    );
    const seletor = container.querySelector('[aria-label="Filtrar por categoria"]') as HTMLElement;
    const moldagens = screen.getByTestId("moldagens");
    const fichas = screen.getByRole("heading", { name: /Fichas registradas/ });
    expect(seletor.compareDocumentPosition(moldagens) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(moldagens.compareDocumentPosition(fichas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Asfalto abre o filtro de subgrupo (Todos,Ligantes, Misturas, Pista) e filtra", () => {
    const { container } = render(<FichasListagem rows={TODAS} categoria="asfalto" />);
    const sub = container.querySelector('[aria-label="Filtrar por subgrupo"]') as HTMLElement;
    expect(Array.from(sub.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Todos", "Ligantes", "Misturas", "Pista"]);
    expect(screen.getByText(/3 registros/)).toBeInTheDocument();
    fireEvent.click(noGrupo(container, "Filtrar por subgrupo", "pista"));
    expect(screen.getByText("PCS-P1")).toBeInTheDocument();
    expect(screen.queryByText("PCS-M1")).toBeNull();
    fireEvent.click(noGrupo(container, "Filtrar por subgrupo", "misturas"));
    expect(screen.getByText("PCS-M1")).toBeInTheDocument();
    expect(screen.queryByText("PCS-P1")).toBeNull();
    fireEvent.click(noGrupo(container, "Filtrar por subgrupo", "ligantes"));
    expect(screen.getByText("PCS-L1")).toBeInTheDocument();
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
  });

  it("subgrupoInicial (de ?familia=ligantes) abre já em Ligantes", () => {
    render(<FichasListagem rows={TODAS} categoria="asfalto" subgrupoInicial="ligantes" />);
    expect(screen.getByText("PCS-L1")).toBeInTheDocument();
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
  });

  it("a coluna Categoria mostra a categoria e, em asfalto, o subgrupo", () => {
    render(<FichasListagem rows={TODAS} />);
    expect(screen.getByRole("columnheader", { name: /Categoria/ })).toBeInTheDocument();
    const tabela = within(screen.getByTestId("ficha-data-table"));
    expect(tabela.getByText("Asfalto · Ligantes")).toBeInTheDocument();
    expect(tabela.getByText("Asfalto · Misturas")).toBeInTheDocument();
    expect(tabela.getByText("Asfalto · Pista")).toBeInTheDocument();
    expect(tabela.getByText("Concreto")).toBeInTheDocument();
    expect(tabela.getByText("Solos e Agregados")).toBeInTheDocument();
  });
});

describe("FichasListagem — devolver em lote (T-234)", () => {
  const EM_ENSAIO: FichaListRow[] = [
    { ...ROWS[0], id: "a", codigo_exibicao: "PCS-00000A", status: "em_ensaio", badge_status: "em-execucao" },
    { ...ROWS[0], id: "b", codigo_exibicao: "PCS-00000B", status: "em_ensaio", badge_status: "em-execucao" },
    ROWS[1],
  ];
  const MOTIVO = "Corpo de prova fora da faixa; repetir o ensaio.";

  beforeEach(() => {
    devolverMock.mockReset();
    devolverMock.mockResolvedValue({ ok: true, devolvidas: 2, falhas: [] });
  });

  it("sem permissão de validar não mostra seleção", () => {
    render(<FichasListagem rows={EM_ENSAIO} />);
    expect(screen.queryByTestId("ficha-sel-a")).toBeNull();
  });

  it("só fichas em ensaio têm caixa de seleção", () => {
    render(<FichasListagem rows={EM_ENSAIO} podeDevolver />);
    expect(screen.getByTestId("ficha-sel-a")).toBeInTheDocument();
    expect(screen.queryByTestId("ficha-sel-2")).toBeNull();
  });

  it("marcar caixa não navega e mostra a barra com a contagem", () => {
    render(<FichasListagem rows={EM_ENSAIO} podeDevolver />);
    fireEvent.click(screen.getByTestId("ficha-sel-a"));
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("ficha-devolver-barra")).toHaveTextContent("1 ficha selecionada");
  });

  it("confirmar fica bloqueado até o motivo ter 20 caracteres", () => {
    render(<FichasListagem rows={EM_ENSAIO} podeDevolver />);
    fireEvent.click(screen.getByTestId("ficha-sel-a"));
    expect(screen.getByTestId("ficha-devolver-abrir")).toHaveTextContent(/^Devolver para correção$/);
    fireEvent.click(screen.getByTestId("ficha-devolver-abrir"));
    const confirmar = screen.getByTestId("ficha-devolver-confirmar");
    expect(confirmar).toBeDisabled();
    fireEvent.change(screen.getByTestId("ficha-devolver-motivo"), { target: { value: MOTIVO } });
    expect(confirmar).toBeEnabled();
  });

  it("envia ids marcados e motivo à action", async () => {
    render(<FichasListagem rows={EM_ENSAIO} podeDevolver />);
    fireEvent.click(screen.getByTestId("ficha-sel-a"));
    fireEvent.click(screen.getByTestId("ficha-sel-b"));
    fireEvent.click(screen.getByTestId("ficha-devolver-abrir"));
    fireEvent.change(screen.getByTestId("ficha-devolver-motivo"), { target: { value: MOTIVO } });
    fireEvent.click(screen.getByTestId("ficha-devolver-confirmar"));
    await waitFor(() => expect(devolverMock).toHaveBeenCalledTimes(1));
    const fd = devolverMock.mock.calls[0][1] as FormData;
    expect(fd.getAll("fichaIds")).toEqual(["a", "b"]);
    expect(fd.get("justificativa")).toBe(MOTIVO);
    await waitFor(() => expect(screen.getByTestId("ficha-devolver-resultado")).toHaveTextContent("2 fichas devolvidas para correção"));
  });

  it("mostra as falhas quando alguma ficha não foi devolvida", async () => {
    devolverMock.mockResolvedValue({ ok: true, devolvidas: 1, falhas: [{ fichaId: "b", error: "A ficha mudou de status." }] });
    render(<FichasListagem rows={EM_ENSAIO} podeDevolver />);
    fireEvent.click(screen.getByTestId("ficha-sel-a"));
    fireEvent.click(screen.getByTestId("ficha-sel-b"));
    fireEvent.click(screen.getByTestId("ficha-devolver-abrir"));
    fireEvent.change(screen.getByTestId("ficha-devolver-motivo"), { target: { value: MOTIVO } });
    fireEvent.click(screen.getByTestId("ficha-devolver-confirmar"));
    await waitFor(() => expect(screen.getByTestId("ficha-devolver-resultado")).toHaveTextContent("1 não devolvida"));
  });
});

// ----------------------------------------------------------------------------
// T-234 — fila de aprovação, rodovia e conformidade
// ----------------------------------------------------------------------------
describe("FichasListagem — T-234", () => {
  const mk = (id: string, over: Partial<FichaListRow>): FichaListRow => ({
    ...ROWS[0],
    id,
    codigo_exibicao: `PCS-${id}`,
    status: "em_ensaio",
    rodovia: "BR-116",
    conformidade: "sem_status",
    ...over,
  } as FichaListRow);
  const FILA = [
    mk("0001", { status: "em_ensaio", conformidade: "conforme" }),
    mk("0002", { status: "em_ensaio", conformidade: "nao_conforme", rodovia: "BR-101" }),
    mk("0003", { status: "validado", conformidade: "conforme" }),
    mk("0004", { status: "rascunho" }),
  ];

  it("mostra a fila de aprovação com a contagem de fichas em ensaio e filtra ao clicar", () => {
    const { container } = render(<FichasListagem rows={FILA} />);
    const fila = screen.getByTestId("ficha-fila-aprovacao");
    expect(fila).toHaveTextContent("Aguardando validação");
    expect(fila).toHaveTextContent("2");
    fireEvent.click(fila);
    expect(screen.getByText("PCS-0001")).toBeDefined();
    expect(screen.getByText("PCS-0002")).toBeDefined();
    expect(screen.queryByText("PCS-0003")).toBeNull();
    expect(screen.queryByText("PCS-0004")).toBeNull();
    expect(container).toBeDefined();
  });

  it("filtra por conformidade (não conforme) e mostra coluna Conformidade", () => {
    const { container } = render(<FichasListagem rows={FILA} />);
    clickSegmented(container, "nao_conforme");
    expect(screen.getByText("PCS-0002")).toBeDefined();
    expect(screen.queryByText("PCS-0001")).toBeNull();
    expect(screen.getAllByText(/Não conforme/).length).toBeGreaterThan(0);
  });

  it("filtra por rodovia (lista vem das próprias fichas)", () => {
    render(<FichasListagem rows={FILA} />);
    const sel = screen.getByLabelText("Rodovia") as HTMLSelectElement;
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(["todas", "BR-101", "BR-116"]);
    fireEvent.change(sel, { target: { value: "BR-101" } });
    expect(screen.getByText("PCS-0002")).toBeDefined();
    expect(screen.queryByText("PCS-0001")).toBeNull();
  });

  it("a fila combina com os outros filtros: em ensaio + não conforme = só a 0002", () => {
    const { container } = render(<FichasListagem rows={FILA} />);
    fireEvent.click(screen.getByTestId("ficha-fila-aprovacao"));
    clickSegmented(container, "nao_conforme");
    expect(screen.getByText("PCS-0002")).toBeDefined();
    expect(screen.queryByText("PCS-0001")).toBeNull();
  });
});
