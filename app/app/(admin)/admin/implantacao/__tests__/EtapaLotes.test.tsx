import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { EtapaLotes } from "../EtapaLotes";
import { verificarParticao } from "@/lib/domain/malha/particao";
import type { LoteComFaixas, MarcoParticao } from "@/lib/malha/queries";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
  usePathname: () => "/admin/implantacao",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../MalhaPreviewMapa", () => ({
  MalhaPreviewMapa: ({ pontos }: { pontos: { grupo?: string | null }[] }) => (
    <div data-testid="mapa">{pontos.filter((p) => p.grupo === null).length} sem lote</div>
  ),
}));

const adicionarMock = vi.fn();
const removerMock = vi.fn();
vi.mock("@/lib/admin/lote/faixa_actions", () => ({
  adicionarFaixaLoteAction: (i: unknown) => adicionarMock(i),
  removerFaixaLoteAction: (id: string) => removerMock(id),
}));
vi.mock("@/lib/admin/lote/actions", () => ({ criarLoteConcessaoAction: vi.fn() }));

const concessao = { id: "c1", nome: "Concessão Demo" };

const marcos: MarcoParticao[] = Array.from({ length: 11 }, (_, i) => ({
  rodovia: "BR-116/BA",
  km: i / 10,
  rodovia_coincidente: null,
  km_coincidente: null,
  lon: -39,
  lat: -9 - i / 1000,
}));

function lotesCom(faixas: LoteComFaixas["faixas"]): LoteComFaixas[] {
  return [{ id: "l1", codigo: "L001", descricao: "Lote norte", faixas }];
}

function renderizar(lotes: LoteComFaixas[]) {
  const particao = verificarParticao(marcos, lotes.flatMap((l) => l.faixas.map((f) => ({ ...f, lote: l.codigo }))));
  return render(<EtapaLotes concessao={concessao} lotes={lotes} marcos={marcos} particao={particao} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  adicionarMock.mockResolvedValue({ ok: true });
  removerMock.mockResolvedValue({ ok: true });
});

describe("T-169 f5 EtapaLotes", () => {
  it("mostra cobertura parcial e a lacuna com o trecho descoberto", () => {
    renderizar(lotesCom([{ id: "f1", rodovia: "BR-116/BA", km_inicial: 0, km_final: 0.5 }]));
    expect(screen.getByTestId("cobertura-lotes")).toHaveTextContent("45,5% da malha coberta");
    expect(screen.getByTestId("cobertura-lotes")).toHaveTextContent("5 de 11 marcos");
    expect(screen.getByTestId("lacunas")).toHaveTextContent("BR-116/BA · 0+500 — 1+000 (6 marcos)");
    expect(screen.getByTestId("mapa")).toHaveTextContent("6 sem lote");
  });

  it("malha 100% coberta não lista lacunas", () => {
    renderizar(lotesCom([{ id: "f1", rodovia: "BR-116/BA", km_inicial: 0, km_final: 1 }]));
    expect(screen.getByTestId("cobertura-lotes")).toHaveTextContent("100% da malha coberta");
    expect(screen.queryByTestId("lacunas")).not.toBeInTheDocument();
  });

  it("lista as faixas do lote com extensão e remove pela action", async () => {
    renderizar(lotesCom([{ id: "f1", rodovia: "BR-116/BA", km_inicial: 0, km_final: 0.5 }]));
    const lote = screen.getByTestId("lote-L001");
    expect(within(lote).getByText("0+000 — 0+500")).toBeInTheDocument();
    fireEvent.click(within(lote).getByRole("button", { name: /Remover faixa BR-116\/BA/ }));
    await vi.waitFor(() => expect(removerMock).toHaveBeenCalledWith("f1"));
    expect(refreshMock).toHaveBeenCalled();
  });

  it("nova faixa: envia rodovia e km como digitados e mostra o erro de sobreposição", async () => {
    adicionarMock.mockResolvedValue({
      ok: false,
      error: "Trecho sobreposto.",
      fieldErrors: { km_inicial: "Parte deste trecho já pertence a outro lote (ou a outra faixa)." },
    });
    renderizar(lotesCom([]));
    fireEvent.click(screen.getByRole("button", { name: "+ Faixa" }));
    fireEvent.change(screen.getByLabelText("Km inicial"), { target: { value: "0+300" } });
    fireEvent.change(screen.getByLabelText("Km final"), { target: { value: "0+800" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar faixa" }));

    expect(await screen.findByText(/já pertence a outro lote/)).toBeInTheDocument();
    expect(adicionarMock).toHaveBeenCalledWith({
      lote_concessao_id: "l1",
      rodovia: "BR-116/BA",
      km_inicial: "0+300",
      km_final: "0+800",
    });
  });
});
