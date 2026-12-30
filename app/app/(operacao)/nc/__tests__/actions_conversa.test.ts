import { beforeEach, describe, expect, it, vi } from "vitest";
import { PREFIXO_OCORRENCIA_LOCALIZACAO } from "@/lib/tarefa/nc/ocorrencias";
import { conversaNcAction } from "../actions";

const h = vi.hoisted(() => ({
  getNc: vi.fn(),
  podeVerRelatorios: vi.fn(),
  getTarefaById: vi.fn(),
  listAnexosTarefa: vi.fn(),
  listMembrosObra: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  SO_CONSULTA: "so consulta",
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  requireActiveObra: vi.fn(),
  podeEscrever: vi.fn(),
  podeMoverNc: vi.fn(),
  podeGerirNc: vi.fn(),
  podeVerRelatorios: h.podeVerRelatorios,
}));
vi.mock("@/lib/tarefa/nc/queries", () => ({ getNc: h.getNc }));
vi.mock("@/lib/ficha/queries", () => ({}));
vi.mock("@/lib/tarefa/queries", () => ({ getTarefaById: h.getTarefaById, listMembrosObra: h.listMembrosObra }));
vi.mock("@/lib/tarefa/anexo/queries", () => ({ listAnexosTarefa: h.listAnexosTarefa }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const ID = "11111111-1111-4111-8111-111111111111";
const daPessoa = { id: "c1", conteudo: "Refazer na segunda." };
const doBanco = { id: "c2", conteudo: `${PREFIXO_OCORRENCIA_LOCALIZACAO} foto longe da obra` };

beforeEach(() => {
  h.getNc.mockReset().mockResolvedValue({ id: ID, obra_id: "o1" });
  h.podeVerRelatorios.mockReset().mockResolvedValue(true);
  h.getTarefaById.mockReset().mockResolvedValue({ comentarios: [daPessoa, doBanco] });
  h.listAnexosTarefa.mockReset().mockResolvedValue([{ id: "a1" }]);
  h.listMembrosObra.mockReset().mockResolvedValue([{ user_id: "u2", nome: "Ana Exemplo" }]);
});

describe("conversaNcAction", () => {
  it("traz comentários, anexos e pessoas da obra, sem as ocorrências gravadas pelo banco", async () => {
    expect(await conversaNcAction(ID)).toEqual({
      ok: true,
      comentarios: [daPessoa],
      anexos: [{ id: "a1" }],
      membros: [{ user_id: "u2", nome: "Ana Exemplo" }],
    });
    expect(h.listAnexosTarefa).toHaveBeenCalledWith(ID, "o1");
  });
  it("quem não vê os relatórios da obra não lê a conversa", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    expect(await conversaNcAction(ID)).toEqual({ ok: false });
    expect(h.getTarefaById).not.toHaveBeenCalled();
  });
  it("código inválido, NC sumida e tarefa sem leitura não trazem nada", async () => {
    expect(await conversaNcAction("x")).toEqual({ ok: false });
    h.getTarefaById.mockResolvedValue(null);
    expect(await conversaNcAction(ID)).toEqual({ ok: false });
    h.getNc.mockResolvedValue(null);
    expect(await conversaNcAction(ID)).toEqual({ ok: false });
  });
});
