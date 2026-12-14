import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReimportarPlanilha } from "../ReimportarPlanilha";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: refreshMock }) }));

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const fetchMock = vi.fn();

const previa = {
  fase: "previa",
  alteracoes: [
    { linha: 2, rodovia: "BR-116/BA", km: 422.5, mudancas: [{ campo: "Zona", antes: "Rural", depois: "Urbana" }] },
  ],
  erros: [{ linha: 9, mensagem: "BR-116/BA km 999+000 não existe na malha — marcos novos entram pelo KMZ." }],
  semMudanca: 5016,
  hash: "abc123",
};

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function escolherPlanilha() {
  const arquivo = new File(["xlsx"], "malha.xlsx");
  fireEvent.change(screen.getByLabelText("Planilha editada (.xlsx)"), { target: { files: [arquivo] } });
  return arquivo;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("T-169 f4 ReimportarPlanilha", () => {
  it("mostra a prévia (mudanças, erros, contagens) sem gravar", async () => {
    fetchMock.mockResolvedValueOnce(json(previa));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();

    const tela = await screen.findByTestId("reimport-previa");
    expect(tela).toHaveTextContent("1 marco(s) com alteração · 5016 sem mudança");
    expect(screen.getByTestId("reimport-mudancas")).toHaveTextContent("BR-116/BA 422+500ZonaRuralUrbana");
    expect(screen.getByTestId("reimport-erros")).toHaveTextContent("Linha 9");
    const corpo = fetchMock.mock.calls[0][1].body as FormData;
    expect(corpo.get("confirmar")).toBeNull();
  });

  it("a prévia mostra data em dd/mm/aaaa e decimal com vírgula, sem alterar texto comum", async () => {
    const formatos = {
      ...previa,
      alteracoes: [
        {
          linha: 3,
          rodovia: "BR-116/BA",
          km: 422.6,
          mudancas: [
            { campo: "Data da vistoria", antes: "2026-03-15", depois: "2026-04-01" },
            { campo: "Largura", antes: 12.5, depois: 0.075 },
            { campo: "Precisão alta", antes: 1.23456, depois: 3 },
            { campo: "Zona", antes: null, depois: "Rural" },
          ],
        },
      ],
    };
    fetchMock.mockResolvedValueOnce(json(formatos));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();

    const tabela = await screen.findByTestId("reimport-mudancas");
    expect(tabela).toHaveTextContent("Data da vistoria15/03/202601/04/2026");
    expect(tabela).toHaveTextContent("Largura12,50,075");
    expect(tabela).toHaveTextContent("Precisão alta1,234563");
    expect(tabela).toHaveTextContent("Zona(vazio)Rural");
    expect(tabela).not.toHaveTextContent("2026-03-15");
  });

  it("T-208: depois de aplicar, informa as obras renomeadas pela malha", async () => {
    fetchMock
      .mockResolvedValueOnce(json(previa))
      .mockResolvedValueOnce(json({ fase: "gravado", gravados: 1, obrasRenomeadas: 1 }));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();
    fireEvent.click(await screen.findByRole("button", { name: "Aplicar alterações em 1 marco(s)" }));
    expect(await screen.findByText("1 marco(s) atualizado(s). 1 obra renomeada.")).toBeInTheDocument();
  });

  it("T-281: depois de aplicar, mostra o aviso da hierarquia quando o servidor manda; sem aviso, sem alerta", async () => {
    fetchMock
      .mockResolvedValueOnce(json(previa))
      .mockResolvedValueOnce(json({ fase: "gravado", gravados: 1, obrasRenomeadas: 0, aviso: "aviso da hierarquia" }));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();
    fireEvent.click(await screen.findByRole("button", { name: "Aplicar alterações em 1 marco(s)" }));
    expect(await screen.findByText("1 marco(s) atualizado(s).")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("aviso da hierarquia");
  });

  it("T-281: sem aviso do servidor, nenhum alerta aparece depois de aplicar", async () => {
    fetchMock.mockResolvedValueOnce(json(previa)).mockResolvedValueOnce(json({ fase: "gravado", gravados: 1 }));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();
    fireEvent.click(await screen.findByRole("button", { name: "Aplicar alterações em 1 marco(s)" }));
    expect(await screen.findByText("1 marco(s) atualizado(s).")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("aplicar reenvia o MESMO arquivo com o hash da prévia e atualiza a página", async () => {
    fetchMock.mockResolvedValueOnce(json(previa)).mockResolvedValueOnce(json({ fase: "gravado", gravados: 1 }));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    const arquivo = escolherPlanilha();

    fireEvent.click(await screen.findByRole("button", { name: "Aplicar alterações em 1 marco(s)" }));

    expect(await screen.findByText("1 marco(s) atualizado(s).")).toBeInTheDocument();
    const corpo = fetchMock.mock.calls[1][1].body as FormData;
    expect(corpo.get("confirmar")).toBe("1");
    expect(corpo.get("hash")).toBe("abc123");
    expect(corpo.get("arquivo")).toBe(arquivo);
    expect(refreshMock).toHaveBeenCalled();
  });

  it("409 (malha mudou desde a prévia) aparece para o usuário", async () => {
    fetchMock
      .mockResolvedValueOnce(json(previa))
      .mockResolvedValueOnce(json({ error: "A malha ou a planilha mudou desde a prévia. Gere a prévia de novo." }, 409));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();
    fireEvent.click(await screen.findByRole("button", { name: /Aplicar alterações/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("mudou desde a prévia");
  });

  it("prévia sem mudança não deixa aplicar", async () => {
    fetchMock.mockResolvedValueOnce(json({ ...previa, alteracoes: [], erros: [] }));
    render(<ReimportarPlanilha projetoId={PROJETO_ID} />);
    escolherPlanilha();
    expect(await screen.findByRole("button", { name: "Aplicar alterações em 0 marco(s)" })).toBeDisabled();
  });
});
