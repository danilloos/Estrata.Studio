import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CampoConsulta } from "../CampoConsulta";
import { QrScanner } from "@/components/ui/QrScanner";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

/**
 * Testes do hub de campo (T-66).
 *
 * QrScanner: jsdom não tem BarcodeDetector/getUserMedia — valida o FALLBACK
 * (aviso de não suportado). A detecção real é exercitada em dispositivo.
 * CampoConsulta: fluxo manual completo (consulta → resumo → CTA) com a
 * action mockada (padrão do repo).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn() }),
}));
const pushMock = vi.fn();

const consultarMock = vi.fn();
vi.mock("../actions", () => ({
  consultarTicketAction: (ticket: string) => consultarMock(ticket),
}));

const LOTE = {
  id: "lote-1",
  ticket: "1024",
  data_usinagem: "2026-08-15",
  status: "liberado",
  quantidade_usinada_t: 40.5,
  dosagem: { numero: "DOS-01", tipo_ligante: "CAP 50/70" },
};

describe("QrScanner (T-66)", () => {
  it("sem BarcodeDetector (jsdom/iOS): mostra fallback orientando digitação", () => {
    render(<QrScanner onTicket={vi.fn()} />);
    expect(
      screen.getByTestId("qr-nao-suportado")
    ).toHaveTextContent(/digitação manual/i);
  });
});

describe("CampoConsulta (T-66)", () => {
  beforeEach(() => {
    consultarMock.mockReset();
    pushMock.mockReset();
  });

  it("renderiza input manual + botão consultar (fallback universal)", () => {
    render(<CampoConsulta />);
    expect(screen.getByTestId("campo-input-ticket")).toBeInTheDocument();
    expect(screen.getByTestId("campo-btn-consultar")).toBeInTheDocument();
  });

  it("ticket encontrado: resumo com dosagem + CTA registrar aplicação", async () => {
    consultarMock.mockResolvedValue({ ok: true, lote: LOTE });
    render(<CampoConsulta />);

    fireEvent.change(screen.getByTestId("campo-input-ticket"), {
      target: { value: "1024" },
    });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));

    const resumo = await screen.findByTestId("campo-lote-resumo");
    expect(resumo).toHaveTextContent("1024");
    expect(resumo).toHaveTextContent("DOS-01");
    expect(resumo).toHaveTextContent("CAP 50/70");

    fireEvent.click(screen.getByTestId("campo-btn-registrar"));
    expect(pushMock).toHaveBeenCalledWith("/campo/aplicar?loteId=lote-1");
  });

  it("ticket inexistente: mensagem orientativa (não é erro de tela)", async () => {
    consultarMock.mockResolvedValue({ ok: true, lote: null });
    render(<CampoConsulta />);

    fireEvent.change(screen.getByTestId("campo-input-ticket"), {
      target: { value: "9999" },
    });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));

    expect(await screen.findByTestId("campo-nao-encontrado")).toHaveTextContent(
      "9999"
    );
    expect(screen.queryByTestId("campo-lote-resumo")).toBeNull();
  });

  it("erro da action aparece com role=alert", async () => {
    consultarMock.mockResolvedValue({
      ok: false,
      error: "Informe o número do ticket.",
    });
    render(<CampoConsulta />);
    fireEvent.change(screen.getByTestId("campo-input-ticket"), {
      target: { value: "x" },
    });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));
    expect(await screen.findByTestId("campo-erro")).toHaveTextContent(
      "Informe o número do ticket."
    );
  });

  // QR de equipamento (2026-08-24): dispatcher — valor que casa URL do QR
  // impresso ou código EQ-XXXXXX sai do fluxo de lote e abre o wizard de
  // nova ficha. Ticket de lote segue no fluxo original.
  it("dispatcher: código EQ-XXXXXX abre wizard de nova ficha (sem consultar ticket)", async () => {
    render(<CampoConsulta />);
    fireEvent.change(screen.getByTestId("campo-input-ticket"), {
      target: { value: "EQ-000042" },
    });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));
    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/fichas/nova?codigo=EQ-000042")
    );
    expect(consultarMock).not.toHaveBeenCalled();
  });

  it("dispatcher: URL de equipamento lida do QR abre wizard com deep-link", async () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    render(<CampoConsulta />);
    fireEvent.change(screen.getByTestId("campo-input-ticket"), {
      target: { value: `https://pavicycle.app/equipamentos/${uuid}` },
    });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));
    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith(`/fichas/nova?equipamento=${uuid}`)
    );
  });
});

describe("CampoConsulta — papel leitor (T-214 D2)", () => {
  it("leitor consulta o ticket mas nao ve o botao de registrar aplicacao", async () => {
    consultarMock.mockResolvedValue({ ok: true, lote: LOTE });
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <CampoConsulta podeRegistrar={false} />
      </PodeEscreverProvider>,
    );
    fireEvent.change(screen.getByTestId("campo-input-ticket"), { target: { value: "1024" } });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));
    expect(await screen.findByTestId("campo-lote-resumo")).toBeInTheDocument();
    expect(screen.queryByTestId("campo-btn-registrar")).toBeNull();
  });
});

describe("CampoConsulta — apontador e fiscal da usina (0187)", () => {
  it("quem registra aplicação (podeRegistrar) vê o botão mesmo sem poder escrever em geral", async () => {
    consultarMock.mockResolvedValue({ ok: true, lote: LOTE });
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <CampoConsulta podeRegistrar />
      </PodeEscreverProvider>,
    );
    fireEvent.change(screen.getByTestId("campo-input-ticket"), { target: { value: "1024" } });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));
    expect(await screen.findByTestId("campo-lote-resumo")).toBeInTheDocument();
    expect(screen.getByTestId("campo-btn-registrar")).toBeInTheDocument();
  });
});

describe("CampoConsulta — botão 'Ver lote' (guarda de /lotes)", () => {
  async function consultarLote(ui: React.ReactElement) {
    consultarMock.mockResolvedValue({ ok: true, lote: LOTE });
    render(ui);
    fireEvent.change(screen.getByTestId("campo-input-ticket"), { target: { value: "1024" } });
    fireEvent.click(screen.getByTestId("campo-btn-consultar"));
    await screen.findByTestId("campo-lote-resumo");
  }

  it("quem abre /lotes vê o botão 'Ver lote', com o endereço do lote", async () => {
    await consultarLote(<CampoConsulta podeVerLote />);
    expect(screen.getByRole("link", { name: "Ver lote" })).toHaveAttribute("href", "/lotes/lote-1");
  });

  it("quem /lotes barra (apontador): sem 'Ver lote'; registrar aplicação continua", async () => {
    await consultarLote(<CampoConsulta podeVerLote={false} />);
    expect(screen.queryByRole("link", { name: "Ver lote" })).toBeNull();
    expect(screen.getByTestId("campo-btn-registrar")).toBeInTheDocument();
  });
});

describe("CampoConsulta — celular", () => {
  // 390 px: sem min-w-0 o campo não encolhe abaixo da largura própria e
  // empurra o botão para fora da janela (rolagem horizontal da página).
  it("o campo do ticket pode encolher ao lado do botão (min-w-0)", () => {
    render(<CampoConsulta />);
    expect(screen.getByTestId("campo-input-ticket").className).toMatch(/\bmin-w-0\b/);
  });
});
