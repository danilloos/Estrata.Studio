import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AplicacaoCampoWizard } from "../AplicacaoCampoWizard";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const createAplicacaoActionMock = vi.fn();
vi.mock("../../aplicacoes/actions", () => ({
  createAplicacaoAction: (prev: unknown, formData: FormData) =>
    createAplicacaoActionMock(prev, formData),
}));

const isOfflineMock = vi.fn();
const enqueueOfflineOpMock = vi.fn();
vi.mock("@/lib/offline/submit", () => ({
  isOffline: () => isOfflineMock(),
  isNetworkError: () => false,
  enqueueOfflineOp: (op: unknown) => enqueueOfflineOpMock(op),
}));

vi.mock("@/lib/offline/queue", () => ({
  buildAplicacaoOp: (fd: FormData) => ({ kind: "aplicacao", fd }),
  uuid: () => crypto.randomUUID(), // 0199: o envio ganha identificador gerado no aparelho
}));

vi.mock("maplibre-gl", () => ({
  default: { Map: vi.fn(() => ({ addSource: vi.fn(), addLayer: vi.fn(), getSource: vi.fn(), on: vi.fn(), remove: vi.fn() })) },
}));

const LOTES = [{ id: "550e8400-e29b-41d4-a716-446655440000", ticket: "L-2026-001", data_usinagem: "2026-07-15" }];
const USINAS = [{ id: "11111111-1111-1111-1111-111111111111", nome: "Usina Norte", cnpj: null }];

function fillStepTrecho() {
  fireEvent.change(screen.getByTestId("trecho-rodovia"), { target: { value: "BR-116" } });
  fireEvent.change(screen.getByTestId("trecho-km_inicial"), { target: { value: "100" } });
  fireEvent.change(screen.getByTestId("trecho-km_final"), { target: { value: "100.5" } });
  fireEvent.change(screen.getByTestId("trecho-latitude"), { target: { value: "-23.5" } });
  fireEvent.change(screen.getByTestId("trecho-longitude"), { target: { value: "-46.6" } });
}

function fillStepLote() {
  fireEvent.change(screen.getByTestId("wizard-data_aplicacao"), { target: { value: "2026-07-15" } });
}

function fillStepMedidas() {
  fireEvent.change(screen.getByTestId("wizard-espessura_mm"), { target: { value: "50" } });
  fireEvent.change(screen.getByTestId("wizard-area_m2"), { target: { value: "1240" } });
  fireEvent.change(screen.getByTestId("wizard-quantidade_t"), { target: { value: "62" } });
}

async function advance() {
  fireEvent.click(screen.getByTestId("wizard-avancar"));
  await waitFor(() => {});
}

describe("AplicacaoCampoWizard — período de medição (T-272 F8)", () => {
  const PA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const PB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const JUL = [
    { id: PA, mes_referencia: "2026-07-01", numero: 1, status: "aberto" },
    { id: PB, mes_referencia: "2026-07-01", numero: 2, status: "aberto" },
  ];

  beforeEach(() => {
    createAplicacaoActionMock.mockReset();
    createAplicacaoActionMock.mockResolvedValue({ ok: true, aplicacaoId: "ap-new" });
    isOfflineMock.mockReset();
    isOfflineMock.mockReturnValue(false);
  });

  it("mês com 2 períodos: o passo do lote mostra o seletor e não avança sem escolha", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} periodos={JUL} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    expect(screen.getByTestId("aplicacao-periodo_medicao_id")).toBeInTheDocument();
    await advance();
    expect(screen.getByText("Escolha o período desta aplicação.")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-step-lote")).toBeInTheDocument();
  });

  it("mês com 2 períodos: avança e envia o período escolhido", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} periodos={JUL} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    fireEvent.change(screen.getByTestId("aplicacao-periodo_medicao_id"), { target: { value: PB } });
    await advance();
    fillStepMedidas();
    await advance();
    fireEvent.click(screen.getByTestId("wizard-enviar"));
    await waitFor(() => expect(createAplicacaoActionMock).toHaveBeenCalledTimes(1));
    const fd = createAplicacaoActionMock.mock.calls[0][1] as FormData;
    expect(fd.get("periodo_medicao_id")).toBe(PB);
  });

  it("mês com 1 período: só o aviso automático", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} periodos={[JUL[0]]} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    expect(screen.queryByTestId("aplicacao-periodo_medicao_id")).toBeNull();
    expect(screen.getByTestId("aplicacao-periodo-aviso").textContent).toMatch(/\(automático\)/);
  });
});

describe("AplicacaoCampoWizard", () => {
  beforeEach(() => {
    push.mockReset();
    createAplicacaoActionMock.mockReset();
    createAplicacaoActionMock.mockResolvedValue({ ok: true, aplicacaoId: "ap-new" });
    isOfflineMock.mockReset();
    isOfflineMock.mockReturnValue(false);
    enqueueOfflineOpMock.mockReset();
    enqueueOfflineOpMock.mockResolvedValue(true);
  });

  // T-166: o nível passou a se chamar "Segmento" na UI (no banco continua
  // `trecho` — só o rótulo mudou).
  it("renderiza o passo 1 (Segmento) por padrão", () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    expect(screen.getByTestId("wizard-step-trecho")).toBeInTheDocument();
    expect(screen.getByText("Passo 1 de 4 · Segmento")).toBeInTheDocument();
  });

  it("não avança sem preencher os campos obrigatórios do passo", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    await advance();
    expect(screen.getByTestId("wizard-step-trecho")).toBeInTheDocument();
  });

  it("avança pros 4 passos quando cada um está válido", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    expect(screen.getByTestId("wizard-step-lote")).toBeInTheDocument();

    fillStepLote();
    await advance();
    expect(screen.getByTestId("wizard-step-medidas")).toBeInTheDocument();

    fillStepMedidas();
    await advance();
    expect(screen.getByTestId("wizard-step-revisar")).toBeInTheDocument();
  });

  // T-272 F8 (D1): o "Avançar" do passo 3 virava "Salvar" no mesmo nó do DOM;
  // o clique ainda em curso enviava o formulário e pulava a revisão.
  it("D1: Avançar e Salvar são botões distintos no DOM (sem reaproveitar o nó)", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    await advance();
    fillStepMedidas();
    const avancar = screen.getByTestId("wizard-avancar");
    await advance();
    const salvar = screen.getByTestId("wizard-enviar");
    expect(salvar).not.toBe(avancar);
    expect(createAplicacaoActionMock).not.toHaveBeenCalled();
  });

  it("D1: Enter num campo antes da revisão não salva a aplicação", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    await advance();
    fillStepMedidas();
    fireEvent.submit(screen.getByTestId("wizard-espessura_mm").closest("form")!);
    await waitFor(() => {});
    expect(createAplicacaoActionMock).not.toHaveBeenCalled();
  });

  it("D1: dois toques seguidos em Salvar enviam uma vez só", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    await advance();
    fillStepMedidas();
    await advance();
    const salvar = screen.getByTestId("wizard-enviar");
    fireEvent.click(salvar);
    fireEvent.submit(salvar.closest("form")!);
    await waitFor(() => expect(createAplicacaoActionMock).toHaveBeenCalled());
    expect(createAplicacaoActionMock).toHaveBeenCalledTimes(1);
  });

  it("botão Voltar retorna ao passo anterior", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    expect(screen.getByTestId("wizard-step-lote")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("wizard-voltar"));
    expect(screen.getByTestId("wizard-step-trecho")).toBeInTheDocument();
  });

  it("submit online chama createAplicacaoAction e navega pro detalhe", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    await advance();
    fillStepMedidas();
    await advance();

    fireEvent.click(screen.getByTestId("wizard-enviar"));

    await waitFor(() => expect(createAplicacaoActionMock).toHaveBeenCalledTimes(1));
    const fd = createAplicacaoActionMock.mock.calls[0][1] as FormData;
    expect(fd.get("rodovia")).toBe("BR-116");
    expect(fd.get("espessura_mm")).toBe("50");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/aplicacoes/ap-new"));
  });

  it("submit offline enfileira e mostra aviso, sem navegar", async () => {
    isOfflineMock.mockReturnValue(true);
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fillStepTrecho();
    await advance();
    fillStepLote();
    await advance();
    fillStepMedidas();
    await advance();

    fireEvent.click(screen.getByTestId("wizard-enviar"));

    await waitFor(() => expect(enqueueOfflineOpMock).toHaveBeenCalledTimes(1));
    expect(createAplicacaoActionMock).not.toHaveBeenCalled();
    expect(await screen.findByTestId("wizard-queued-offline")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("loteIdInicial pré-seleciona o lote no passo 2", async () => {
    render(
      <AplicacaoCampoWizard
        lotes={LOTES}
        usinas={USINAS}
        loteIdInicial={LOTES[0].id}
      />
    );
    fillStepTrecho();
    await advance();
    const select = screen.getByTestId("wizard-lote_id") as HTMLSelectElement;
    expect(select.value).toBe(LOTES[0].id);
  });

  it("botão GPS ausente de navigator.geolocation mostra erro", () => {
    const original = (navigator as unknown as { geolocation?: unknown }).geolocation;
    Object.defineProperty(navigator, "geolocation", { value: undefined, configurable: true });

    render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    fireEvent.click(screen.getByTestId("wizard-gps-button"));
    expect(screen.getByText(/Não foi possível obter a localização/)).toBeInTheDocument();

    Object.defineProperty(navigator, "geolocation", { value: original, configurable: true });
  });
});
