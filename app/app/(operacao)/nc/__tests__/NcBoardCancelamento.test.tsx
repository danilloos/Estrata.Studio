import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import type { PedidoCancelamentoNc } from "@/lib/tarefa/nc/cancelamento";

/**
 * 0230: o que o quadro faz com o pedido de cancelamento — selo no cartão, candidatas da categoria "Duplicada" e o arraste
 * para "Encerrada" com pedido esperando. O arraste é simulado: o teste guarda o `onDragEnd` do DndContext e o chama.
 */
const h = vi.hoisted(() => ({ onDragEnd: null as null | ((e: unknown) => void) }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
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
  useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: () => undefined, transform: null, isDragging: false }),
  useDroppable: () => ({ setNodeRef: () => undefined, isOver: false }),
}));

import { NcBoard, type NcBoardProps } from "../NcBoard";

const nc = (id: string, over: Partial<NcCard> = {}): NcCard => ({
  id, obra_id: "o1", obra_nome: "Obra", numero: `NC-${id}`, titulo: `Titulo ${id}`, descricao: null, prioridade: "alta",
  etapa_nc: "verificacao_eficacia", prazo: null, posicao: 1, criado_em: "2026-12-01", criado_por: null, origem_href: null,
  origem_nc: "ficha_reprovada", referencia: null, disposicao: "retrabalhar", disposicao_justificativa: "j", causa_raiz: "c",
  acao_corretiva: "a", evidencia_eficacia: "e", motivo_cancelamento: null, migrada: false, responsaveis: [], ...over,
});

const PEDIDO: PedidoCancelamentoNc = {
  id: "p1", tarefa_id: "a", categoria: "erro_digitacao", motivo: "m", evidencia: "e", nc_duplicada_id: null, nc_duplicada_numero: null,
  solicitado_por: "u9", solicitado_por_nome: "Ana", solicitado_em: "2026-12-26T13:00:00Z", decisao: "pendente",
  decidido_por_nome: null, decidido_em: null, nota_decisao: null,
};

function props(over: Partial<NcBoardProps> = {}): NcBoardProps {
  return {
    ncs: [nc("a"), nc("b")],
    mostrarCanceladas: false,
    obrasGestor: ["o1"],
    idsMovivel: ["a", "b"],
    ncInicialId: null,
    mover: vi.fn().mockResolvedValue({ ok: true, id: "a" }),
    salvar: vi.fn(),
    cancelamento: {
      userId: "u1",
      pedidos: { a: { pendente: PEDIDO, ultimaRecusa: null } },
      outrosDecisores: { a: 1 },
      membrosPorObra: {},
      pedir: vi.fn(),
      decidir: vi.fn(),
      retirar: vi.fn(),
      transferir: vi.fn(),
    },
    ...over,
  };
}

beforeEach(() => {
  h.onDragEnd = null;
});

describe("NcBoard — cancelamento em conferência (0230)", () => {
  it("o cartão da NC com pedido esperando mostra o selo; o das outras não", () => {
    render(<NcBoard {...props()} />);
    expect(screen.getByTestId("nc-card-conferencia-a")).toHaveTextContent("Cancelamento em conferência");
    expect(screen.queryByTestId("nc-card-conferencia-b")).toBeNull();
  });

  it("B1: arrastar para Encerrada com pedido esperando não chama mover e diz por quê", async () => {
    const p = props();
    render(<NcBoard {...p} />);
    await act(async () => h.onDragEnd?.({ active: { id: "a" }, over: { id: "encerrada" } }));
    expect(p.mover).not.toHaveBeenCalled();
    expect(await screen.findByTestId("nc-erro")).toHaveTextContent(/pedido de cancelamento/i);
  });

  it("B1: a NC sem pedido esperando encerra pelo arraste", async () => {
    const p = props();
    render(<NcBoard {...p} />);
    await act(async () => h.onDragEnd?.({ active: { id: "b" }, over: { id: "encerrada" } }));
    expect(p.mover).toHaveBeenCalledWith("b", "verificacao_eficacia", "encerrada", expect.any(Object));
  });

  it("B4: as candidatas de Duplicada não incluem NC cancelada nem a própria NC", () => {
    const ncs = [nc("a"), nc("b"), nc("c", { etapa_nc: "cancelada", numero: "NC-cancelada" })];
    render(<NcBoard {...props({ ncs, mostrarCanceladas: true, ncInicialId: "a", cancelamento: { ...props().cancelamento!, pedidos: {} } })} />);
    fireEvent.click(screen.getByTestId("nc-btn-pedir-cancelamento"));
    fireEvent.change(screen.getByTestId("nc-input-categoria"), { target: { value: "duplicada" } });
    const rotulos = [...screen.getByTestId("nc-input-duplicada").querySelectorAll("option")].map((o) => o.textContent ?? "");
    expect(rotulos.some((t) => t.includes("NC-b"))).toBe(true);
    expect(rotulos.some((t) => t.includes("NC-cancelada"))).toBe(false);
    expect(rotulos.some((t) => t.includes("NC-a"))).toBe(false);
  });
});
