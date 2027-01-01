import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { LotesDaUsina } from "../LotesDaUsina";
import type { LoteCicloRow } from "@/lib/lote/ciclo/schema";

const abrirMock = vi.fn();
const fecharMock = vi.fn();
const reabrirMock = vi.fn();
vi.mock("@/lib/lote/ciclo/actions", () => ({
  abrirLoteAction: (i: unknown) => abrirMock(i),
  fecharLoteAction: (u: string, l: string) => fecharMock(u, l),
  reabrirLoteAction: (u: string, l: string, j: string) => reabrirMock(u, l, j),
}));
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));

const aberto: LoteCicloRow = {
  id: "l-1", codigo: "USI03-20261130-001", dataUsinagem: "2026-11-30", traco: "PD-001 · CAP 50/70",
  abertoEm: "2026-11-30T12:00:00Z", abertoPor: "Maria", fechado: false, fechadoEm: null,
  reabertoEm: null, justificativaReabertura: null, saidas: 0,
};
const fechado: LoteCicloRow = {
  ...aberto, id: "l-2", codigo: "USI03-20261129-001", dataUsinagem: "2026-11-29", fechado: true,
  fechadoEm: "2026-11-29T20:00:00Z",
};
const dosagens = [
  { id: "d-1", nome: "PD-001 · CAP 50/70 (5,2%)" },
  { id: "d-2", nome: "PD-002 · CAP 30/45 (5,0%)" },
];

const base = {
  obraId: "o-1", cadastros: [],
  usinaId: "u-1", usinaCodigo: "USI03", dosagens, hoje: "2026-12-01",
  podeAbrir: true, podeReabrir: true, lotes: [aberto, fechado],
};

beforeEach(() => {
  vi.clearAllMocks();
  abrirMock.mockResolvedValue({ ok: true, id: "l-9", codigo: "USI03-20261201-001" });
  fecharMock.mockResolvedValue({ ok: true });
  reabrirMock.mockResolvedValue({ ok: true });
});

describe("LotesDaUsina (T-250 fatia 3)", () => {
  it("lista o código, o traço, quem abriu, as saídas e o selo aberto/fechado", () => {
    render(<LotesDaUsina {...base} />);
    const linhaAberto = screen.getByTestId("lote-ciclo-l-1");
    expect(within(linhaAberto).getByText("USI03-20261130-001")).toBeInTheDocument();
    expect(within(linhaAberto).getByText("PD-001 · CAP 50/70")).toBeInTheDocument();
    expect(within(linhaAberto).getByText(/Maria/)).toBeInTheDocument();
    expect(within(linhaAberto).getByText("0 saídas")).toBeInTheDocument();
    expect(within(linhaAberto).getByText("Aberto")).toBeInTheDocument();
    expect(within(screen.getByTestId("lote-ciclo-l-2")).getByText("Fechado")).toBeInTheDocument();
  });

  it("'Aberto em' vale na data de Brasília: 01:30Z de 02/12 é 01/12 (não o dia UTC)", () => {
    render(<LotesDaUsina {...base} lotes={[{ ...aberto, abertoEm: "2026-12-02T01:30:00Z" }]} />);
    expect(within(screen.getByTestId("lote-ciclo-l-1")).getByText(/Aberto em 01\/12\/2026/)).toBeInTheDocument();
  });

  it("abre lote com o traço escolhido e a data (padrão hoje) e atualiza a tela", async () => {
    render(<LotesDaUsina {...base} />);
    expect(screen.getByLabelText("Data")).toHaveValue("2026-12-01");
    fireEvent.change(screen.getByLabelText("Traço"), { target: { value: "d-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir lote" }));
    await waitFor(() => expect(abrirMock).toHaveBeenCalledWith({ usina_id: "u-1", dosagem_id: "d-2", data: "2026-12-01" }));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(await screen.findByRole("status")).toHaveTextContent("USI03-20261201-001");
  });

  it("Abrir lote fica desabilitado sem traço escolhido", () => {
    render(<LotesDaUsina {...base} />);
    expect(screen.getByRole("button", { name: "Abrir lote" })).toBeDisabled();
  });

  it("erro ao abrir aparece e não atualiza a tela", async () => {
    abrirMock.mockResolvedValue({ ok: false, error: "Já existe lote aberto deste traço nesta usina. Feche-o antes de abrir outro." });
    render(<LotesDaUsina {...base} />);
    fireEvent.change(screen.getByLabelText("Traço"), { target: { value: "d-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir lote" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Já existe lote aberto deste traço");
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("usina sem código: avisa e não mostra o formulário de abrir", () => {
    render(<LotesDaUsina {...base} usinaCodigo={null} cadastros={[{ tipo: "usina_sem_codigo", itens: [{ id: "u-1", nome: "Usina" }], posso_resolver: false, resolvem: ["Ana"] }]} />);
    expect(screen.getByText(/Defina o código da usina/)).toBeInTheDocument();
    expect(screen.getByText("Quem resolve: Ana.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abrir lote" })).not.toBeInTheDocument();
  });

  it("sem mistura ativa: diz o que falta, com o atalho de quem resolve", () => {
    render(<LotesDaUsina {...base} dosagens={[]} cadastros={[{ tipo: "sem_mistura", itens: [], posso_resolver: true, resolvem: ["Ana"] }]} />);
    expect(screen.getByText(/Não há mistura \(traço\) aprovada/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir os estudos" })).toHaveAttribute("href", "/estudos");
  });

  it("sem permissão de abrir: sem formulário e sem Fechar", () => {
    render(<LotesDaUsina {...base} podeAbrir={false} />);
    expect(screen.queryByRole("button", { name: "Abrir lote" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
  });

  it("Fechar só no lote aberto; chama a action e atualiza", async () => {
    render(<LotesDaUsina {...base} />);
    expect(within(screen.getByTestId("lote-ciclo-l-2")).queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("lote-ciclo-l-1")).getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(fecharMock).toHaveBeenCalledWith("u-1", "l-1"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("Reabrir só no fechado e só para quem pode; exige justificativa", async () => {
    const { rerender } = render(<LotesDaUsina {...base} podeReabrir={false} />);
    expect(screen.queryByRole("button", { name: "Reabrir" })).not.toBeInTheDocument();
    rerender(<LotesDaUsina {...base} />);
    expect(within(screen.getByTestId("lote-ciclo-l-1")).queryByRole("button", { name: "Reabrir" })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId("lote-ciclo-l-2")).getByRole("button", { name: "Reabrir" }));
    const confirmar = screen.getByRole("button", { name: "Confirmar reabertura" });
    expect(confirmar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Justificativa da reabertura"), { target: { value: "Faltou lançar uma carga" } });
    fireEvent.click(confirmar);
    await waitFor(() => expect(reabrirMock).toHaveBeenCalledWith("u-1", "l-2", "Faltou lançar uma carga"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("lote reaberto mostra a justificativa", () => {
    render(<LotesDaUsina {...base} lotes={[{ ...aberto, reabertoEm: "2026-11-30T15:00:00Z", justificativaReabertura: "Faltou carga" }]} />);
    expect(screen.getByText(/Reaberto: Faltou carga/)).toBeInTheDocument();
  });

  it("sem lotes: mensagem vazia", () => {
    render(<LotesDaUsina {...base} lotes={[]} />);
    expect(screen.getByText("Nenhum lote nesta usina ainda.")).toBeInTheDocument();
  });
});
