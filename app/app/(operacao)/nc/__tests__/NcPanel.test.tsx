import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NcPanel } from "../NcPanel";
import type { NcCard } from "@/lib/tarefa/nc/queries";

vi.mock("@/components/ui/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const NC: NcCard = {
  id: "11111111-1111-4111-8111-111111111111", obra_id: "o1", obra_nome: "Obra", numero: "NC-2026-0011",
  titulo: "Lote SAI02-20261201-001: ticket emitido fora do local da usina", descricao: "1ª ocorrência: carga GPSA-AA4N",
  prioridade: "alta", etapa_nc: "aberta", prazo: null, posicao: 1, criado_em: "2026-12-01", criado_por: null,
  origem_href: "/lotes/l1", origem_nc: "usina", referencia: "SAI02-20261201-001", disposicao: null,
  disposicao_justificativa: null, causa_raiz: null, acao_corretiva: null, evidencia_eficacia: null,
  motivo_cancelamento: null, migrada: false, responsaveis: [],
};

const base = { nc: NC, alvoInicial: null, focoInicial: null, podeMover: false, podeGerir: false, onFechar: vi.fn(), mover: vi.fn(), salvar: vi.fn() };

describe("NcPanel — ocorrências (DECISÃO-82)", () => {
  it("lista as ocorrências com o código da carga e o link do ticket", async () => {
    const carregar = vi.fn().mockResolvedValue({ ok: true, itens: [
      { id: "saida:s1", quando: "2026-12-01T10:00:00Z", texto: "Carga GPSA-AA4N: 1ª carga inconforme (abriu a NC).", codigo: "GPSA-AA4N", href: "/saidas?ticket=s1", abertura: true },
      { id: "c1", quando: "2026-12-01T11:00:00Z", texto: "Ocorrência de localização: carga GPSA-AA5K emitida sem a localização.", codigo: "GPSA-AA5K", href: "/c/GPSA-AA5K", abertura: false },
    ] });
    render(<NcPanel {...base} carregarOcorrencias={carregar} />);
    expect(carregar).toHaveBeenCalledWith(NC.id);
    const lista = await screen.findByTestId("nc-ocorrencias");
    expect(lista).toHaveTextContent("Ocorrência de localização: carga GPSA-AA5K");
    expect(screen.getByRole("link", { name: "GPSA-AA4N" })).toHaveAttribute("href", "/saidas?ticket=s1");
    expect(screen.getByRole("link", { name: "GPSA-AA5K" })).toHaveAttribute("href", "/c/GPSA-AA5K");
  });

  it("sem ocorrências não mostra a seção", async () => {
    const carregar = vi.fn().mockResolvedValue({ ok: true, itens: [] });
    render(<NcPanel {...base} carregarOcorrencias={carregar} />);
    await Promise.resolve();
    expect(screen.queryByTestId("nc-ocorrencias")).toBeNull();
    expect(screen.queryByText(/não foi possível carregar as ocorrências/i)).toBeNull();
  });

  it("4b-c: erro ao carregar avisa (não vira lista vazia em silêncio)", async () => {
    render(<NcPanel {...base} carregarOcorrencias={vi.fn().mockResolvedValue({ ok: false })} />);
    expect(await screen.findByText("Não foi possível carregar as ocorrências.")).toBeInTheDocument();
  });

  it("4b-c: falha de rede também avisa", async () => {
    render(<NcPanel {...base} carregarOcorrencias={vi.fn().mockRejectedValue(new Error("rede"))} />);
    expect(await screen.findByText("Não foi possível carregar as ocorrências.")).toBeInTheDocument();
  });
});

describe("NcPanel — 0230: voltar de etapa, cancelamento e responsável", () => {
  const emAnalise: NcCard = { ...NC, etapa_nc: "analise_causa" };
  const gestor = { ...base, nc: emAnalise, podeMover: true, podeGerir: true };

  it("voltar pede o motivo escrito antes de mover; sem texto o botão de confirmar não envia", async () => {
    const mover = vi.fn().mockResolvedValue({ ok: true, id: NC.id });
    render(<NcPanel {...gestor} mover={mover} />);
    fireEvent.click(screen.getByTestId("nc-btn-voltar"));
    expect(mover).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("nc-input-motivo_retorno"), { target: { value: "Disposição errada." } });
    fireEvent.click(screen.getByTestId("nc-btn-confirmar-voltar"));
    await waitFor(() => expect(mover).toHaveBeenCalledTimes(1));
    expect(mover).toHaveBeenCalledWith(NC.id, "analise_causa", "disposicao", expect.objectContaining({ motivo_retorno: "Disposição errada." }));
  });

  it("avançar não leva a chave motivo_retorno (o aplicativo novo segue escrevendo em banco antigo)", async () => {
    const mover = vi.fn().mockResolvedValue({ ok: true, id: NC.id });
    render(<NcPanel {...gestor} nc={{ ...emAnalise, causa_raiz: "Chuva" }} mover={mover} />);
    fireEvent.click(screen.getByTestId("nc-btn-avancar"));
    await waitFor(() => expect(mover).toHaveBeenCalled());
    expect(mover.mock.calls[0][3]).not.toHaveProperty("motivo_retorno");
  });

  it("não existe mais o botão que cancela direto: cancelar é pedido que outra pessoa confere", () => {
    render(<NcPanel {...gestor} />);
    expect(screen.queryByTestId("nc-btn-cancelar")).toBeNull();
    expect(screen.queryByTestId("nc-btn-confirmar-cancelar")).toBeNull();
    expect(screen.queryByTestId("nc-input-motivo_cancelamento")).toBeNull();
  });

  const cancelamento = {
    userId: "u1", pedido: null, ultimaRecusa: null, outrosDecisores: 1, candidatasDuplicada: [],
    pedir: vi.fn(), decidir: vi.fn(), retirar: vi.fn(),
  };

  it("com os dados do cancelamento, o gestor vê Pedir cancelamento", () => {
    render(<NcPanel {...gestor} cancelamento={cancelamento} />);
    expect(screen.getByTestId("nc-btn-pedir-cancelamento")).toBeInTheDocument();
  });

  it("transferir o responsável: gestor escolhe a pessoa e confirma", async () => {
    const transferir = { membros: [{ user_id: "e1", nome: "Eva" }, { user_id: "g1", nome: "Gil" }], acao: vi.fn().mockResolvedValue({ ok: true, id: NC.id }) };
    const onAtualizar = vi.fn();
    render(<NcPanel {...gestor} transferir={transferir} onAtualizar={onAtualizar} />);
    fireEvent.change(screen.getByTestId("nc-input-novo-responsavel"), { target: { value: "e1" } });
    fireEvent.click(screen.getByTestId("nc-btn-transferir"));
    await waitFor(() => expect(transferir.acao).toHaveBeenCalledWith(NC.id, "e1"));
    await waitFor(() => expect(onAtualizar).toHaveBeenCalled());
  });

  it("B6: troca que falhou mantém a pessoa escolhida e mostra o erro; não recarrega", async () => {
    const transferir = { membros: [{ user_id: "e1", nome: "Eva" }], acao: vi.fn().mockResolvedValue({ ok: false, error: "Sem permissão." }) };
    const onAtualizar = vi.fn();
    render(<NcPanel {...gestor} transferir={transferir} onAtualizar={onAtualizar} />);
    fireEvent.change(screen.getByTestId("nc-input-novo-responsavel"), { target: { value: "e1" } });
    fireEvent.click(screen.getByTestId("nc-btn-transferir"));
    expect(await screen.findByTestId("nc-painel-erro")).toHaveTextContent("Sem permissão.");
    expect(screen.getByTestId("nc-input-novo-responsavel")).toHaveValue("e1");
    expect(onAtualizar).not.toHaveBeenCalled();
  });

  const naVerificacao: NcCard = { ...NC, etapa_nc: "verificacao_eficacia" };
  const PEDIDO_PENDENTE = {
    id: "p1", tarefa_id: NC.id, categoria: "erro_digitacao" as const, motivo: "m", evidencia: "e", nc_duplicada_id: null,
    nc_duplicada_numero: null, solicitado_por: "u9", solicitado_por_nome: "Ana", solicitado_em: "2026-12-26T13:00:00Z",
    decisao: "pendente" as const, decidido_por_nome: null, decidido_em: null, nota_decisao: null,
  };
  it("B1: sem pedido de cancelamento esperando, Encerrar NC aparece liberado", () => {
    render(<NcPanel {...gestor} nc={naVerificacao} cancelamento={cancelamento} />);
    expect(screen.getByTestId("nc-btn-avancar")).toBeEnabled();
    expect(screen.queryByTestId("nc-encerrar-bloqueado")).toBeNull();
  });
  it("B1: com pedido de cancelamento esperando, Encerrar NC fica desabilitado e o texto diz por quê", () => {
    render(<NcPanel {...gestor} nc={naVerificacao} cancelamento={{ ...cancelamento, pedido: PEDIDO_PENDENTE }} />);
    expect(screen.getByTestId("nc-btn-avancar")).toBeDisabled();
    expect(screen.getByTestId("nc-encerrar-bloqueado")).toHaveTextContent(/pedido de cancelamento/i);
  });

  it("quem não gerencia NC não vê a troca de responsável", () => {
    const transferir = { membros: [{ user_id: "e1", nome: "Eva" }], acao: vi.fn() };
    render(<NcPanel {...gestor} podeGerir={false} transferir={transferir} />);
    expect(screen.queryByTestId("nc-input-novo-responsavel")).toBeNull();
  });
});

describe("NcPanel — pedido no alto e voltas de etapa", () => {
  const cancelamento = {
    userId: "u1", pedido: null, ultimaRecusa: null, outrosDecisores: 1, candidatasDuplicada: [],
    pedir: vi.fn(), decidir: vi.fn(), retirar: vi.fn(),
  };
  const PEDIDO = {
    id: "p1", tarefa_id: NC.id, categoria: "erro_digitacao" as const, motivo: "m", evidencia: "e", nc_duplicada_id: null,
    nc_duplicada_numero: null, solicitado_por: "u9", solicitado_por_nome: "Ana", solicitado_em: "2026-12-26T13:00:00Z",
    decisao: "pendente" as const, decidido_por_nome: null, decidido_em: null, nota_decisao: null,
  };
  const gestor = { ...base, nc: { ...NC, etapa_nc: "analise_causa" as const }, podeMover: true, podeGerir: true };
  const precede = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("com pedido esperando, a seção do cancelamento vem antes dos campos, uma só vez", () => {
    render(<NcPanel {...gestor} cancelamento={{ ...cancelamento, pedido: PEDIDO }} />);
    expect(screen.getAllByTestId("nc-cancelamento")).toHaveLength(1);
    expect(precede(screen.getByTestId("nc-cancelamento"), screen.getByTestId("nc-input-disposicao"))).toBe(true);
  });

  it("sem pedido esperando, a seção fica no fim, depois dos campos", () => {
    render(<NcPanel {...gestor} cancelamento={cancelamento} />);
    expect(screen.getAllByTestId("nc-cancelamento")).toHaveLength(1);
    expect(precede(screen.getByTestId("nc-input-disposicao"), screen.getByTestId("nc-cancelamento"))).toBe(true);
  });

  const volta = { id: "r1", tarefa_id: NC.id, de_etapa: "acao_corretiva" as const, para_etapa: "analise_causa" as const, motivo: "Causa errada.", feito_por_nome: "Gestor Um", feito_em: "2026-12-10T02:30:00Z" };

  it("mostra as voltas de etapa com rótulos, motivo, quem e quando em Brasília, mesmo em NC cancelada", () => {
    render(<NcPanel {...base} nc={{ ...NC, etapa_nc: "cancelada" }} voltas={[volta]} />);
    const t = screen.getByTestId("nc-voltas");
    expect(t).toHaveTextContent("Voltas de etapa (1)");
    expect(t).toHaveTextContent("Causa errada.");
    expect(t).toHaveTextContent("Gestor Um");
    expect(t).toHaveTextContent("09/12/2026");
    expect(t).toHaveTextContent("23:30");
  });

  it("sem voltas, a lista não aparece", () => {
    render(<NcPanel {...base} voltas={[]} />);
    expect(screen.queryByTestId("nc-voltas")).toBeNull();
  });
});

describe("NcPanel — ensaio repetido (0241)", () => {
  const deFicha: NcCard = { ...NC, etapa_nc: "verificacao_eficacia", origem_nc: "ficha_reprovada", origem_href: "/fichas/f1", referencia: null } as NcCard;
  const gestor = { ...base, nc: deFicha, podeMover: true, podeGerir: true };
  const rep = (status: string) => [{ id: "f2", codigo: "PCS-000002", status }] as never;

  it("quem move a NC de uma ficha abre o ensaio repetido e o painel recarrega", async () => {
    const repetir = vi.fn().mockResolvedValue({ ok: true, id: "f2" });
    const onAtualizar = vi.fn();
    render(<NcPanel {...gestor} repetir={repetir} onAtualizar={onAtualizar} />);
    fireEvent.click(screen.getByRole("button", { name: "Repetir ensaio" }));
    await waitFor(() => expect(onAtualizar).toHaveBeenCalled());
    expect(repetir).toHaveBeenCalledWith(NC.id);
  });

  it("não oferece repetir: NC que não veio de ficha, quem só consulta, NC terminada e repetição viva", () => {
    const repetir = vi.fn();
    const sem = () => expect(screen.queryByRole("button", { name: "Repetir ensaio" })).toBeNull();
    const { rerender } = render(<NcPanel {...gestor} nc={{ ...deFicha, origem_href: "/lotes/l1" }} repetir={repetir} />);
    sem();
    rerender(<NcPanel {...gestor} podeMover={false} repetir={repetir} />);
    sem();
    rerender(<NcPanel {...gestor} nc={{ ...deFicha, etapa_nc: "encerrada" }} repetir={repetir} />);
    sem();
    rerender(<NcPanel {...gestor} repetir={repetir} repeticoes={rep("em_ensaio")} />);
    sem();
  });

  it("mostra a ficha nova com a situação e segura o encerramento até o resultado", () => {
    const { rerender } = render(<NcPanel {...gestor} repetir={vi.fn()} repeticoes={rep("em_ensaio")} />);
    expect(screen.getByRole("link", { name: "PCS-000002" })).toHaveAttribute("href", "/fichas/f2");
    expect(screen.getByTestId("nc-repeticoes")).toHaveTextContent("Em ensaio");
    expect(screen.getByTestId("nc-btn-avancar")).toBeDisabled();
    expect(screen.getByTestId("nc-encerrar-repeticao")).toHaveTextContent("PCS-000002");
    rerender(<NcPanel {...gestor} repetir={vi.fn()} repeticoes={rep("reprovado")} />);
    expect(screen.getByTestId("nc-btn-avancar")).toBeEnabled();
    expect(screen.queryByTestId("nc-encerrar-repeticao")).toBeNull();
  });
});
