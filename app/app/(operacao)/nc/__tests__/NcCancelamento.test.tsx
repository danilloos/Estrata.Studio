import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NcCancelamento, type NcCancelamentoProps } from "../NcCancelamento";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import type { PedidoCancelamentoNc } from "@/lib/tarefa/nc/cancelamento";

const NC: NcCard = {
  id: "11111111-1111-4111-8111-111111111111", obra_id: "o1", obra_nome: "Obra", numero: "NC-2026-0011", titulo: "GC baixo",
  descricao: null, prioridade: "alta", etapa_nc: "aberta", prazo: null, posicao: 1, criado_em: "2026-12-01", criado_por: null,
  origem_href: null, origem_nc: "ficha_reprovada", referencia: null, disposicao: null, disposicao_justificativa: null,
  causa_raiz: null, acao_corretiva: null, evidencia_eficacia: null, motivo_cancelamento: null, migrada: false, responsaveis: [],
};

const PEDIDO: PedidoCancelamentoNc = {
  id: "p1", tarefa_id: NC.id, categoria: "duplicada", motivo: "Mesma ficha lançada duas vezes.", evidencia: "Ficha FE-9 e FE-10.",
  nc_duplicada_id: "nc0", nc_duplicada_numero: "NC-2026-0001", solicitado_por: "u1", solicitado_por_nome: "Ana",
  solicitado_em: "2026-12-26T13:00:00Z", decisao: "pendente", decidido_por_nome: null, decidido_em: null, nota_decisao: null,
};

function props(over: Partial<NcCancelamentoProps> = {}): NcCancelamentoProps {
  return {
    nc: NC, userId: "u2", podeGerir: true, pedido: null, ultimaRecusa: null, outrosDecisores: 2,
    candidatasDuplicada: [{ id: "nc0", numero: "NC-2026-0001", titulo: "Outra" }],
    pedir: vi.fn().mockResolvedValue({ ok: true, id: NC.id }),
    decidir: vi.fn().mockResolvedValue({ ok: true, id: NC.id }),
    retirar: vi.fn().mockResolvedValue({ ok: true, id: NC.id }),
    onFeito: vi.fn(),
    ...over,
  };
}

describe("NcCancelamento — fazer o pedido", () => {
  it("gestor abre o formulário, escolhe a categoria e envia", async () => {
    const p = props();
    render(<NcCancelamento {...p} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    expect(screen.getByText(/outra pessoa .* precisa conferir/i)).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("nc-input-categoria"), { target: { value: "erro_digitacao" } });
    fireEvent.change(screen.getByTestId("nc-input-cancel-motivo"), { target: { value: "Digitei errado." } });
    fireEvent.change(screen.getByTestId("nc-input-cancel-evidencia"), { target: { value: "Planilha 4." } });
    fireEvent.click(screen.getByTestId("nc-btn-enviar-pedido"));
    await waitFor(() => expect(p.pedir).toHaveBeenCalledWith(NC.id, { categoria: "erro_digitacao", motivo: "Digitei errado.", evidencia: "Planilha 4.", duplicadaId: "" }));
    await waitFor(() => expect(p.onFeito).toHaveBeenCalled());
  });
  it("só a categoria Duplicada pede a NC duplicada", () => {
    render(<NcCancelamento {...props()} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    expect(screen.queryByTestId("nc-input-duplicada")).toBeNull();
    fireEvent.change(screen.getByTestId("nc-input-categoria"), { target: { value: "duplicada" } });
    expect(screen.getByTestId("nc-input-duplicada")).toBeInTheDocument();
  });
  it("motivo, evidência e nota da recusa têm teto de 2000 caracteres (o mesmo do banco)", () => {
    const { unmount } = render(<NcCancelamento {...props()} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    expect(screen.getByTestId("nc-input-cancel-motivo")).toHaveAttribute("maxlength", "2000");
    expect(screen.getByTestId("nc-input-cancel-evidencia")).toHaveAttribute("maxlength", "2000");
    unmount();
    render(<NcCancelamento {...props({ pedido: PEDIDO })} />);
    fireEvent.click(screen.getByTestId("nc-btn-recusar-pedido"));
    expect(screen.getByTestId("nc-input-nota-recusa")).toHaveAttribute("maxlength", "2000");
  });
  it("lista fechada: as quatro categorias do dono, e só elas", () => {
    render(<NcCancelamento {...props()} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    const rotulos = [...screen.getByTestId("nc-input-categoria").querySelectorAll("option")].map((o) => o.textContent).filter((t) => !t?.startsWith("Escolha"));
    expect(rotulos).toEqual(["Erro de digitação", "Duplicada", "Ensaio inválido", "Limite errado"]);
  });
  it("erro da action aparece no próprio painel, perto do campo", async () => {
    const p = props({ pedir: vi.fn().mockResolvedValue({ ok: false, error: "Informe o motivo do cancelamento.", fieldErrors: { motivo: "Informe o motivo do cancelamento." } }) });
    render(<NcCancelamento {...p} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    fireEvent.click(screen.getByTestId("nc-btn-enviar-pedido"));
    expect(await screen.findByTestId("nc-cancelamento-erro")).toHaveTextContent("Informe o motivo do cancelamento.");
    expect(p.onFeito).not.toHaveBeenCalled();
  });
  it("sem outra pessoa que possa conferir: diz isso com clareza antes de enviar", () => {
    render(<NcCancelamento {...props({ outrosDecisores: 0 })} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    expect(screen.getByTestId("nc-pedido-sem-decisor")).toHaveTextContent(/não há outra pessoa/i);
  });
  it("quem não gerencia NC não vê o botão de pedir", () => {
    render(<NcCancelamento {...props({ podeGerir: false })} />);
    expect(screen.queryByTestId("nc-btn-pedir-cancelamento")).toBeNull();
  });
  it("NC encerrada ou cancelada não mostra nada", () => {
    const { container } = render(<NcCancelamento {...props({ nc: { ...NC, etapa_nc: "cancelada" } })} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("NcCancelamento — pedido esperando", () => {
  it("mostra quem pediu, quando, categoria, motivo, evidência e a NC duplicada", () => {
    render(<NcCancelamento {...props({ pedido: PEDIDO })} />);
    const r = screen.getByTestId("nc-pedido-resumo");
    expect(r).toHaveTextContent("Ana");
    expect(r).toHaveTextContent("26/12/2026");
    expect(r).toHaveTextContent("Duplicada");
    expect(r).toHaveTextContent("NC-2026-0001");
    expect(r).toHaveTextContent("Mesma ficha lançada duas vezes.");
    expect(r).toHaveTextContent("Ficha FE-9 e FE-10.");
    expect(screen.getByText("Cancelamento em conferência")).toBeInTheDocument();
  });
  it("outra pessoa vê Confirmar cancelamento e Recusar pedido, e confirma", async () => {
    const p = props({ pedido: PEDIDO });
    render(<NcCancelamento {...p} />);
    expect(screen.queryByTestId("nc-btn-retirar-pedido")).toBeNull();
    fireEvent.click(screen.getByTestId("nc-btn-confirmar-cancelamento"));
    await waitFor(() => expect(p.decidir).toHaveBeenCalledWith(NC.id, "p1", true));
    await waitFor(() => expect(p.onFeito).toHaveBeenCalled());
  });
  it("recusar abre o campo do porquê e envia a nota", async () => {
    const p = props({ pedido: PEDIDO });
    render(<NcCancelamento {...p} />);
    fireEvent.click(screen.getByTestId("nc-btn-recusar-pedido"));
    fireEvent.change(screen.getByTestId("nc-input-nota-recusa"), { target: { value: "A prova não confere." } });
    fireEvent.click(screen.getByTestId("nc-btn-recusar-pedido"));
    await waitFor(() => expect(p.decidir).toHaveBeenCalledWith(NC.id, "p1", false, "A prova não confere."));
  });
  it("quem pediu não vê Confirmar: vê Retirar pedido e a frase de que outra pessoa precisa conferir", async () => {
    const p = props({ pedido: PEDIDO, userId: "u1" });
    render(<NcCancelamento {...p} />);
    expect(screen.queryByTestId("nc-btn-confirmar-cancelamento")).toBeNull();
    expect(screen.getByTestId("nc-pedido-outra-pessoa")).toHaveTextContent(/outra pessoa precisa conferir/i);
    expect(screen.queryByTestId("nc-pedido-sem-decisor")).toBeNull();
    fireEvent.click(screen.getByTestId("nc-btn-retirar-pedido"));
    await waitFor(() => expect(p.retirar).toHaveBeenCalledWith(NC.id, "p1"));
  });
  it("quem pediu e não há mais ninguém para conferir: a tela diz isso", () => {
    render(<NcCancelamento {...props({ pedido: PEDIDO, userId: "u1", outrosDecisores: 0 })} />);
    expect(screen.getByTestId("nc-pedido-sem-decisor")).toHaveTextContent(/não há outra pessoa que possa conferir/i);
  });
  it("quem não gerencia NC só lê o pedido", () => {
    render(<NcCancelamento {...props({ pedido: PEDIDO, podeGerir: false })} />);
    expect(screen.getByTestId("nc-pedido-resumo")).toBeInTheDocument();
    expect(screen.queryByTestId("nc-btn-confirmar-cancelamento")).toBeNull();
    expect(screen.queryByTestId("nc-btn-retirar-pedido")).toBeNull();
  });
  it("pedido recusado aparece com a nota e o gestor pode pedir de novo", () => {
    const recusado = { ...PEDIDO, decisao: "recusado" as const, decidido_por_nome: "Bia", decidido_em: "2026-12-26T15:00:00Z", nota_decisao: "A prova não confere." };
    render(<NcCancelamento {...props({ ultimaRecusa: recusado })} />);
    expect(screen.getByTestId("nc-pedido-recusado")).toHaveTextContent("Bia recusou o pedido de Ana");
    expect(screen.getByTestId("nc-pedido-recusado")).toHaveTextContent("A prova não confere.");
    expect(screen.getByTestId("nc-btn-pedir-cancelamento")).toBeInTheDocument();
  });
});
