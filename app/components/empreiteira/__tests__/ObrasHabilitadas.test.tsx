/**
 * T-250.2e — seção "Obras habilitadas" no cadastro da empreiteira (DECISÃO-75):
 * lista as habilitações com vigência/situação; habilita em obra, edita a
 * vigência e encerra (fim = hoje). Controles só para quem administra a obra.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { ObrasHabilitadas } from "../ObrasHabilitadas";
import type { HabilitacaoRow } from "@/lib/empreiteira/habilitacao_schema";

const h = vi.hoisted(() => ({
  habilitar: vi.fn(),
  atualizar: vi.fn(),
  encerrar: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/lib/empreiteira/habilitacao_actions", () => ({
  habilitarEmpreiteiraAction: (p: unknown, fd: FormData) => h.habilitar(p, fd),
  atualizarHabilitacaoAction: (p: unknown, fd: FormData) => h.atualizar(p, fd),
  encerrarHabilitacaoAction: (id: string) => h.encerrar(id),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));

const HOJE = "2026-12-10";
const linha = (o: Partial<HabilitacaoRow>): HabilitacaoRow => ({
  id: "h-1", obra_id: "obra-1", obra_nome: "Obra Norte", contrato_numero: "CT-9",
  data_inicio: "2026-12-01", data_fim: null, ativa: true, excluido_em: null, ...o,
});
const OBRAS = [{ id: "obra-1", nome: "Obra Norte" }, { id: "obra-2", nome: "Obra Sul" }];

beforeEach(() => {
  vi.clearAllMocks();
  h.habilitar.mockResolvedValue({ ok: true, id: "h-9" });
  h.atualizar.mockResolvedValue({ ok: true, id: "h-1" });
  h.encerrar.mockResolvedValue({ ok: true, id: "h-1" });
});

function renderizar(over: Partial<React.ComponentProps<typeof ObrasHabilitadas>> = {}) {
  return render(
    <ObrasHabilitadas empreiteiraId="emp-1" habilitacoes={[linha({})]} obrasHabilitaveis={OBRAS} hoje={HOJE} {...over} />
  );
}

describe("lista", () => {
  it("mostra obra, contrato, início, fim e a situação de cada habilitação", () => {
    renderizar({
      habilitacoes: [
        linha({}),
        linha({ id: "h-2", obra_id: "obra-2", obra_nome: "Obra Sul", contrato_numero: null, data_inicio: "2026-10-01", data_fim: "2026-11-30" }),
        linha({ id: "h-3", obra_id: "obra-3", obra_nome: "Obra Leste", data_inicio: "2027-01-05", data_fim: null }),
      ],
    });
    const r1 = screen.getByTestId("habilitacao-h-1");
    expect(r1).toHaveTextContent("Obra Norte");
    expect(r1).toHaveTextContent("CT-9");
    expect(r1).toHaveTextContent("01/12/2026");
    expect(r1).toHaveTextContent(/vigente/i);
    expect(screen.getByTestId("habilitacao-h-2")).toHaveTextContent(/vencida/i);
    expect(screen.getByTestId("habilitacao-h-2")).toHaveTextContent("30/11/2026");
    expect(screen.getByTestId("habilitacao-h-3")).toHaveTextContent(/futura/i);
  });
  it("sem habilitações mostra aviso", () => {
    renderizar({ habilitacoes: [] });
    expect(screen.getByText(/nenhuma obra habilitada/i)).toBeInTheDocument();
  });
});

describe("permissão: os controles só aparecem para quem administra a obra", () => {
  it("sem nenhuma obra administrável: só leitura (sem Habilitar, Editar nem Encerrar)", () => {
    renderizar({ obrasHabilitaveis: [] });
    expect(screen.queryByRole("button", { name: /habilitar em obra/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /encerrar habilitação/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("habilitacao-h-1")).toBeInTheDocument();
  });
  it("gestor de uma obra só edita/encerra as habilitações DAQUELA obra", () => {
    renderizar({
      habilitacoes: [linha({}), linha({ id: "h-2", obra_id: "obra-alheia", obra_nome: "Obra Alheia" })],
      obrasHabilitaveis: [{ id: "obra-1", nome: "Obra Norte" }],
    });
    expect(within(screen.getByTestId("habilitacao-h-1")).getByRole("button", { name: /encerrar habilitação/i })).toBeInTheDocument();
    expect(within(screen.getByTestId("habilitacao-h-2")).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("habilitar em obra", () => {
  it("o select só tem as obras que o usuário administra; início obrigatório; fim e contrato opcionais", async () => {
    renderizar({ habilitacoes: [] });
    const sel = screen.getByLabelText(/obra \*/i) as HTMLSelectElement;
    expect(within(sel).getAllByRole("option").map((o) => o.textContent)).toEqual(["Selecione…", "Obra Norte", "Obra Sul"]);
    fireEvent.change(sel, { target: { value: "obra-2" } });
    fireEvent.change(screen.getByLabelText(/início da vigência \*/i), { target: { value: "2026-12-15" } });
    fireEvent.change(screen.getByLabelText(/contrato/i), { target: { value: "CT-77" } });
    fireEvent.click(screen.getByRole("button", { name: /habilitar em obra/i }));
    await waitFor(() => expect(h.habilitar).toHaveBeenCalled());
    const fd = h.habilitar.mock.calls[0][1] as FormData;
    expect(fd.get("empreiteira_id")).toBe("emp-1");
    expect(fd.get("obra_id")).toBe("obra-2");
    expect(fd.get("data_inicio")).toBe("2026-12-15");
    expect(fd.get("data_fim")).toBe("");
    expect(fd.get("contrato_numero")).toBe("CT-77");
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });
  it("erro do servidor (vínculo repetido) aparece na tela e não atualiza a lista", async () => {
    h.habilitar.mockResolvedValue({ ok: false, error: "Esta empreiteira já está habilitada nesta obra; edite a vigência." });
    renderizar({ habilitacoes: [] });
    fireEvent.change(screen.getByLabelText(/obra \*/i), { target: { value: "obra-1" } });
    fireEvent.change(screen.getByLabelText(/início da vigência \*/i), { target: { value: "2026-12-15" } });
    fireEvent.click(screen.getByRole("button", { name: /habilitar em obra/i }));
    expect(await screen.findByText(/já está habilitada nesta obra; edite a vigência/i)).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

describe("editar vigência e encerrar", () => {
  it("Editar abre início, fim e contrato da MESMA habilitação e grava por atualizar (não cria outra)", async () => {
    renderizar();
    fireEvent.click(within(screen.getByTestId("habilitacao-h-1")).getByRole("button", { name: /editar/i }));
    const caixa = screen.getByTestId("habilitacao-edicao-h-1");
    fireEvent.change(within(caixa).getByLabelText(/fim da vigência/i), { target: { value: "2026-12-31" } });
    fireEvent.click(within(caixa).getByRole("button", { name: /salvar vigência/i }));
    await waitFor(() => expect(h.atualizar).toHaveBeenCalled());
    const fd = h.atualizar.mock.calls[0][1] as FormData;
    expect(fd.get("habilitacao_id")).toBe("h-1");
    expect(fd.get("data_inicio")).toBe("2026-12-01");
    expect(fd.get("data_fim")).toBe("2026-12-31");
    expect(h.habilitar).not.toHaveBeenCalled();
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });
  it("Encerrar habilitação chama a action com o id e atualiza a lista (não apaga)", async () => {
    renderizar();
    fireEvent.click(within(screen.getByTestId("habilitacao-h-1")).getByRole("button", { name: /encerrar habilitação/i }));
    await waitFor(() => expect(h.encerrar).toHaveBeenCalledWith("h-1"));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });
  it("habilitação já vencida ou encerrada não oferece Encerrar (só Editar)", () => {
    renderizar({ habilitacoes: [linha({ data_fim: "2026-11-30" })] });
    const r = screen.getByTestId("habilitacao-h-1");
    expect(within(r).queryByRole("button", { name: /encerrar habilitação/i })).not.toBeInTheDocument();
    expect(within(r).getByRole("button", { name: /editar/i })).toBeInTheDocument();
  });
  it("erro ao salvar a edição aparece DENTRO do formulário de edição (e fica fora do de habilitar)", async () => {
    h.atualizar.mockResolvedValue({ ok: false, error: "Falha ao salvar a habilitação.", fieldErrors: { data_fim: "O fim da vigência não pode ser antes do início" } });
    renderizar();
    fireEvent.click(within(screen.getByTestId("habilitacao-h-1")).getByRole("button", { name: /editar/i }));
    const caixa = screen.getByTestId("habilitacao-edicao-h-1");
    fireEvent.click(within(caixa).getByRole("button", { name: /salvar vigência/i }));
    expect(await within(caixa).findByText("Falha ao salvar a habilitação.")).toBeInTheDocument();
    expect(within(caixa).getByText(/não pode ser antes do início/i)).toBeInTheDocument();
    expect(within(screen.getByTestId("form-habilitar")).queryByText(/falha ao salvar/i)).not.toBeInTheDocument();
  });
  it("erro do formulário de habilitar não aparece no de edição aberto", async () => {
    h.habilitar.mockResolvedValue({ ok: false, error: "Esta empreiteira já está habilitada nesta obra; edite a vigência." });
    renderizar();
    fireEvent.click(within(screen.getByTestId("habilitacao-h-1")).getByRole("button", { name: /editar/i }));
    const novo = screen.getByTestId("form-habilitar");
    fireEvent.change(within(novo).getByLabelText(/obra \*/i), { target: { value: "obra-1" } });
    fireEvent.change(within(novo).getByLabelText(/início da vigência \*/i), { target: { value: "2026-12-15" } });
    fireEvent.click(within(novo).getByRole("button", { name: /habilitar em obra/i }));
    expect(await within(novo).findByText(/já está habilitada/i)).toBeInTheDocument();
    expect(within(screen.getByTestId("habilitacao-edicao-h-1")).queryByText(/já está habilitada/i)).not.toBeInTheDocument();
  });
  it("erro ao encerrar aparece na tela, na linha da habilitação", async () => {
    h.encerrar.mockResolvedValue({ ok: false, error: "Você não pode encerrar." });
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: /encerrar habilitação/i }));
    expect(await within(screen.getByTestId("habilitacao-h-1")).findByText("Você não pode encerrar.")).toBeInTheDocument();
  });
});
