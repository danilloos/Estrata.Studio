import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ContestacaoNc, EventoNc } from "@/lib/tarefa/nc/contestacao";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import { NcCartaoConteudo } from "../NcCartao";
import { NcContestacao } from "../NcContestacao";
import { NcLinhaDoTempo } from "../NcLinhaDoTempo";

vi.mock("@dnd-kit/core", () => ({ useDraggable: () => ({}) }));

const NC = {
  id: "nc1", obra_id: "o1", obra_nome: "Obra", numero: "NC-2026-0003", titulo: "GC baixo", prioridade: "alta", etapa_nc: "analise_causa",
  prazo: null, criado_em: "2026-12-01", origem_nc: "outra", responsaveis: [],
} as unknown as NcCard;
const encerrada = { ...NC, etapa_nc: "encerrada" } as NcCard;

const c = (over: Partial<ContestacaoNc> = {}): ContestacaoNc => ({
  id: "c1", tarefa_id: "nc1", etapa_no_pedido: "encerrada", texto: "O reparo soltou.", feito_por: "l1", feito_por_nome: "Leitor Um",
  feito_em: "2026-12-10T02:30:00Z", prazo: "2026-12-16", decisao: "pendente", respondido_por_nome: null, respondido_em: null,
  resposta: null, nc_nova_id: null, nc_nova_numero: null, ...over,
});

const base = {
  nc: NC, userId: "u1", hoje: "2026-12-12", itens: [] as ContestacaoNc[], podeContestar: false, podeGerir: false,
  contestar: vi.fn(), responder: vi.fn(), onFeito: vi.fn(),
};

describe("NcContestacao", () => {
  it("sem pedido e sem direito de contestar, a seção não aparece", () => {
    const { container } = render(<NcContestacao {...base} podeGerir />);
    expect(container).toBeEmptyDOMElement();
  });

  it("quem acompanha a obra contesta por escrito; NC terminada pede reabertura", async () => {
    const contestar = vi.fn().mockResolvedValue({ ok: true, id: "nc1" });
    const onFeito = vi.fn();
    const { unmount } = render(<NcContestacao {...base} podeContestar contestar={contestar} onFeito={onFeito} />);
    fireEvent.click(screen.getByRole("button", { name: "Contestar" }));
    fireEvent.change(screen.getByLabelText("Por que contesta esta NC"), { target: { value: "A causa está errada." } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(onFeito).toHaveBeenCalled());
    expect(contestar).toHaveBeenCalledWith("nc1", "A causa está errada.");
    unmount();
    render(<NcContestacao {...base} nc={encerrada} podeContestar />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir reabertura" }));
    expect(screen.getByLabelText("Por que esta NC precisa voltar")).toBeInTheDocument();
  });

  it("com pedido próprio sem resposta não oferece outro; mostra até quando a resposta sai", () => {
    render(<NcContestacao {...base} nc={encerrada} userId="l1" podeContestar itens={[c()]} />);
    expect(screen.queryByRole("button", { name: "Pedir reabertura" })).toBeNull();
    const s = screen.getByTestId("nc-contestacao");
    expect(s).toHaveTextContent("Pedido de reabertura");
    expect(s).toHaveTextContent("Leitor Um em 09/12/2026, 23:30");
    expect(s).toHaveTextContent("Responder até 16/12/2026");
  });

  it("prazo vencido é dito em palavras", () => {
    render(<NcContestacao {...base} hoje="2026-12-17" itens={[c()]} />);
    expect(screen.getByTestId("nc-contestacao")).toHaveTextContent("A resposta venceu em 16/12/2026");
  });

  it("o gestor responde: aceitar avisa que abre NC nova; o erro do campo aparece", async () => {
    const responder = vi.fn().mockResolvedValue({ ok: false, error: "Escreva a resposta.", fieldErrors: { resposta: "Escreva a resposta." } });
    render(<NcContestacao {...base} nc={encerrada} podeGerir itens={[c()]} responder={responder} />);
    expect(screen.getByTestId("nc-contestacao")).toHaveTextContent("o sistema abre uma NC nova, ligada a esta");
    fireEvent.click(screen.getByRole("button", { name: "Aceitar" }));
    expect(await screen.findAllByText("Escreva a resposta.")).not.toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Resposta"), { target: { value: "Não procede." } });
    responder.mockResolvedValue({ ok: true, id: "nc1" });
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    await waitFor(() => expect(responder).toHaveBeenLastCalledWith("nc1", "c1", false, "Não procede."));
  });

  it("quem contestou não responde o próprio pedido", () => {
    render(<NcContestacao {...base} userId="l1" podeGerir itens={[c()]} />);
    expect(screen.queryByLabelText("Resposta")).toBeNull();
  });

  it("a resposta fica na NC, com quem, quando e a ligação para a NC nova", () => {
    const itens = [c({ decisao: "aceita", respondido_por_nome: "Gestor Um", respondido_em: "2026-12-11T12:00:00Z", resposta: "Procede.", nc_nova_id: "nc2", nc_nova_numero: "NC-2026-0009" })];
    render(<NcContestacao {...base} nc={encerrada} itens={itens} />);
    const s = screen.getByTestId("nc-contestacao");
    expect(s).toHaveTextContent("Aceita por Gestor Um em 11/12/2026, 09:00");
    expect(s).toHaveTextContent("Procede.");
    expect(screen.getByRole("link", { name: "NC-2026-0009" })).toHaveAttribute("href", "/nc?nc=nc2");
  });
});

describe("NcLinhaDoTempo", () => {
  const e = (over: Partial<EventoNc>): EventoNc => ({
    ordem: 1, evento: "etapa", quando: "2026-12-10T02:30:00Z", quem_nome: "Gestor Um", de_etapa: null, para_etapa: null, motivo: null,
    nc_id: null, nc_numero: null, ...over,
  });

  it("mostra o que aconteceu, quem, quando, o motivo e a NC ligada", async () => {
    const carregar = vi.fn().mockResolvedValue({
      ok: true,
      itens: [
        e({ evento: "abertura", para_etapa: "aberta", nc_id: "nc0", nc_numero: "NC-2026-0001", quem_nome: null }),
        e({ ordem: 2, de_etapa: "acao_corretiva", para_etapa: "analise_causa", motivo: "Causa errada." }),
      ],
    });
    render(<NcLinhaDoTempo ncId="nc1" carregar={carregar} />);
    const t = await screen.findByTestId("nc-linha-do-tempo");
    expect(t).toHaveTextContent("Causa errada.");
    expect(t).toHaveTextContent("Gestor Um em 09/12/2026, 23:30");
    expect(t).not.toHaveTextContent("null");
    expect(screen.getByRole("link", { name: "NC-2026-0001" })).toHaveAttribute("href", "/nc?nc=nc0");
  });

  it("falha ao carregar avisa", async () => {
    render(<NcLinhaDoTempo ncId="nc1" carregar={vi.fn().mockRejectedValue(new Error("rede"))} />);
    expect(await screen.findByText("Não foi possível carregar a linha do tempo.")).toBeInTheDocument();
  });
});

describe("NcCartaoConteudo", () => {
  it("o cartão diz quando há contestação esperando resposta", () => {
    render(<NcCartaoConteudo nc={NC} hoje="2026-12-28" emConferencia={false} contestacao={{ texto: "Contestação com resposta vencida", vencida: true }} />);
    expect(screen.getByText("Contestação com resposta vencida")).toBeInTheDocument();
  });
});
