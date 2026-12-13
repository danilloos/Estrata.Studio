import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

const abrirFichaRecebimentoAction = vi.fn();
vi.mock("../actions", () => ({
  abrirFichaRecebimentoAction: (...a: unknown[]) => abrirFichaRecebimentoAction(...a),
}));

import { UsinaEnsaiosWizard, LIGANTE_CODIGO_TO_FE } from "../UsinaEnsaiosWizard";

const USINAS = [{ id: "usina-1", nome: "Usina Demo Central" }];
const NFES = [
  {
    id: "nfe-1",
    numero: "NF-DEMO-001",
    dataChegada: "2026-08-20",
    quantidadeT: 30,
    liganteNome: "CAP 60/85 Polímero",
    liganteCodigo: "CAP-60-85-E",
  },
  {
    id: "nfe-2",
    numero: "NF-DEMO-002",
    dataChegada: "2026-08-21",
    quantidadeT: 12,
    liganteNome: "Emulsão RR-1C",
    liganteCodigo: "EMU-RR1C",
  },
];
const FE_CODES = [
  { code: "FE14", label: "Asfalto-Borracha" },
  { code: "FE15", label: "CAP Polímero 60/85" },
  { code: "FE17", label: "CAP 50/70" },
];

beforeEach(() => {
  vi.clearAllMocks();
});

function renderWizard(props: Partial<Parameters<typeof UsinaEnsaiosWizard>[0]> = {}) {
  return render(
    <UsinaEnsaiosWizard
      obraId="obra-1"
      usinas={USINAS}
      usinaSelecionada=""
      nfes={NFES}
      feCodesLigante={FE_CODES}
      {...props}
    />
  );
}

describe("sem usina cadastrada", () => {
  it("manda cadastrar pelo caminho que o menu mostra hoje (Cadastros → Usinas)", () => {
    renderWizard({ usinas: [] });
    expect(screen.getByText(/cadastre em Cadastros → Usinas/)).toBeTruthy();
    expect(screen.queryByText(/Database/)).toBeNull();
  });
});

describe("LIGANTE_CODIGO_TO_FE", () => {
  it("mapeia os códigos com FE catalogada hoje", () => {
    expect(LIGANTE_CODIGO_TO_FE["CAP-AB8"]).toBe("FE14");
    expect(LIGANTE_CODIGO_TO_FE["CAP-AB22"]).toBe("FE14");
    expect(LIGANTE_CODIGO_TO_FE["CAP-60-85-E"]).toBe("FE15");
    expect(LIGANTE_CODIGO_TO_FE["CAP-50-70"]).toBe("FE17");
  });

  it("não mapeia códigos sem FE catalogada (emulsões, AD, CAP 30/45)", () => {
    expect(LIGANTE_CODIGO_TO_FE["EMU-RR1C"]).toBeUndefined();
    expect(LIGANTE_CODIGO_TO_FE["ADP-CM30"]).toBeUndefined();
    expect(LIGANTE_CODIGO_TO_FE["CAP-30-45"]).toBeUndefined();
  });
});

describe("UsinaEnsaiosWizard", () => {
  it("trocar usina avança pro passo 2 sem esperar novo mount (achado do passe visual)", () => {
    renderWizard();
    expect(screen.getByTestId("usina-ensaios-passo-usina")).toBeTruthy();
    fireEvent.change(screen.getByTestId("usina-ensaios-select-usina"), {
      target: { value: "usina-1" },
    });
    expect(screen.getByTestId("usina-ensaios-passo-nfe")).toBeTruthy();
    expect(push).toHaveBeenCalledWith("/usina-ensaios?usina=usina-1");
  });

  it("deep-link com usina já selecionada abre direto no passo 2", () => {
    renderWizard({ usinaSelecionada: "usina-1" });
    expect(screen.getByTestId("usina-ensaios-passo-nfe")).toBeTruthy();
  });

  it("escolher NF-e com tipo mapeado pré-seleciona a FE certa", () => {
    renderWizard({ usinaSelecionada: "usina-1" });
    fireEvent.change(screen.getByTestId("usina-ensaios-select-nfe"), {
      target: { value: "nfe-1" },
    });
    expect((screen.getByTestId("usina-ensaios-select-fe") as HTMLSelectElement).value).toBe("FE15");
  });

  it("escolher NF-e sem FE mapeada (Emulsão) deixa o select vazio e avisa", () => {
    renderWizard({ usinaSelecionada: "usina-1" });
    fireEvent.change(screen.getByTestId("usina-ensaios-select-nfe"), {
      target: { value: "nfe-2" },
    });
    expect((screen.getByTestId("usina-ensaios-select-fe") as HTMLSelectElement).value).toBe("");
    expect(screen.getByText(/sem ficha catalogada/i)).toBeTruthy();
  });

  it("Revisar fica desabilitado sem NF-e e FE escolhidos", () => {
    renderWizard({ usinaSelecionada: "usina-1" });
    expect(
      (screen.getByTestId("usina-ensaios-btn-revisar") as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.change(screen.getByTestId("usina-ensaios-select-nfe"), { target: { value: "nfe-1" } });
    expect(
      (screen.getByTestId("usina-ensaios-btn-revisar") as HTMLButtonElement).disabled
    ).toBe(false);
  });

  it("fluxo completo: usina → NF-e+FE → revisar → abre ficha e redireciona", async () => {
    abrirFichaRecebimentoAction.mockResolvedValue({
      ok: true,
      fichaId: "ficha-42",
      uniqueId: "FE15-2026-000001",
    });
    renderWizard({ usinaSelecionada: "usina-1" });

    fireEvent.change(screen.getByTestId("usina-ensaios-select-nfe"), { target: { value: "nfe-1" } });
    fireEvent.click(screen.getByTestId("usina-ensaios-btn-revisar"));

    const resumo = screen.getByTestId("usina-ensaios-passo-revisar").textContent ?? "";
    expect(resumo).toContain("Usina Demo Central");
    expect(resumo).toContain("NF-DEMO-001");
    expect(resumo).toContain("FE15");

    fireEvent.click(screen.getByTestId("usina-ensaios-btn-abrir"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/fichas/ficha-42"));
    expect(abrirFichaRecebimentoAction).toHaveBeenCalledWith({
      obraId: "obra-1",
      nfeId: "nfe-1",
      feCode: "FE15",
    });
  });

  it("erro da action aparece inline, sem redirecionar", async () => {
    abrirFichaRecebimentoAction.mockResolvedValue({ ok: false, error: "NF-e não encontrada." });
    renderWizard({ usinaSelecionada: "usina-1" });
    fireEvent.change(screen.getByTestId("usina-ensaios-select-nfe"), { target: { value: "nfe-1" } });
    fireEvent.click(screen.getByTestId("usina-ensaios-btn-revisar"));
    fireEvent.click(screen.getByTestId("usina-ensaios-btn-abrir"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("NF-e não encontrada."));
    expect(push).not.toHaveBeenCalledWith(expect.stringContaining("/fichas/"));
  });
});

// ----------------------------------------------------------------------------
// nfeFixa — entrada única a partir da NF-e (unificação 2026-08-27)
// ----------------------------------------------------------------------------

describe("nfeFixa (entrada a partir de NfeDetalhe)", () => {
  const NFE_FIXA = {
    id: "nfe-1",
    numero: "NF-DEMO-001",
    dataChegada: "2026-08-20",
    quantidadeT: 30,
    liganteNome: "CAP 50/70",
    liganteCodigo: "CAP-50-70",
  };

  it("nasce direto no passo 2, sem selects de usina/NF-e, com NF travada", () => {
    renderWizard({ nfeFixa: NFE_FIXA, usinaSelecionada: "" });
    expect(screen.queryByTestId("usina-ensaios-passo-usina")).toBeNull();
    expect(screen.getByTestId("usina-ensaios-passo-nfe")).toBeInTheDocument();
    expect(screen.queryByTestId("usina-ensaios-select-nfe")).toBeNull();
    const travada = screen.getByTestId("usina-ensaios-nfe-travada");
    expect(travada).toHaveTextContent("NF-DEMO-001");
    expect(travada).toHaveTextContent("CAP 50/70");
  });

  it("já sugere a FE catalogada pro código do ligante", () => {
    renderWizard({ nfeFixa: NFE_FIXA });
    const feSelect = screen.getByTestId("usina-ensaios-select-fe") as HTMLSelectElement;
    expect(feSelect.value).toBe("FE17");
  });

  it("botão Voltar vira link pra /nfe/[id] em vez de voltar ao passo 1", () => {
    renderWizard({ nfeFixa: NFE_FIXA });
    const link = screen.getByRole("link", { name: /Voltar à NF-e/i });
    expect(link.getAttribute("href")).toBe("/nfe/nfe-1");
  });

  it("revisar não mostra a linha 'Usina' no resumo", async () => {
    renderWizard({ nfeFixa: NFE_FIXA });
    fireEvent.click(screen.getByTestId("usina-ensaios-btn-revisar"));
    const resumo = screen.getByTestId("usina-ensaios-passo-revisar").textContent ?? "";
    expect(resumo).not.toContain("Usina");
    expect(resumo).toContain("NF-DEMO-001");
  });

  it("abre a ficha só com obraId+nfeId+feCode (sem depender de usinaId)", async () => {
    abrirFichaRecebimentoAction.mockResolvedValue({ ok: true, fichaId: "ficha-77", uniqueId: null });
    renderWizard({ nfeFixa: NFE_FIXA });
    fireEvent.click(screen.getByTestId("usina-ensaios-btn-revisar"));
    fireEvent.click(screen.getByTestId("usina-ensaios-btn-abrir"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/fichas/ficha-77"));
    expect(abrirFichaRecebimentoAction).toHaveBeenCalledWith({
      obraId: "obra-1",
      nfeId: "nfe-1",
      feCode: "FE17",
    });
  });
});
