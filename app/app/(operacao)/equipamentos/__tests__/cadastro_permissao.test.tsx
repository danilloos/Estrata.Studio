/** Botão, tela de detalhe e action seguem a mesma regra da política do banco: administrador do cliente ou gestor. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ pode: vi.fn(), criar: vi.fn(), atualizar: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  podeEscrever: async () => true,
  podeGerirEquipamento: h.pode,
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/equipamento/queries", () => ({
  listEquipamentos: async () => [],
  getEquipamentoById: async () => ({ id: "e1", codigo: "EQ-000001", descricao: "Balança", marca: "Marca Exemplo", tipo: null, numero_certificado: "C-1", data_calibracao: "2026-12-01", data_validade: "2027-12-01", observacao: null, ativo: true, tipos_ensaio: ["teor_de_ligante"] }),
  createEquipamento: h.criar,
  updateEquipamento: h.atualizar,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("../EquipamentoListagem", () => ({ EquipamentoListagem: () => null }));
vi.mock("../EquipamentoFormPanel", () => ({ EquipamentoFormPanel: () => <p>formulário</p> }));
vi.mock("@/components/ui/CadastroFlutuante", () => ({ CadastroFlutuante: (p: { ctaLabel: string }) => <button>{p.ctaLabel}</button> }));
vi.mock("@/components/ui/QrCode", () => ({ QrCode: () => null }));

import EquipamentosPage from "../page";
import EquipamentoDetalhePage from "../[id]/page";
import { createEquipamentoAction, updateEquipamentoAction } from "../actions";

beforeEach(() => vi.clearAllMocks());

describe("cadastro de equipamento", () => {
  it.each([true, false])("gestor ou administrador = %s: botão e formulário seguem a permissão", async (pode) => {
    h.pode.mockResolvedValue(pode);
    const { unmount } = render(await EquipamentosPage());
    expect(screen.queryAllByText("+ Novo equipamento")).toHaveLength(pode ? 1 : 0);
    unmount();
    render(await EquipamentoDetalhePage({ params: Promise.resolve({ id: "e1" }) }));
    expect(screen.queryAllByText("formulário")).toHaveLength(pode ? 1 : 0);
    // Quem não edita lê os mesmos dados, e o nome do ensaio em vez do código interno.
    expect(screen.queryAllByText("Marca Exemplo")).toHaveLength(pode ? 0 : 1);
    expect(screen.queryAllByText("Teor de ligante")).toHaveLength(pode ? 0 : 1);
  });

  it("quem não cadastra recebe a frase clara e nada é gravado", async () => {
    h.pode.mockResolvedValue(false);
    const erro = { ok: false, error: "Só o administrador ou o gestor cadastra e edita equipamento." };
    expect(await createEquipamentoAction(null, new FormData())).toEqual(erro);
    expect(await updateEquipamentoAction(null, new FormData())).toEqual(erro);
    expect(h.criar).not.toHaveBeenCalled();
    expect(h.atualizar).not.toHaveBeenCalled();
  });
});
