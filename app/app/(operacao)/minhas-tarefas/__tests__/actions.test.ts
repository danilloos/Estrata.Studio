import { describe, it, expect, vi, beforeEach } from "vitest";
import { moverTarefaAction } from "../actions";

// --- Mocks ----------------------------------------------------------------

const requireUser = vi.fn();
const updateTarefaStatus = vi.fn();
const reordenarTarefa = vi.fn();
const lerPosicoesTarefas = vi.fn();
const rebalancearColunaTarefa = vi.fn();
const revalidatePath = vi.fn();

vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUser(),
  requireActiveObra: vi.fn(),
}));

vi.mock("@/lib/tarefa/queries", () => ({
  arquivarTarefa: vi.fn(),
  createTarefa: vi.fn(),
  getTarefaById: vi.fn(),
  updateTarefa: vi.fn(),
  updateTarefaStatus: (args: unknown) => updateTarefaStatus(args),
  reordenarTarefa: (args: unknown) => reordenarTarefa(args),
  lerPosicoesTarefas: (ids: unknown) => lerPosicoesTarefas(ids),
  rebalancearColunaTarefa: (obraId: unknown, status: unknown) =>
    rebalancearColunaTarefa(obraId, status),
}));

vi.mock("@/lib/tarefa/subtarefa/queries", () => ({
  createSubtarefa: vi.fn(),
  excluirSubtarefa: vi.fn(),
  toggleSubtarefa: vi.fn(),
}));
vi.mock("@/lib/tarefa/comentario/queries", () => ({ createComentario: vi.fn() }));
vi.mock("@/lib/tarefa/anexo/queries", () => ({
  anexarArquivoTarefa: vi.fn(),
  excluirAnexoTarefa: vi.fn(),
  listAnexosTarefa: vi.fn(),
}));
vi.mock("@/lib/tarefa/promoter", () => ({ delegarPendencia: vi.fn() }));

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));

// --- Fixtures -------------------------------------------------------------

const CARD = "11111111-1111-4111-8111-111111111111";
const ANTERIOR = "22222222-2222-4222-8222-222222222222";
const SEGUINTE = "33333333-3333-4333-8333-333333333333";
const OBRA = "44444444-4444-4444-8444-444444444444";
const COLUNA_MUDOU = "A coluna mudou — recarregue o quadro.";

function linha(id: string, status: string, posicao: number) {
  return { id, obra_id: OBRA, status, posicao };
}

beforeEach(() => {
  requireUser.mockReset().mockResolvedValue({ id: "user-1" });
  updateTarefaStatus.mockReset().mockResolvedValue({ ok: true, id: CARD });
  reordenarTarefa.mockReset().mockResolvedValue({ ok: true, id: CARD });
  lerPosicoesTarefas.mockReset().mockResolvedValue([]);
  rebalancearColunaTarefa.mockReset().mockResolvedValue(undefined);
  revalidatePath.mockReset();
});

describe("moverTarefaAction — reordenação (T-172)", () => {
  it("reordenar na coluna concluida grava só a posição, sem passar por updateTarefaStatus", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "concluida", 300000),
      linha(ANTERIOR, "concluida", 65536),
      linha(SEGUINTE, "concluida", 131072),
    ]);

    const result = await moverTarefaAction(CARD, "concluida", "concluida", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: true, id: CARD });
    expect(lerPosicoesTarefas).toHaveBeenCalledWith([CARD, ANTERIOR, SEGUINTE]);
    expect(reordenarTarefa).toHaveBeenCalledWith({ tarefaId: CARD, posicao: 98304 });
    expect(updateTarefaStatus).not.toHaveBeenCalled();
    expect(rebalancearColunaTarefa).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });

  it("mudança de coluna com vizinhos manda status e posição no mesmo updateTarefaStatus", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "em_andamento", 65536),
      linha(SEGUINTE, "concluida", 65536),
    ]);

    const result = await moverTarefaAction(CARD, "em_andamento", "concluida", {
      anteriorId: null,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: true, id: CARD });
    expect(lerPosicoesTarefas).toHaveBeenCalledWith([CARD, SEGUINTE]);
    expect(updateTarefaStatus).toHaveBeenCalledWith({
      tarefaId: CARD,
      de: "em_andamento",
      para: "concluida",
      posicao: 0,
    });
    expect(reordenarTarefa).not.toHaveBeenCalled();
  });

  it("mudança de coluna cuja posição calculada colide com a atual grava outro valor após o anterior", async () => {
    // Igual à antiga, o trigger G3 leria "status sem posição" e levaria o card ao topo.
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 196608),
      linha(ANTERIOR, "em_andamento", 131072),
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "em_andamento", {
      anteriorId: ANTERIOR,
      seguinteId: null,
    });

    expect(result).toEqual({ ok: true, id: CARD });
    const { posicao } = updateTarefaStatus.mock.calls[0][0];
    expect(posicao).not.toBe(196608);
    expect(posicao).toBeGreaterThan(131072);
  });

  it("mudança de coluna com colisão e só o seguinte continua acima do seguinte", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 0),
      linha(SEGUINTE, "em_andamento", 65536),
    ]);

    await moverTarefaAction(CARD, "aberta", "em_andamento", {
      anteriorId: null,
      seguinteId: SEGUINTE,
    });

    const { posicao } = updateTarefaStatus.mock.calls[0][0];
    expect(posicao).not.toBe(0);
    expect(posicao).toBeLessThan(65536);
  });

  it("vizinho em outra coluna => coluna desatualizada, sem escrita", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 65536),
      linha(ANTERIOR, "em_andamento", 10),
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: null,
    });

    expect(result).toEqual({ ok: false, error: COLUNA_MUDOU });
    expect(reordenarTarefa).not.toHaveBeenCalled();
    expect(updateTarefaStatus).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });

  it("vizinho ausente ou invisível pela RLS => coluna desatualizada, sem escrita", async () => {
    lerPosicoesTarefas.mockResolvedValue([linha(CARD, "aberta", 65536)]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: null,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: false, error: COLUNA_MUDOU });
    expect(reordenarTarefa).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });

  it("card fora da coluna de origem informada => coluna desatualizada", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "cancelada", 65536),
      linha(SEGUINTE, "aberta", 65536),
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: null,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: false, error: COLUNA_MUDOU });
    expect(reordenarTarefa).not.toHaveBeenCalled();
  });

  it("vizinhos fora de ordem (anterior >= seguinte) => coluna desatualizada", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 5),
      linha(ANTERIOR, "aberta", 200),
      linha(SEGUINTE, "aberta", 100),
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: false, error: COLUNA_MUDOU });
    expect(reordenarTarefa).not.toHaveBeenCalled();
  });

  it("vizinhos empatados da mesma obra => rebalanceia a coluna antes e grava entre as posições novas", async () => {
    lerPosicoesTarefas
      .mockResolvedValueOnce([
        linha(CARD, "aberta", 999),
        linha(ANTERIOR, "aberta", 100),
        linha(SEGUINTE, "aberta", 100),
      ])
      .mockResolvedValueOnce([
        linha(CARD, "aberta", 196608),
        linha(ANTERIOR, "aberta", 65536),
        linha(SEGUINTE, "aberta", 131072),
      ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: true, id: CARD });
    expect(rebalancearColunaTarefa).toHaveBeenCalledWith(OBRA, "aberta");
    expect(lerPosicoesTarefas).toHaveBeenCalledTimes(2);
    expect(reordenarTarefa).toHaveBeenCalledWith({ tarefaId: CARD, posicao: 98304 });
    expect(rebalancearColunaTarefa.mock.invocationCallOrder[0]).toBeLessThan(
      reordenarTarefa.mock.invocationCallOrder[0]
    );
  });

  it("empate da mesma obra dos vizinhos, card de outra obra (Pessoal) => rebalanceia a obra dos vizinhos", async () => {
    const OUTRA = "55555555-5555-4555-8555-555555555555";
    lerPosicoesTarefas
      .mockResolvedValueOnce([
        { ...linha(CARD, "aberta", 999), obra_id: OUTRA },
        linha(ANTERIOR, "aberta", 100),
        linha(SEGUINTE, "aberta", 100),
      ])
      .mockResolvedValueOnce([
        { ...linha(CARD, "aberta", 999), obra_id: OUTRA },
        linha(ANTERIOR, "aberta", 65536),
        linha(SEGUINTE, "aberta", 131072),
      ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: true, id: CARD });
    expect(rebalancearColunaTarefa).toHaveBeenCalledWith(OBRA, "aberta");
    expect(rebalancearColunaTarefa).not.toHaveBeenCalledWith(OUTRA, "aberta");
  });

  it("empate que o rebalanceio não desfaz => coluna desatualizada, sem escrita", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 999),
      linha(ANTERIOR, "aberta", 100),
      linha(SEGUINTE, "aberta", 100),
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: false, error: COLUNA_MUDOU });
    expect(reordenarTarefa).not.toHaveBeenCalled();
  });

  it("vizinhos empatados de obras diferentes => coluna desatualizada sem rebalancear (o quadro novo desvia do empate)", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 999),
      linha(ANTERIOR, "aberta", 100),
      { ...linha(SEGUINTE, "aberta", 100), obra_id: "55555555-5555-4555-8555-555555555555" },
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: false, error: COLUNA_MUDOU });
    expect(rebalancearColunaTarefa).not.toHaveBeenCalled();
    expect(reordenarTarefa).not.toHaveBeenCalled();
  });

  it("gap minúsculo entre vizinhos => grava o card e depois rebalanceia a coluna", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 999),
      linha(ANTERIOR, "aberta", 1),
      linha(SEGUINTE, "aberta", 1 + 1e-7),
    ]);

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: true, id: CARD });
    expect(reordenarTarefa).toHaveBeenCalledTimes(1);
    expect(rebalancearColunaTarefa).toHaveBeenCalledWith(OBRA, "aberta");
    expect(reordenarTarefa.mock.invocationCallOrder[0]).toBeLessThan(
      rebalancearColunaTarefa.mock.invocationCallOrder[0]
    );
  });

  it("falha ao gravar o card não rebalanceia nem revalida", async () => {
    lerPosicoesTarefas.mockResolvedValue([
      linha(CARD, "aberta", 999),
      linha(ANTERIOR, "aberta", 1),
      linha(SEGUINTE, "aberta", 1 + 1e-7),
    ]);
    reordenarTarefa.mockResolvedValue({ ok: false, error: "Acesso negado (RLS)" });

    const result = await moverTarefaAction(CARD, "aberta", "aberta", {
      anteriorId: ANTERIOR,
      seguinteId: SEGUINTE,
    });

    expect(result).toEqual({ ok: false, error: "Acesso negado (RLS)" });
    expect(rebalancearColunaTarefa).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("ids inválidos => erro sem tocar no banco", async () => {
    const result = await moverTarefaAction("nao-e-uuid", "aberta", "aberta", {
      anteriorId: "tambem-nao",
      seguinteId: null,
    });

    expect(result?.ok).toBe(false);
    expect(lerPosicoesTarefas).not.toHaveBeenCalled();
    expect(reordenarTarefa).not.toHaveBeenCalled();
    expect(updateTarefaStatus).not.toHaveBeenCalled();
  });

  it("coluna fora do kanban => erro sem tocar no banco", async () => {
    const result = await moverTarefaAction(CARD, "aberta", "arquivada");

    expect(result?.ok).toBe(false);
    expect(updateTarefaStatus).not.toHaveBeenCalled();
  });
});

describe("moverTarefaAction — sem vizinhos (contrato anterior)", () => {
  it("mudança de coluna só troca o status (trigger põe no topo)", async () => {
    const result = await moverTarefaAction(CARD, "aberta", "em_andamento");

    expect(result).toEqual({ ok: true, id: CARD });
    expect(updateTarefaStatus).toHaveBeenCalledWith({
      tarefaId: CARD,
      de: "aberta",
      para: "em_andamento",
    });
    expect(lerPosicoesTarefas).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });

  it("mesma coluna sem vizinhos é no-op", async () => {
    const result = await moverTarefaAction(CARD, "concluida", "concluida");

    expect(result).toEqual({ ok: true, id: CARD });
    expect(updateTarefaStatus).not.toHaveBeenCalled();
    expect(reordenarTarefa).not.toHaveBeenCalled();
  });
});
