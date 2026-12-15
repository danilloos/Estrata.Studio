import { describe, it, expect, vi } from "vitest";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { createElement } from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

// Drag real em jsdom é flaky: captura o onDragEnd do DndContext para disparar o fim do drag.
const dnd = vi.hoisted(() => ({
  onDragEnd: null as ((e: DragEndEvent) => unknown) | null,
}));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...real,
    DndContext: (props: Parameters<typeof real.DndContext>[0]) => {
      dnd.onDragEnd = (props.onDragEnd as typeof dnd.onDragEnd) ?? null;
      return createElement(real.DndContext, props);
    },
  };
});

function soltar(activeId: string, overId: string) {
  return act(async () => {
    await dnd.onDragEnd?.({
      active: { id: activeId },
      over: { id: overId },
    } as unknown as DragEndEvent);
  });
}

import { TarefasKanban } from "../TarefasKanban";
import { planejarMovimento, agruparPorColuna } from "../kanban-logic";
import { KANBAN_COLUNAS } from "@/lib/domain/tarefa";
import type { TarefaDetalhe, TarefaMinhaRow } from "@/lib/tarefa/schema";

/**
 * Testes do kanban T-63 + rework 0043 (modal flutuante).
 *
 * O drag-and-drop REAL (pointer events + colisão) não é viável em jsdom —
 * getBoundingClientRect zerado quebra a detecção de colisão do dnd-kit. A
 * DECISÃO de movimento vive em `planejarMovimento` (pura) e é testada aqui;
 * o render valida colunas/cards/contadores e a abertura do TarefaModal.
 */

function row(partial: Partial<TarefaMinhaRow>): TarefaMinhaRow {
  return {
    id: "t-1",
    tenant_id: "tenant-1",
    obra_id: "obra-1",
    titulo: "Tarefa",
    descricao: null,
    status: "aberta",
    prioridade: "media",
    origem_tipo: "manual",
    origem_id: null,
    origem_href: null,
    data_inicio_planejada: null,
    data_fim_planejada: null,
    data_conclusao: null,
    concluida_por: null,
    criado_por: null,
    criado_em: "2026-08-16T10:00:00Z",
    atualizado_em: "2026-08-16T10:00:00Z",
    meu_papel: "responsavel",
    posicao: 65536,
    ...partial,
  };
}

function detalheDe(id: string): TarefaDetalhe {
  return {
    tarefa: row({ id }),
    atribuicoes: [],
    subtarefas: [],
    comentarios: [],
    timeline: [],
  };
}

describe("planejarMovimento — decisão do drag-end (T-172 sortable)", () => {
  // aberta: a < b < c (fora de ordem no array de propósito); em_andamento: d
  const rows = [
    { id: "c", status: "aberta", posicao: 196608 },
    { id: "a", status: "aberta", posicao: 65536 },
    { id: "b", status: "aberta", posicao: 131072 },
    { id: "d", status: "em_andamento", posicao: -10 },
  ];

  it("reordenar para baixo na mesma coluna: entra DEPOIS do card sob o cursor", () => {
    expect(planejarMovimento(rows, "a", "b")).toEqual({
      tarefaId: "a",
      de: "aberta",
      para: "aberta",
      anteriorId: "b",
      seguinteId: "c",
    });
    expect(planejarMovimento(rows, "a", "c")).toMatchObject({
      anteriorId: "c",
      seguinteId: null,
    });
  });

  it("reordenar para cima na mesma coluna: entra ANTES do card sob o cursor", () => {
    expect(planejarMovimento(rows, "c", "a")).toEqual({
      tarefaId: "c",
      de: "aberta",
      para: "aberta",
      anteriorId: null,
      seguinteId: "a",
    });
    expect(planejarMovimento(rows, "c", "b")).toMatchObject({
      anteriorId: "a",
      seguinteId: "b",
    });
  });

  it("soltar na área da própria coluna → null", () => {
    expect(planejarMovimento(rows, "a", "aberta")).toBeNull();
  });

  it("mudar de coluna sobre um card: entra antes dele", () => {
    expect(planejarMovimento(rows, "a", "d")).toEqual({
      tarefaId: "a",
      de: "aberta",
      para: "em_andamento",
      anteriorId: null,
      seguinteId: "d",
    });
    expect(planejarMovimento(rows, "d", "b")).toEqual({
      tarefaId: "d",
      de: "em_andamento",
      para: "aberta",
      anteriorId: "a",
      seguinteId: "b",
    });
  });

  it("soltar na área de outra coluna: vai para o fim (coluna vazia => sem vizinhos)", () => {
    expect(planejarMovimento(rows, "a", "concluida")).toEqual({
      tarefaId: "a",
      de: "aberta",
      para: "concluida",
      anteriorId: null,
      seguinteId: null,
    });
    expect(planejarMovimento(rows, "d", "aberta")).toMatchObject({
      para: "aberta",
      anteriorId: "c",
      seguinteId: null,
    });
  });

  it("soltar sobre si mesmo → null", () => {
    expect(planejarMovimento(rows, "b", "b")).toBeNull();
  });

  it("sem mudança efetiva → null: nenhum plano devolve os mesmos vizinhos de antes", () => {
    const vizinhosAntes: Record<string, [string | null, string | null]> = {
      a: [null, "b"],
      b: ["a", "c"],
      c: ["b", null],
    };
    for (const ativo of ["a", "b", "c"]) {
      for (const over of ["a", "b", "c", "aberta"]) {
        const plano = planejarMovimento(rows, ativo, over);
        if (plano) {
          expect([plano.anteriorId, plano.seguinteId]).not.toEqual(
            vizinhosAntes[ativo]
          );
        }
      }
    }
  });

  it("vizinhos empatados de obras diferentes (Pessoal): sobe até um anterior com posição menor", () => {
    const pessoal = [
      { id: "a", obra_id: "o1", status: "aberta", posicao: 65536, criado_em: "2026-01-01" },
      { id: "b", obra_id: "o2", status: "aberta", posicao: 65536, criado_em: "2026-01-02" },
      { id: "c", obra_id: "o1", status: "aberta", posicao: 131072, criado_em: "2026-01-03" },
      { id: "z", obra_id: "o2", status: "aberta", posicao: 0, criado_em: "2026-01-04" },
    ];
    expect(planejarMovimento(pessoal, "c", "b")).toMatchObject({
      anteriorId: "z",
      seguinteId: "b",
    });
    expect(
      planejarMovimento(pessoal.filter((r) => r.id !== "z"), "c", "b")
    ).toMatchObject({ anteriorId: null, seguinteId: "b" });
  });

  it("vizinhos empatados da mesma obra: mantém os vizinhos (o servidor rebalanceia)", () => {
    const empatados = [
      { id: "a", obra_id: "o1", status: "aberta", posicao: 100, criado_em: "2026-01-01" },
      { id: "b", obra_id: "o1", status: "aberta", posicao: 100, criado_em: "2026-01-02" },
      { id: "c", obra_id: "o1", status: "aberta", posicao: 200, criado_em: "2026-01-03" },
    ];
    expect(planejarMovimento(empatados, "c", "b")).toMatchObject({
      anteriorId: "a",
      seguinteId: "b",
    });
  });

  it("ids não-string ou desconhecidos → null", () => {
    expect(planejarMovimento(rows, "zzz", "aberta")).toBeNull();
    expect(planejarMovimento(rows, "a", "zzz")).toBeNull();
    expect(planejarMovimento(rows, "a", undefined)).toBeNull();
    expect(planejarMovimento(rows, undefined, "aberta")).toBeNull();
    expect(planejarMovimento(rows, 1, "aberta")).toBeNull();
  });
});

describe("agruparPorColuna", () => {
  it("distribui rows pelas 4 colunas na ordem do kanban", () => {
    const por = agruparPorColuna(
      [
        row({ id: "a", status: "aberta" }),
        row({ id: "b", status: "concluida" }),
        row({ id: "c", status: "aberta" }),
      ],
      KANBAN_COLUNAS
    );
    expect(por.aberta.map((r) => r.id)).toEqual(["a", "c"]);
    expect(por.em_andamento).toEqual([]);
    expect(por.concluida.map((r) => r.id)).toEqual(["b"]);
    expect(por.cancelada).toEqual([]);
  });

  it("ordena cada coluna por posicao asc, desempate por criado_em asc", () => {
    const por = agruparPorColuna(
      [
        row({ id: "x", posicao: 300 }),
        row({ id: "y", posicao: -5 }),
        row({ id: "z2", posicao: 100, criado_em: "2026-08-17T10:00:00Z" }),
        row({ id: "z1", posicao: 100, criado_em: "2026-08-16T10:00:00Z" }),
      ],
      KANBAN_COLUNAS
    );
    expect(por.aberta.map((r) => r.id)).toEqual(["y", "z1", "z2", "x"]);
  });

  it("empate em posicao e criado_em desempata por id (mesma regra do rebalanceio no banco)", () => {
    const por = agruparPorColuna(
      [
        row({ id: "k2", posicao: 100, criado_em: "2026-08-16T10:00:00Z" }),
        row({ id: "k1", posicao: 100, criado_em: "2026-08-16T10:00:00Z" }),
      ],
      KANBAN_COLUNAS
    );
    expect(por.aberta.map((r) => r.id)).toEqual(["k1", "k2"]);
  });
});

describe("TarefasKanban — render + modal (rework 0043)", () => {
  const moverAction = vi.fn(async () => ({ ok: true, id: "t-1" }));
  const carregarDetalhe = vi.fn(async (id: string) => ({
    ok: true as const,
    detalhe: detalheDe(id),
  }));
  const membros = [
    { user_id: "u-1", nome: "Ana", email: "ana@x.com", role: "admin" },
  ];

  it("renderiza as 4 colunas com contadores", () => {
    render(
      <TarefasKanban
        rows={[
          row({ id: "t-1", status: "aberta", titulo: "Conferir NF 123" }),
          row({ id: "t-2", status: "em_andamento", titulo: "Liberar lote" }),
          row({ id: "t-3", status: "concluida", titulo: "Fechar pilha" }),
        ]}
        moverAction={moverAction}
        carregarDetalhe={carregarDetalhe}
        membros={membros}
      />
    );
    expect(screen.getByTestId("kanban-coluna-aberta")).toHaveAttribute(
      "data-count",
      "1"
    );
    expect(screen.getByTestId("kanban-coluna-em_andamento")).toHaveAttribute(
      "data-count",
      "1"
    );
    expect(screen.getByTestId("kanban-coluna-concluida")).toHaveAttribute(
      "data-count",
      "1"
    );
    expect(screen.getByTestId("kanban-coluna-cancelada")).toHaveAttribute(
      "data-count",
      "0"
    );
    expect(screen.getByText("Conferir NF 123")).toBeInTheDocument();
  });

  it("coluna vazia mostra placeholder de drag", () => {
    render(
      <TarefasKanban
        rows={[]}
        moverAction={moverAction}
        carregarDetalhe={carregarDetalhe}
        membros={membros}
      />
    );
    expect(screen.getAllByText("Arraste tarefas para cá")).toHaveLength(4);
  });

  it("card click abre o modal da tarefa (rework 0043)", async () => {
    render(
      <TarefasKanban
        rows={[row({ id: "t-9", titulo: "Abrir no modal" })]}
        moverAction={moverAction}
        carregarDetalhe={carregarDetalhe}
        membros={membros}
      />
    );
    screen.getByTestId("kanban-card-t-9").click();
    await vi.waitFor(() => {
      expect(screen.getByTestId("modal-content")).toBeInTheDocument();
    });
  });

  it("teclado: Enter no card abre o modal da tarefa", async () => {
    carregarDetalhe.mockClear();
    render(
      <TarefasKanban
        rows={[row({ id: "t-7", titulo: "Via teclado" })]}
        moverAction={moverAction}
        carregarDetalhe={carregarDetalhe}
        membros={membros}
      />
    );
    fireEvent.keyDown(screen.getByTestId("kanban-card-t-7"), {
      key: "Enter",
      code: "Enter",
    });
    expect(await screen.findByTestId("modal-content")).toBeInTheDocument();
    expect(carregarDetalhe).toHaveBeenCalledWith("t-7");
  });

  it("teclado: Espaço no card NÃO abre o modal (é a tecla de pegar/soltar)", async () => {
    carregarDetalhe.mockClear();
    render(
      <TarefasKanban
        rows={[row({ id: "t-8", titulo: "Pegar com espaço" })]}
        moverAction={moverAction}
        carregarDetalhe={carregarDetalhe}
        membros={membros}
      />
    );
    fireEvent.keyDown(screen.getByTestId("kanban-card-t-8"), {
      key: " ",
      code: "Space",
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(carregarDetalhe).not.toHaveBeenCalled();
    expect(screen.queryByTestId("modal-content")).not.toBeInTheDocument();
  });

  it("rows novas do servidor substituem o estado otimista depois de um drag bem-sucedido", async () => {
    const ok = vi.fn(async () => ({ ok: true as const, id: "t-1" }));
    const props = { moverAction: ok, carregarDetalhe, membros };
    const { rerender } = render(
      <TarefasKanban rows={[row({ id: "t-1", status: "aberta" })]} {...props} />
    );
    await soltar("t-1", "em_andamento");
    expect(screen.getByTestId("kanban-coluna-em_andamento")).toHaveAttribute("data-count", "1");

    // Filtro/escopo trocou ou tarefa criada no modal: o quadro tem de refletir as rows novas.
    rerender(
      <TarefasKanban
        rows={[
          row({ id: "t-1", status: "em_andamento" }),
          row({ id: "t-2", status: "aberta", titulo: "Criada no modal" }),
        ]}
        {...props}
      />
    );
    expect(screen.getByText("Criada no modal")).toBeInTheDocument();
    expect(screen.getByTestId("kanban-coluna-aberta")).toHaveAttribute("data-count", "1");
  });

  it("G9: após 'A coluna mudou', as rows revalidadas aparecem (rollback não as esconde)", async () => {
    const falha = vi.fn(async () => ({
      ok: false as const,
      error: "A coluna mudou — recarregue o quadro.",
    }));
    const props = { moverAction: falha, carregarDetalhe, membros };
    const { rerender } = render(
      <TarefasKanban
        rows={[
          row({ id: "a", status: "aberta", posicao: 65536 }),
          row({ id: "b", status: "aberta", posicao: 131072 }),
        ]}
        {...props}
      />
    );
    await soltar("a", "b");
    expect(screen.getByRole("alert")).toHaveTextContent("A coluna mudou");

    rerender(
      <TarefasKanban
        rows={[
          row({ id: "a", status: "aberta", posicao: 65536 }),
          row({ id: "b", status: "concluida", posicao: 65536 }),
          row({ id: "c", status: "aberta", posicao: 98304, titulo: "Nova do servidor" }),
        ]}
        {...props}
      />
    );
    expect(screen.getByText("Nova do servidor")).toBeInTheDocument();
    expect(screen.getByTestId("kanban-coluna-concluida")).toHaveAttribute("data-count", "1");
    expect(screen.getByTestId("kanban-coluna-aberta")).toHaveAttribute("data-count", "2");
  });

  it("botão + Nova tarefa abre o modal em modo criação (rework 0043)", async () => {
    render(
      <TarefasKanban
        rows={[]}
        moverAction={moverAction}
        carregarDetalhe={carregarDetalhe}
        membros={membros}
      />
    );
    screen.getByTestId("btn-nova-tarefa").click();
    await vi.waitFor(() => {
      expect(screen.getByTestId("modal-content")).toBeInTheDocument();
    });
    expect(screen.getByTestId("tarefa-form")).toBeInTheDocument();
  });
});

describe("TarefasKanban — leitor (T-214 D2)", () => {
  const props = {
    rows: [row({ id: "t-1", status: "aberta", titulo: "Conferir NF 123" })],
    moverAction: vi.fn(async () => ({ ok: true, id: "t-1" })),
    carregarDetalhe: vi.fn(async (id: string) => ({ ok: true as const, detalhe: detalheDe(id) })),
    membros: [{ user_id: "u-1", nome: "Ana", email: "ana@x.com", role: "admin" }],
  };

  it("leitor nao ve '+ Nova tarefa' mas ve o quadro", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <TarefasKanban {...props} />
      </PodeEscreverProvider>
    );
    expect(screen.queryByTestId("btn-nova-tarefa")).toBeNull();
    expect(screen.getByText("Conferir NF 123")).toBeInTheDocument();
  });

  it("quem escreve ve '+ Nova tarefa'", () => {
    render(
      <PodeEscreverProvider podeEscrever={true}>
        <TarefasKanban {...props} />
      </PodeEscreverProvider>
    );
    expect(screen.getByTestId("btn-nova-tarefa")).toBeInTheDocument();
  });

  it("acessibilidade: o cartão clicável do leitor não se declara desabilitado (o arrasto é que fica desligado)", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <TarefasKanban {...props} />
      </PodeEscreverProvider>
    );
    const cartao = screen.getByTestId("kanban-card-t-1");
    expect(cartao).toHaveAttribute("role", "button");
    expect(cartao.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("acessibilidade: o cartão de quem escreve também não leva aria-disabled='true'", () => {
    render(
      <PodeEscreverProvider podeEscrever={true}>
        <TarefasKanban {...props} />
      </PodeEscreverProvider>
    );
    expect(screen.getByTestId("kanban-card-t-1").getAttribute("aria-disabled")).not.toBe("true");
  });
});
