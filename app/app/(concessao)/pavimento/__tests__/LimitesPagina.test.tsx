import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

/**
 * Página /pavimento/limites: todos veem a lista; só o administrador do cliente cadastra e edita.
 * O botão usa `podeAdministrarCliente`, a mesma função da action.
 */
const h = vi.hoisted(() => ({
  projetoId: "p1" as string | null,
  admin: false,
  limites: [] as unknown[],
  falha: false,
  salvar: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  getActiveObraContext: async () => ({ obraId: "o1", projetoId: h.projetoId }),
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: h.admin, isPlatformAdmin: false }),
  podeAdministrarCliente: (ctx: { isTenantAdmin: boolean } | null) => Boolean(ctx?.isTenantAdmin),
}));
vi.mock("@/lib/pavimento/monitoracao/queries", () => ({
  listLimites: async () => {
    if (h.falha) throw new Error("listLimites");
    return h.limites;
  },
}));
vi.mock("@/lib/pavimento/monitoracao/actions", () => ({ salvarLimiteAction: (fd: FormData) => h.salvar(fd) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));

import LimitesPagina from "../limites/page";

const LIMITE = {
  id: "00000000-0000-0000-0000-0000000000a1",
  projeto_id: "p1",
  parametro: "IRI",
  pista: "principal",
  base_m: 200,
  valor: 2.7,
  sentido_limite: "maximo",
  extensao_minima_pct: 90,
  papel: "contratual",
  vig_ini: "2027-01-01",
  vig_fim: null,
  fonte: "Contrato, anexo de exemplo",
};

const abrir = async () => render(await LimitesPagina());

beforeEach(() => {
  h.projetoId = "p1";
  h.admin = false;
  h.limites = [LIMITE];
  h.falha = false;
  h.salvar.mockReset();
  h.salvar.mockResolvedValue({ ok: true, id: LIMITE.id });
  h.refresh.mockReset();
});

describe("página /pavimento/limites", () => {
  it("lista o limite com valor, base, papel, vigência e fonte", async () => {
    await abrir();
    const linha = screen.getByRole("row", { name: /Irregularidade longitudinal/ });
    expect(within(linha).getByText("Máximo 2,70")).toBeInTheDocument();
    expect(within(linha).getByText("200 m")).toBeInTheDocument();
    expect(within(linha).getByText("Contratual")).toBeInTheDocument();
    expect(within(linha).getByText("A partir de 01/01/2027")).toBeInTheDocument();
    expect(within(linha).getByText("Contrato, anexo de exemplo")).toBeInTheDocument();
  });

  it("extensão mínima aparece como foi cadastrada, sem arredondar (95,5 não vira 96)", async () => {
    h.limites = [{ ...LIMITE, extensao_minima_pct: 95.5 }, { ...LIMITE, id: "00000000-0000-0000-0000-0000000000a2", parametro: "ATR", extensao_minima_pct: 90 }];
    await abrir();
    expect(screen.getByText("95,5%")).toBeInTheDocument();
    expect(screen.getByText("90%")).toBeInTheDocument();
    expect(screen.queryByText("96%")).toBeNull();
  });

  it("gestor não vê 'Novo limite' nem 'Editar', e a tela diz quem cadastra", async () => {
    await abrir();
    expect(screen.queryByRole("button", { name: /novo limite/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /editar/i })).toBeNull();
    expect(screen.getByText(/só o administrador do cliente/i)).toBeInTheDocument();
  });

  it("administrador do cliente vê 'Novo limite' e 'Editar'", async () => {
    h.admin = true;
    await abrir();
    expect(screen.getByRole("button", { name: /novo limite/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /editar/i })).toBeInTheDocument();
  });

  it("o cadastro manda os campos do formulário para a action e atualiza a lista", async () => {
    h.admin = true;
    h.limites = [];
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: /novo limite/i }));
    fireEvent.change(await screen.findByLabelText(/^Parâmetro/), { target: { value: "ATR" } });
    fireEvent.change(screen.getByLabelText(/^Valor do limite/), { target: { value: "12,5" } });
    fireEvent.change(screen.getByLabelText(/^Início da vigência/), { target: { value: "2027-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: /^salvar limite$/i }));
    await waitFor(() => expect(h.salvar).toHaveBeenCalled());
    const fd = h.salvar.mock.calls[0][0] as FormData;
    expect(fd.get("parametro")).toBe("ATR");
    expect(fd.get("valor")).toBe("12,5");
    expect(fd.get("vig_ini")).toBe("2027-01-01");
    expect(fd.get("id")).toBeNull();
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it("a edição mostra valor e extensão mínima com vírgula", async () => {
    h.admin = true;
    h.limites = [{ ...LIMITE, valor: 2.7, extensao_minima_pct: 95.5 }];
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: /editar/i }));
    expect(await screen.findByLabelText(/^Valor do limite/)).toHaveValue("2,7");
    expect(screen.getByLabelText(/^Extensão mínima/)).toHaveValue("95,5");
  });

  it("a edição leva o id do limite", async () => {
    h.admin = true;
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: /editar/i }));
    await screen.findByLabelText(/^Parâmetro/);
    fireEvent.click(screen.getByRole("button", { name: /^salvar limite$/i }));
    await waitFor(() => expect(h.salvar).toHaveBeenCalled());
    expect((h.salvar.mock.calls[0][0] as FormData).get("id")).toBe(LIMITE.id);
  });

  it("erro da action aparece no painel", async () => {
    h.admin = true;
    h.salvar.mockResolvedValue({ ok: false, error: "Verifique os campos.", fieldErrors: { valor: "Informe o valor." } });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: /novo limite/i }));
    await screen.findByLabelText(/^Parâmetro/);
    fireEvent.click(screen.getByRole("button", { name: /^salvar limite$/i }));
    expect(await screen.findByText("Informe o valor.")).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("lista vazia: diz por que e qual é o próximo passo", async () => {
    h.limites = [];
    await abrir();
    expect(screen.getByText("Nenhum limite cadastrado")).toBeInTheDocument();
    expect(screen.getByText(/sem limite cadastrado/i)).toBeInTheDocument();
  });

  it("erro de leitura mostra o estado de erro, nunca a lista vazia", async () => {
    h.falha = true;
    await abrir();
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível ler os limites/i);
    expect(screen.queryByText("Nenhum limite cadastrado")).toBeNull();
  });
});
