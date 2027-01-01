/** Botão, tela de detalhe e action seguem a mesma regra da política do banco: administrador do cliente ou gestor. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ pode: vi.fn(), criar: vi.fn(), atualizar: vi.fn(), habilitar: vi.fn(), ligar: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  podeEscrever: async () => true,
  podeGerirLaboratorio: h.pode,
  SO_CONSULTA: "so consulta",
  podeHabilitarLaboratorio: h.habilitar,
  obrasQuePossoGerir: async () => [],
  autorizar: async () => null,
  podeAdministrarCliente: () => false,
}));
vi.mock("@/lib/laboratorio/queries", () => ({
  listLaboratorios: async () => [],
  getLaboratorioById: async () => ({ id: "l1", nome: "Lab Exemplo", cnpj: null, tipo_dono: "concessionaria", empreiteira_id: null, empreiteira_nome: null, endereco: "Rua Exemplo, 1", municipio: null, uf: null, contato_nome: null, contato_email: null, contato_tel: null, ativo: true, tipos_ensaio: ["teor_de_ligante"], obras_habilitadas: [] }),
  createLaboratorio: h.criar,
  updateLaboratorio: h.atualizar,
  listObrasParaHabilitacao: async () => [],
  listResponsaveis: async () => [],
  setObraLaboratorio: h.ligar,
  setResponsavel: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("../LaboratorioListagem", () => ({ LaboratorioListagem: () => null }));
vi.mock("../LaboratorioFormPanel", () => ({ LaboratorioFormPanel: () => <p>formulário</p> }));
vi.mock("@/components/ui/CadastroFlutuante", () => ({ CadastroFlutuante: (p: { ctaLabel: string }) => <button>{p.ctaLabel}</button> }));
vi.mock("@/lib/empreiteira/queries", () => ({ listEmpreiteirasCRUD: async () => [] }));
vi.mock("../[id]/ResponsaveisPanel", () => ({ ResponsaveisPanel: () => null }));

import LaboratoriosPage from "../page";
import LaboratorioDetalhePage from "../[id]/page";
import { createLaboratorioAction, toggleObraLaboratorioAction, updateLaboratorioAction } from "../actions";

beforeEach(() => vi.clearAllMocks());

describe("cadastro de laboratório", () => {
  it.each([true, false])("gestor ou administrador = %s: botão e formulário seguem a permissão", async (pode) => {
    h.pode.mockResolvedValue(pode);
    const { unmount } = render(await LaboratoriosPage());
    expect(screen.queryAllByText("+ Novo laboratório")).toHaveLength(pode ? 1 : 0);
    unmount();
    render(await LaboratorioDetalhePage({ params: Promise.resolve({ id: "l1" }) }));
    expect(screen.queryAllByText("formulário")).toHaveLength(pode ? 1 : 0);
    expect(screen.queryAllByText("Rua Exemplo, 1")).toHaveLength(pode ? 0 : 1);
  });

  it("quem não cadastra recebe a frase clara e nada é gravado", async () => {
    h.pode.mockResolvedValue(false);
    const erro = { ok: false, error: "Só o administrador ou o gestor cadastra e edita laboratório." };
    expect(await createLaboratorioAction(null, new FormData())).toEqual(erro);
    expect(await updateLaboratorioAction(null, new FormData())).toEqual(erro);
    expect(h.criar).not.toHaveBeenCalled();
    expect(h.atualizar).not.toHaveBeenCalled();
  });

  it("habilitar na obra é do gestor daquela obra", async () => {
    h.habilitar.mockResolvedValue(false);
    expect(await toggleObraLaboratorioAction("l1", "o1", true)).toEqual({ ok: false, error: "Só o administrador ou o gestor da obra habilita laboratório." });
    expect(h.habilitar).toHaveBeenCalledWith("o1");
    expect(h.ligar).not.toHaveBeenCalled();
  });
});
