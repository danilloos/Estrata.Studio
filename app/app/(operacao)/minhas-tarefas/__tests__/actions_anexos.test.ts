import { describe, it, expect, vi, beforeEach } from "vitest";
import { anexarArquivoTarefaAction, excluirAnexoTarefaAction } from "@/lib/tarefa/actions";
import { carregarDetalheTarefaAction } from "../actions";

const requireUser = vi.fn();
const getTarefaById = vi.fn();
const anexarArquivoTarefa = vi.fn();
const excluirAnexoTarefa = vi.fn();
const listAnexosTarefa = vi.fn();
const revalidatePath = vi.fn();

vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta", requireUser: () => requireUser(), requireActiveObra: vi.fn() }));
vi.mock("@/lib/tarefa/queries", () => ({
  arquivarTarefa: vi.fn(),
  createTarefa: vi.fn(),
  getTarefaById: (id: string) => getTarefaById(id),
  updateTarefa: vi.fn(),
  updateTarefaStatus: vi.fn(),
  reordenarTarefa: vi.fn(),
  lerPosicoesTarefas: vi.fn(),
  rebalancearColunaTarefa: vi.fn(),
}));
vi.mock("@/lib/tarefa/anexo/queries", () => ({
  anexarArquivoTarefa: (a: unknown) => anexarArquivoTarefa(a),
  excluirAnexoTarefa: (id: string) => excluirAnexoTarefa(id),
  listAnexosTarefa: (id: string, obra: string) => listAnexosTarefa(id, obra),
}));
vi.mock("@/lib/tarefa/subtarefa/queries", () => ({
  createSubtarefa: vi.fn(),
  excluirSubtarefa: vi.fn(),
  toggleSubtarefa: vi.fn(),
}));
vi.mock("@/lib/tarefa/comentario/queries", () => ({ createComentario: vi.fn() }));
vi.mock("@/lib/tarefa/promoter", () => ({ delegarPendencia: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidatePath(p) }));

const TAREFA = "11111111-1111-4111-8111-111111111111";
const ANEXO = "55555555-5555-4555-8555-555555555555";
const OBRA = "44444444-4444-4444-8444-444444444444";

function form(arquivo: File | null, tarefaId = TAREFA): FormData {
  const fd = new FormData();
  fd.set("tarefa_id", tarefaId);
  if (arquivo) fd.set("arquivo", arquivo);
  return fd;
}
const pdf = (tamanho = 64) =>
  new File([new TextEncoder().encode("%PDF-1.7".padEnd(tamanho, " "))], "laudo.pdf", {
    type: "application/pdf",
  });

beforeEach(() => {
  requireUser.mockReset().mockResolvedValue({ id: "user-1" });
  getTarefaById.mockReset();
  anexarArquivoTarefa.mockReset().mockResolvedValue({ ok: true });
  excluirAnexoTarefa.mockReset().mockResolvedValue({ ok: true });
  listAnexosTarefa.mockReset().mockResolvedValue([]);
  revalidatePath.mockReset();
});

describe("anexarArquivoTarefaAction (T-172 f2)", () => {
  it("anexa PDF válido com o mime detectado pelo conteúdo", async () => {
    const r = await anexarArquivoTarefaAction(form(pdf()));

    expect(r).toEqual({ ok: true, id: TAREFA });
    expect(anexarArquivoTarefa).toHaveBeenCalledWith(
      expect.objectContaining({ tarefaId: TAREFA, mime: "application/pdf" })
    );
    expect(revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });

  it("recusa HTML disfarçado de PDF sem tocar no storage", async () => {
    const falso = new File(["<html><script>alert(1)</script></html>"], "laudo.pdf", {
      type: "application/pdf",
    });

    const r = await anexarArquivoTarefaAction(form(falso));

    expect(r).toMatchObject({ ok: false });
    expect(r && !r.ok && r.error).toMatch(/Tipo de arquivo não aceito/);
    expect(anexarArquivoTarefa).not.toHaveBeenCalled();
  });

  it("recusa arquivo acima de 10 MB", async () => {
    const r = await anexarArquivoTarefaAction(form(pdf(10 * 1024 * 1024 + 1)));

    expect(r && !r.ok && r.error).toMatch(/10 MB/);
    expect(anexarArquivoTarefa).not.toHaveBeenCalled();
  });

  it("recusa sem arquivo ou com tarefa inválida", async () => {
    expect(await anexarArquivoTarefaAction(form(null))).toMatchObject({ ok: false });
    expect(await anexarArquivoTarefaAction(form(pdf(), "nao-e-uuid"))).toMatchObject({ ok: false });
    expect(anexarArquivoTarefa).not.toHaveBeenCalled();
  });

  it("devolve o erro da camada de dados", async () => {
    anexarArquivoTarefa.mockResolvedValue({ ok: false, error: "Falha no upload do arquivo." });

    expect(await anexarArquivoTarefaAction(form(pdf()))).toEqual({
      ok: false,
      error: "Falha no upload do arquivo.",
    });
  });
});

describe("excluirAnexoTarefaAction (T-172 f2)", () => {
  it("exclui e revalida", async () => {
    expect(await excluirAnexoTarefaAction(ANEXO)).toEqual({ ok: true, id: ANEXO });
    expect(excluirAnexoTarefa).toHaveBeenCalledWith(ANEXO);
    expect(revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });

  it("repassa a recusa da RLS (não é autor nem gestor)", async () => {
    excluirAnexoTarefa.mockResolvedValue({ ok: false, error: "Só quem enviou…" });

    expect(await excluirAnexoTarefaAction(ANEXO)).toEqual({ ok: false, error: "Só quem enviou…" });
  });

  it("id inválido não chega ao banco", async () => {
    expect(await excluirAnexoTarefaAction("x")).toMatchObject({ ok: false });
    expect(excluirAnexoTarefa).not.toHaveBeenCalled();
  });
});

describe("carregarDetalheTarefaAction com anexos (T-172 f2)", () => {
  it("anexa a lista de anexos ao detalhe usando a obra da tarefa", async () => {
    getTarefaById.mockResolvedValue({ tarefa: { id: TAREFA, obra_id: OBRA } });
    listAnexosTarefa.mockResolvedValue([{ id: ANEXO }]);

    const r = await carregarDetalheTarefaAction(TAREFA);

    expect(listAnexosTarefa).toHaveBeenCalledWith(TAREFA, OBRA);
    expect(r).toMatchObject({ ok: true, detalhe: { anexos: [{ id: ANEXO }] } });
  });
});
