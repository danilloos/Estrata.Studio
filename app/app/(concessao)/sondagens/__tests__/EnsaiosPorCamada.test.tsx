import { beforeEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ marcar: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/app/(operacao)/sondagens/testemunho_actions", () => ({ marcarCamadaEnsaiarAction: h.marcar }));

import { EnsaiosPorCamada } from "../[id]/EnsaiosPorCamada";
import { NOMES_HACHURA } from "@/components/sondagem/hachuras";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

const ens = (id: string): EnsaioListRow => ({
  id,
  data: "2026-10-01T12:00:00Z",
  familia: "solos_agregados",
  etapa: "laboratorio",
  ref_tipo: "sondagem_camada",
  ref_id: "c1",
  ref_label: null,
  tipo: "compactacao_isc_cbr",
  norma: null,
  resultado_valor: 12.5,
  resultado_unidade: "%",
  parecer: "aprovado",
  responsavel: null,
  laboratorio: null,
  criado_em: "2026-10-01T12:00:00Z",
});

const CAMADAS = [
  { id: "c1", prof_de_m: 0, prof_ate_m: 1, descricao: "Areia" },
  { id: "c2", prof_de_m: 1, prof_ate_m: 2.45, descricao: "Argila" },
];

describe("EnsaiosPorCamada", () => {
  it("lista ensaios da camada (tipo, resultado, link) e link Registrar ensaio por camada", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{ c1: [ens("e1")] }} podeEscrever />);
    const c1 = screen.getByTestId("camada-ensaios-c1");
    expect(within(c1).getByRole("link", { name: "compactacao_isc_cbr" })).toHaveAttribute("href", "/ensaios/e1");
    expect(within(c1).getByText("12,5 %")).toBeInTheDocument();
    const href = screen.getByTestId("camada-registrar-ensaio-c2").getAttribute("href")!;
    expect(href).toContain("/ensaios?action=addEnsaio&ref_tipo=sondagem_camada&ref_id=c2&ref_label=");
    expect(decodeURIComponent(href)).toContain("SP-001 · 1,00–2,45 m · Argila");
    expect(within(screen.getByTestId("camada-ensaios-c2")).getByText("Nenhum ensaio ligado.")).toBeInTheDocument();
  });

  it("leitor (podeEscrever=false) não vê nenhum link Registrar ensaio; escritor vê um por camada", () => {
    const { unmount } = render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} podeEscrever={false} />);
    expect(screen.queryByTestId("camada-registrar-ensaio-c1")).toBeNull();
    expect(screen.queryByTestId("camada-registrar-ensaio-c2")).toBeNull();
    expect(screen.queryByText(/Registrar ensaio/)).toBeNull();
    expect(screen.getByTestId("camada-ensaios-c1")).toBeInTheDocument();
    unmount();
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} podeEscrever />);
    expect(screen.getAllByText("Registrar ensaio")).toHaveLength(2);
  });

  it("escritor sem obra da concessão vê a variante (escolha a obra)", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} podeEscrever semObra />);
    expect(screen.getAllByText("Registrar ensaio (escolha a obra)")).toHaveLength(2);
  });

  it("avisa quando a leitura dos ensaios falhou", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={CAMADAS} ensaios={{}} falhou podeEscrever />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Não foi possível carregar/);
  });

  it("sem camadas orienta a lançar as camadas", () => {
    render(<EnsaiosPorCamada codigo="SP-001" camadas={[]} ensaios={{}} podeEscrever />);
    expect(screen.getByText(/Lance as camadas/)).toBeInTheDocument();
  });
});

describe("camada que não será ensaiada (testemunho, 0246)", () => {
  const LETRAS = CAMADAS.map((c, i) => ({ ...c, letra: "AB"[i] }));
  const MARCA = { motivo: "Camada fina demais", por: "Ana", em: "2026-01-22T12:00:00Z" };
  const abrir = (p: Partial<Parameters<typeof EnsaiosPorCamada>[0]> = {}) =>
    render(<EnsaiosPorCamada codigo="CPA-0001" camadas={LETRAS} ensaios={{}} podeEscrever testemunho={{ sondagemId: "s1", marcas: {} }} {...p} />);
  beforeEach(() => {
    vi.clearAllMocks();
    h.marcar.mockResolvedValue({ ok: true });
  });

  it("mostra a letra e marca com motivo", async () => {
    abrir();
    expect(within(screen.getByTestId("camada-ensaios-c1")).getByRole("heading")).toHaveTextContent("Camada A");
    fireEvent.click(screen.getByRole("button", { name: "Não ensaiar a camada B" }));
    const d = within(screen.getByRole("dialog"));
    expect(d.getByRole("button", { name: "Confirmar" })).toBeDisabled();
    fireEvent.change(d.getByLabelText(/Motivo/), { target: { value: " fina demais " } });
    fireEvent.click(d.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(h.marcar).toHaveBeenCalledWith("s1", "c2", false, "fina demais");
  });

  it("camada marcada mostra motivo, quem e quando, e volta a ser ensaiada sem motivo obrigatório", async () => {
    abrir({ testemunho: { sondagemId: "s1", marcas: { c2: MARCA } } });
    const c2 = within(screen.getByTestId("camada-ensaios-c2"));
    expect(c2.getByText(/Não será ensaiada: Camada fina demais/)).toBeInTheDocument();
    expect(c2.getByText(/Ana/)).toBeInTheDocument();
    fireEvent.click(c2.getByRole("button", { name: "Voltar a ensaiar a camada B" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(h.marcar).toHaveBeenCalledWith("s1", "c2", true, ""));
  });

  it("recusa do servidor fica no diálogo; queda da conexão vira frase", async () => {
    h.marcar.mockResolvedValueOnce({ ok: false, error: "Esta camada já tem ensaio com resultado." }).mockRejectedValueOnce(new Error("rede"));
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Não ensaiar a camada A" }));
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "m" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/já tem ensaio com resultado/);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(/Sem resposta do servidor/)).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("camada com ensaio concluído não oferece a marca, e a marca antiga some; ensaio em curso não impede", () => {
    const { unmount } = abrir({ ensaios: { c1: [ens("e1")] }, testemunho: { sondagemId: "s1", marcas: { c1: MARCA } } });
    expect(screen.queryByRole("button", { name: /camada A/ })).toBeNull();
    expect(screen.queryByText(/Não será ensaiada/)).toBeNull();
    unmount();
    abrir({ ensaios: { c1: [{ ...ens("e1"), parecer: "em_curso" }] } });
    expect(screen.getByRole("button", { name: "Não ensaiar a camada A" })).toBeInTheDocument();
  });

  it("leitor, leitura que falhou, ou furo que não é testemunho: sem botão", () => {
    for (const p of [{ podeEscrever: false }, { falhou: true }, { testemunho: undefined }]) {
      const { unmount } = abrir(p);
      expect(screen.queryByRole("button")).toBeNull();
      unmount();
    }
  });
});

describe("NOMES_HACHURA", () => {
  it("exporta os nomes do catálogo de hachuras", () => {
    expect(NOMES_HACHURA).toEqual(expect.arrayContaining(["pontos", "cruzado", "tijolo"]));
  });
});
