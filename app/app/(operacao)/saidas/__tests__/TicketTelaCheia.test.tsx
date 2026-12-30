import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const h = vi.hoisted(() => ({ resolver: vi.fn() }));
vi.mock("@/lib/carga/actions", () => ({
  cancelarSaidaAction: vi.fn(), destinoRetidaAction: vi.fn(), encerrarRetencaoAction: vi.fn(), resolverConferenciaAction: h.resolver,
}));
vi.mock("@/lib/caminhao/reduzirFoto", () => ({ reduzirFoto: async (f: File) => f }));

import { TicketTelaCheia } from "../TicketTelaCheia";
import type { SaidaDetalhe } from "@/lib/carga/queries";
import type { SaidaRow } from "@/lib/carga/schema";

const SAIDA: SaidaRow = {
  id: "s1", codigo: "2345-678X", status: "emitida", dataHora: "2026-12-01T13:00:00Z", placa: "ABC1D23", pesoT: 18,
  temperaturaC: 160, ticketBalanca: "TK", obraId: "o1", obraNome: "Obra 1", rodovia: "BR-116", km: 412.3,
  sentido: "norte", faixa: "faixa_a", termometroId: "t1", kmForaTrecho: false, pesoAcimaCapacidade: false,
  empreiteiraNaoHabilitada: false, temperaturaMinC: 155, temperaturaMaxC: 165, retencaoDestino: null, retencaoEncerrada: false,
  localizacao: "conforme", localizacaoImprecisa: false,
  origem: "online", conferenciaStatus: null, conferenciaMotivos: [], fotosPendentes: false,
};
const detalhe = (
  s: Partial<SaidaRow> = {},
  motorista: SaidaDetalhe["motorista"] = { nome: "Zé", whatsapp: "5571999998888" },
  extra: Partial<SaidaDetalhe> = {}
): SaidaDetalhe => {
  const saida = { ...SAIDA, ...s };
  return {
    saida, usinaId: "u1", motorista,
    fotoTermometroUrl: "https://r2/termometro.jpg?sig",
    fotoDestinoUrl: saida.retencaoDestino ? "https://r2/destino.jpg?sig" : null,
    fotoCaminhaoUrl: null,
    gps: null,
    anonimizadaEm: null,
    ticket: {
      codigo: saida.codigo, status: saida.status, dataHora: saida.dataHora, placa: saida.placa, pesoT: 18, temperaturaC: 160,
      ticketBalanca: "TK", lote: "L", usina: "U", traco: "D", cliente: "C", obra: "Obra 1", rodovia: "BR-116", km: 412.3,
      sentido: "norte", faixa: "faixa_a", retencaoDestino: saida.retencaoDestino, retencaoEncerrada: saida.retencaoEncerrada,
      localizacao: saida.localizacao, localizacaoImprecisa: saida.localizacaoImprecisa, fotosPendentes: saida.fotosPendentes,
    },
    ...extra,
  };
};
const URL_T = "https://x/c/2345-678X?destino=BR-116-km-412.300";

beforeEach(() => vi.clearAllMocks());

describe("TicketTelaCheia — 4b", () => {
  it("mostra a foto ESTAMPADA do caminhão e, para quem vê a saída, a coordenada, a precisão e a distância", () => {
    render(<TicketTelaCheia
      detalhe={detalhe({ localizacao: "fora", localizacaoImprecisa: false }, undefined, {
        fotoCaminhaoUrl: "https://r2/caminhao-estampa.jpg?sig",
        gps: { lat: -12.961, lng: -38.5, precisaoM: 10, distanciaM: 995.7 },
      })}
      url={URL_T} voltar="/saidas" podeRegistrar podeEncerrar={false} />);
    expect(screen.getByAltText(/foto do caminhão com a estampa/i)).toHaveAttribute("src", "https://r2/caminhao-estampa.jpg?sig");
    const loc = screen.getByTestId("saida-localizacao");
    expect(loc).toHaveTextContent("-12.961000, -38.500000");
    expect(loc).toHaveTextContent("±10 m");
    expect(loc).toHaveTextContent(/996 m da usina/);
    expect(screen.getByTestId("selos-localizacao")).toHaveTextContent("Inconformidade de localização");
  });

  it("sem GPS: diz 'sem localização' no detalhe", () => {
    render(<TicketTelaCheia detalhe={detalhe({ localizacao: "sem_gps" })} url={URL_T} voltar="/saidas" podeRegistrar podeEncerrar={false} />);
    expect(screen.getByTestId("saida-localizacao")).toHaveTextContent(/sem localização/i);
  });

  it("localização apagada pelo prazo de guarda: diz quando, e não que faltou o celular", () => {
    render(<TicketTelaCheia detalhe={detalhe({}, null, { anonimizadaEm: "2026-12-30T12:00:00Z" })} url={URL_T} voltar="/saidas" podeRegistrar podeEncerrar={false} />);
    expect(screen.getByTestId("saida-localizacao")).toHaveTextContent("Apagada em 30/12/2026 pelo prazo de guarda");
    expect(screen.getByTestId("saida-localizacao")).not.toHaveTextContent(/sem localização/i);
  });
});

describe("TicketTelaCheia", () => {
  it("Enviar ao motorista abre wa.me com o número e o link do ticket (sem API)", () => {
    render(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/saidas" podeRegistrar podeEncerrar={false} />);
    const a = screen.getByRole("link", { name: /enviar ao motorista/i });
    expect(a.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5571999998888\?text=/);
    expect(decodeURIComponent(a.getAttribute("href")!)).toContain(URL_T);
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("sem motorista visível (RLS) não há botão de envio", () => {
    render(<TicketTelaCheia detalhe={detalhe({}, null)} url={URL_T} voltar="/saidas" podeRegistrar podeEncerrar={false} />);
    expect(screen.queryByRole("link", { name: /enviar ao motorista/i })).toBeNull();
  });

  it("Compartilhar sem Web Share API copia o link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share: undefined, clipboard: { writeText } });
    render(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/saidas" podeRegistrar podeEncerrar={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Compartilhar" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(URL_T));
    expect(await screen.findByText("Link copiado.")).toBeInTheDocument();
  });

  it("emitida: cancelar só para quem registra; retida: destino e, depois, encerrar (gestor)", () => {
    const { rerender } = render(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/s" podeRegistrar={false} podeEncerrar={false} />);
    expect(screen.queryByRole("button", { name: /cancelar saída/i })).toBeNull();
    rerender(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/s" podeRegistrar podeEncerrar={false} />);
    expect(screen.getByRole("button", { name: /cancelar saída/i })).toBeInTheDocument();
    rerender(<TicketTelaCheia detalhe={detalhe({ status: "retida" })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.queryByRole("button", { name: /cancelar saída/i })).toBeNull();
    expect(screen.getByRole("button", { name: /retorno à usina/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /encerrar retenção/i })).toBeNull();
    rerender(<TicketTelaCheia detalhe={detalhe({ status: "retida", retencaoDestino: "retorno_usina" })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.getByRole("button", { name: /encerrar retenção/i })).toBeInTheDocument();
  });

  it("mostra a foto da leitura do termômetro e, na retida com destino, a foto do destino (DECISÃO-80)", () => {
    const { rerender } = render(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.getByAltText(/leitura do termômetro/i)).toHaveAttribute("src", "https://r2/termometro.jpg?sig");
    expect(screen.queryByAltText(/destino da carga retida/i)).toBeNull();
    rerender(<TicketTelaCheia detalhe={detalhe({ status: "retida", retencaoDestino: "retorno_usina" })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.getByAltText(/destino da carga retida/i)).toHaveAttribute("src", "https://r2/destino.jpg?sig");
  });

  it("abre fora da árvore da página (portal no body): transform da animação da página não prende o fixed", () => {
    const { container } = render(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    const tela = screen.getByTestId("ticket-tela-cheia");
    expect(container.contains(tela)).toBe(false);
    expect(tela.parentElement).toBe(document.body);
    // Acima da faixa "Sem conexão" (ConnectivityPortal, z-[60]) — passe visual 5, D1.
    expect(tela.className).toContain("z-70");
  });

  it("retida ou cancelada: sem Compartilhar nem Enviar ao motorista (carga não liberada)", () => {
    const { rerender } = render(<TicketTelaCheia detalhe={detalhe({ status: "retida" })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.queryByRole("button", { name: /compartilhar/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /enviar ao motorista/i })).toBeNull();
    rerender(<TicketTelaCheia detalhe={detalhe({ status: "cancelada" })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.queryByRole("button", { name: /compartilhar/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /enviar ao motorista/i })).toBeNull();
  });

  it("não tem botão Imprimir (fatia 8)", () => {
    render(<TicketTelaCheia detalhe={detalhe()} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.queryByRole("button", { name: /imprimir/i })).toBeNull();
  });
});

describe("TicketTelaCheia — pendência de conferência (fatia 5, DECISÃO-83)", () => {
  const pendente = { origem: "offline" as const, conferenciaStatus: "pendente" as const, conferenciaMotivos: ["ticket_repetido" as const, "lote_fechado" as const] };

  it("mostra a pendência com os motivos; o gestor aceita com justificativa ou cancela (mesma função do botão e da action)", async () => {
    h.resolver.mockResolvedValue({ ok: true });
    render(<TicketTelaCheia detalhe={detalhe(pendente)} url={URL_T} voltar="/s" podeRegistrar podeEncerrar podeResolver />);
    const box = screen.getByTestId("saida-conferencia");
    expect(box).toHaveTextContent(/pendência de conferência/i);
    expect(box).toHaveTextContent(/ticket da balança repetido/i);
    expect(box).toHaveTextContent(/lote já estava fechado/i);
    fireEvent.click(screen.getByRole("button", { name: /aceitar \(conferida\)/i }));
    fireEvent.change(screen.getByLabelText(/justificativa/i), { target: { value: "Conferido com a balança" } });
    fireEvent.click(screen.getByRole("button", { name: /confirmar/i }));
    await waitFor(() => expect(h.resolver).toHaveBeenCalled());
    const fd = h.resolver.mock.calls[0][1] as FormData;
    expect([fd.get("saida_id"), fd.get("decisao"), fd.get("justificativa")]).toEqual(["s1", "aceitar", "Conferido com a balança"]);
    expect(screen.getByRole("button", { name: /cancelar a carga/i })).toBeInTheDocument();
  });

  it("fiscal (sem permissão de resolver) vê a pendência, sem os botões", () => {
    render(<TicketTelaCheia detalhe={detalhe(pendente)} url={URL_T} voltar="/s" podeRegistrar podeEncerrar={false} podeResolver={false} />);
    expect(screen.getByTestId("saida-conferencia")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /aceitar \(conferida\)/i })).toBeNull();
  });

  it("5b: código repetido: a tela do fiscal avisa que o QR público abre a OUTRA carga", () => {
    render(<TicketTelaCheia detalhe={detalhe({ ...pendente, conferenciaMotivos: ["codigo_repetido"] })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.getByTestId("saida-codigo-repetido")).toHaveTextContent(/código repetido/i);
  });

  it("5b: saída cancelada não oferece 'Cancelar a carga' de novo", () => {
    render(<TicketTelaCheia detalhe={detalhe({ ...pendente, status: "cancelada" })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar podeResolver />);
    expect(screen.queryByRole("button", { name: /cancelar a carga/i })).toBeNull();
  });

  it("fotos ainda no celular do fiscal: 'foto pendente de envio'", () => {
    render(<TicketTelaCheia detalhe={detalhe({ fotosPendentes: true }, undefined, { fotoTermometroUrl: null })} url={URL_T} voltar="/s" podeRegistrar podeEncerrar />);
    expect(screen.getAllByText(/foto pendente de envio/i).length).toBeGreaterThan(0);
  });
});
