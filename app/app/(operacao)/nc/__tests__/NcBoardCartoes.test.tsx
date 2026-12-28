import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { NcCard } from "@/lib/tarefa/nc/queries";

/** Quadro de cartões: o que o cartão diz, os filtros, as raias e o arraste (simulado: o teste chama o `onDragEnd`). */
const h = vi.hoisted(() => ({
  onDragEnd: null as null | ((e: unknown) => void),
  replace: vi.fn(),
  refresh: vi.fn(),
  arrastaveis: {} as Record<string, boolean>,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, replace: h.replace }) }));
vi.mock("@/lib/hooks/usePodeEscrever", () => ({ usePodeEscrever: () => true }));
vi.mock("@/components/ui/Modal", () => ({ Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@dnd-kit/core", () => ({
  DndContext: ({ children, onDragEnd }: { children: React.ReactNode; onDragEnd: (e: unknown) => void }) => {
    h.onDragEnd = onDragEnd;
    return <div>{children}</div>;
  },
  DragOverlay: () => null,
  MouseSensor: {},
  TouchSensor: {},
  KeyboardSensor: {},
  closestCorners: () => [],
  pointerWithin: () => [],
  useSensor: () => ({}),
  useSensors: () => [],
  useDraggable: ({ id, disabled }: { id: string; disabled?: boolean }) => {
    h.arrastaveis[id] = !disabled;
    return { attributes: {}, listeners: {}, setNodeRef: () => undefined, isDragging: false };
  },
  useDroppable: () => ({ setNodeRef: () => undefined, isOver: false }),
}));

import { NcBoard, type NcBoardProps } from "../NcBoard";

const nc = (id: string, over: Partial<NcCard> = {}): NcCard => ({
  id, obra_id: "o1", obra_nome: "Obra Um", numero: `NC-${id}`, titulo: `Titulo ${id}`, descricao: null, prioridade: "media",
  etapa_nc: "aberta", prazo: null, posicao: 1, criado_em: "2026-12-20T12:00:00Z", criado_por: null, origem_href: null,
  origem_nc: "ficha_reprovada", referencia: null, disposicao: null, disposicao_justificativa: null, causa_raiz: null,
  acao_corretiva: null, evidencia_eficacia: null, motivo_cancelamento: null, migrada: false, responsaveis: [], ...over,
});

const props = (over: Partial<NcBoardProps> = {}): NcBoardProps => ({
  ncs: [
    nc("a", { prazo: "2026-12-24", prioridade: "urgente", responsaveis: [{ user_id: "u1", nome: "Ana Lima" }, { user_id: "u2", nome: "Bia" }] }),
    nc("b", { obra_id: "o2", obra_nome: "Obra Dois", titulo: "Espessura fora do critério" }),
    nc("c", { etapa_nc: "encerrada", encerrado_em: "2026-12-22T15:00:00Z" }),
  ],
  mostrarCanceladas: false,
  obrasGestor: ["o1", "o2"],
  idsMovivel: ["a", "c"],
  ncInicialId: null,
  mover: vi.fn().mockResolvedValue({ ok: true, id: "a" }),
  salvar: vi.fn(),
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T12:00:00Z") });
  window.localStorage.clear();
  h.replace.mockClear();
  h.arrastaveis = {};
});
afterEach(() => vi.useRealTimers());

const cartoes = (etapa: string) =>
  within(screen.getByTestId(`nc-coluna-${etapa}`)).queryAllByTestId(/^nc-card-[abc]$/).map((e) => e.getAttribute("data-testid"));

describe("cartão da NC", () => {
  it("diz prazo, prioridade, responsável e idade em palavras", () => {
    render(<NcBoard {...props({ conversas: { a: { comentarios: 2, anexos: 1 } } })} />);
    const a = screen.getByTestId("nc-card-a");
    expect(a).toHaveTextContent("Venceu há 3 dias");
    expect(a).toHaveTextContent("Urgente");
    expect(a).toHaveTextContent("Ana Lima e mais 1");
    expect(a).toHaveTextContent("Aberta há 7 dias");
    expect(a).toHaveTextContent("2 comentários");
    expect(a).toHaveTextContent("1 anexo");
    expect(screen.getByTestId("nc-card-b")).toHaveTextContent("Sem responsável");
    expect(screen.getByTestId("nc-card-b")).not.toHaveTextContent("comentário");
  });

  it("a encerrada mostra quando encerrou, sem prazo correndo", () => {
    render(<NcBoard {...props()} />);
    expect(screen.getByTestId("nc-card-c")).toHaveTextContent("Encerrada em 22/12/2026");
    expect(screen.getByTestId("nc-card-c")).not.toHaveTextContent("Sem prazo");
  });

  it("só dá para arrastar a que a pessoa pode mover e que não terminou", () => {
    render(<NcBoard {...props()} />);
    expect(h.arrastaveis).toEqual({ a: true, b: false, c: false });
  });

  it("Enter abre o painel", () => {
    render(<NcBoard {...props()} />);
    fireEvent.keyDown(screen.getByTestId("nc-card-b"), { key: "Enter" });
    expect(screen.getByTestId("nc-painel")).toBeInTheDocument();
  });
});

describe("filtros do quadro", () => {
  it("o indicador mostra a contagem e, apertado, deixa só essas NCs; apertado de novo, solta", () => {
    render(<NcBoard {...props()} />);
    const botao = screen.getByRole("button", { name: /1 vencidas?/i });
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-pressed", "true");
    expect(cartoes("aberta")).toEqual(["nc-card-a"]);
    expect(cartoes("encerrada")).toEqual([]);
    fireEvent.click(botao);
    expect(cartoes("aberta")).toEqual(["nc-card-a", "nc-card-b"]);
  });

  it("a busca ignora acento e a coluna vazia diz que é por causa do filtro", () => {
    render(<NcBoard {...props()} />);
    fireEvent.change(screen.getByRole("searchbox", { name: /buscar/i }), { target: { value: "criterio" } });
    expect(cartoes("aberta")).toEqual(["nc-card-b"]);
    expect(screen.getByTestId("nc-coluna-encerrada")).toHaveTextContent("Nenhuma com este filtro");
  });

  it("agrupar por obra cria uma raia por obra e guarda a escolha no endereço", () => {
    render(<NcBoard {...props()} />);
    fireEvent.change(screen.getByLabelText("Agrupar"), { target: { value: "obra" } });
    expect(within(screen.getByTestId("nc-celula-o2-aberta")).getByTestId("nc-card-b")).toBeInTheDocument();
    expect(within(screen.getByTestId("nc-celula-o1-aberta")).queryByTestId("nc-card-b")).toBeNull();
    expect(h.replace).toHaveBeenCalledWith(expect.stringContaining("raia=obra"), { scroll: false });
  });

  it("coluna recolhida esconde os cartões, mantém a contagem e lembra da escolha", () => {
    const { unmount } = render(<NcBoard {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Aberta/ }));
    expect(cartoes("aberta")).toEqual([]);
    expect(screen.getByTestId("nc-coluna-aberta")).toHaveAttribute("data-count", "2");
    unmount();
    render(<NcBoard {...props()} />);
    expect(cartoes("aberta")).toEqual([]);
  });
});

describe("arraste", () => {
  it("o cartão muda de coluna na hora, antes da resposta do servidor", async () => {
    let responder: (r: unknown) => void = () => undefined;
    const mover = vi.fn(() => new Promise((ok) => { responder = ok; })) as unknown as NcBoardProps["mover"];
    render(<NcBoard {...props({ mover })} />);
    await act(async () => h.onDragEnd?.({ active: { id: "a" }, over: { id: "disposicao" } }));
    expect(cartoes("disposicao")).toEqual(["nc-card-a"]);
    await act(async () => responder({ ok: false, error: "Sem permissão." }));
    expect(cartoes("aberta")).toContain("nc-card-a");
    expect(screen.getByTestId("nc-erro")).toHaveTextContent("Sem permissão.");
  });

  it("segundo arraste antes da resposta parte da coluna que a pessoa vê, não da antiga", async () => {
    const mover = vi.fn(() => new Promise(() => undefined)) as unknown as NcBoardProps["mover"];
    render(<NcBoard {...props({ mover })} />);
    await act(async () => h.onDragEnd?.({ active: { id: "a" }, over: { id: "disposicao" } }));
    await act(async () => h.onDragEnd?.({ active: { id: "a" }, over: { id: "analise_causa" } }));
    expect(screen.queryByTestId("nc-erro")).toBeNull();
    expect(screen.getByTestId("nc-painel")).toBeInTheDocument();
  });

  it("a célula de uma raia vale pela etapa; soltar fora das colunas não move", async () => {
    const p = props({ agrupamentoInicial: "obra" });
    render(<NcBoard {...p} />);
    await act(async () => h.onDragEnd?.({ active: { id: "a" }, over: null }));
    expect(p.mover).not.toHaveBeenCalled();
    await act(async () => h.onDragEnd?.({ active: { id: "a" }, over: { id: "disposicao|o1" } }));
    expect(p.mover).toHaveBeenCalledWith("a", "aberta", "disposicao", expect.any(Object));
  });
});
