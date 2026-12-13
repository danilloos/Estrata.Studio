import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EtapaObras } from "../EtapaObras";
import type { LoteComFaixas, MarcoParticao, ObraComFaixas, TipoObraCliente } from "@/lib/malha/queries";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

const recalcularMock = vi.fn();
vi.mock("@/lib/admin/obra/actions", () => ({
  recalcularNomesObrasAction: (...a: unknown[]) => recalcularMock(...a),
}));

const adicionarMock = vi.fn();
const removerMock = vi.fn();
vi.mock("@/lib/admin/obra/faixa_actions", () => ({
  adicionarFaixaObraAction: (...a: unknown[]) => adicionarMock(...a),
  removerFaixaObraAction: (...a: unknown[]) => removerMock(...a),
}));

vi.mock("../MalhaPreviewMapa", () => ({
  MalhaPreviewMapa: ({ pontos }: { pontos: unknown[] }) => (
    <div data-testid="malha-previa-mapa">{pontos.length} pontos</div>
  ),
}));

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const LOTE1 = "44444444-4444-4444-4444-444444444444";

const concessao = { id: PROJETO_ID, nome: "Concessionária Teste" };

const lotes: LoteComFaixas[] = [
  {
    id: LOTE1,
    codigo: "LT01",
    descricao: "Lote 1",
    faixas: [{ id: "f1", rodovia: "BR-116/BA", km_inicial: 0, km_final: 100 }],
  },
];

const tiposCliente: TipoObraCliente[] = [
  { id: "77777777-7777-7777-7777-777777777777", codigo: "viaduto_urbano", nome: "Viaduto urbano", familia: "melhorias" },
];

function obra(over: Partial<ObraComFaixas> = {}): ObraComFaixas {
  return {
    id: "aaaaaaaa-0000-0000-0000-000000000001",
    nome: "Duplicação km 10–20",
    codigo: null,
    tipo_catalogo: "duplicacao",
    tipo_cliente_id: null,
    tipo_cliente_nome: null,
    ano_concessao: 3,
    lote_concessao_id: LOTE1,
    faixas: [
      { id: "fa1", ordem: 1, rodovia: "BR-116/BA", km_inicial: 10, km_final: 20, sentido: "Norte–Sul" },
    ],
    trechos: [],
    ...over,
  };
}

const marcos: MarcoParticao[] = [
  { rodovia: "BR-116/BA", km: 10.1, rodovia_coincidente: null, km_coincidente: null, lon: -39, lat: -9 },
  { rodovia: "BR-116/BA", km: 50, rodovia_coincidente: null, km_coincidente: null, lon: -39, lat: -9.1 },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("T-208 EtapaObras — Recalcular nomes das obras", () => {
  function renderEtapa() {
    render(<EtapaObras concessao={concessao} obras={[obra()]} tiposCliente={tiposCliente} lotes={lotes} marcos={marcos} />);
  }

  it("chama a action da concessão e mostra as obras renomeadas (plural pt-BR)", async () => {
    recalcularMock.mockResolvedValue({ ok: true, renomeadas: 12 });
    renderEtapa();
    fireEvent.click(screen.getByRole("button", { name: "Recalcular nomes das obras" }));
    expect(await screen.findByText("12 obras renomeadas.")).toBeInTheDocument();
    expect(recalcularMock).toHaveBeenCalledWith(PROJETO_ID);
    expect(refreshMock).toHaveBeenCalled();
  });

  it("zero mudanças: mensagem própria, sem recarregar a página", async () => {
    recalcularMock.mockResolvedValue({ ok: true, renomeadas: 0 });
    renderEtapa();
    fireEvent.click(screen.getByRole("button", { name: "Recalcular nomes das obras" }));
    expect(await screen.findByText("Nenhuma obra precisou de novo nome.")).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("falha da action aparece como alerta", async () => {
    recalcularMock.mockResolvedValue({ ok: false, error: "Sem permissão para esta operação." });
    renderEtapa();
    fireEvent.click(screen.getByRole("button", { name: "Recalcular nomes das obras" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem permissão para esta operação.");
  });
});

describe("T-169 f6 EtapaObras", () => {
  it("resumo por família e obra sem lote", () => {
    render(
      <EtapaObras
        concessao={concessao}
        obras={[
          obra(),
          obra({
            id: "aaaaaaaa-0000-0000-0000-000000000002",
            nome: "Praça km 40",
            tipo_catalogo: "praca_pedagio",
            lote_concessao_id: null,
            faixas: [{ id: "fa2", ordem: 1, rodovia: "BR-116/BA", km_inicial: 40, km_final: 40, sentido: null }],
          }),
        ]}
        tiposCliente={tiposCliente}
        lotes={lotes}
        marcos={marcos}
      />
    );
    const resumo = screen.getByTestId("obras-resumo");
    expect(resumo).toHaveTextContent("2 obras");
    expect(resumo).toHaveTextContent("Ampliação de capacidade: 1");
    expect(resumo).toHaveTextContent("Operacional: 1");
    expect(resumo).toHaveTextContent("Tipos do cliente (1)");
    // Sem aviso global quando tudo está dentro do lote.
    expect(screen.queryByTestId("obras-fora-lote")).not.toBeInTheDocument();
  });

  it("faixa fora das fatias do lote ganha o aviso (§6.3), derivado na leitura", () => {
    render(
      <EtapaObras
        concessao={concessao}
        obras={[obra({ faixas: [{ id: "fa1", ordem: 1, rodovia: "BR-116/BA", km_inicial: 90, km_final: 110, sentido: null }] })]}
        tiposCliente={tiposCliente}
        lotes={lotes}
        marcos={[]}
      />
    );
    expect(screen.getAllByTestId("fora-do-lote")).toHaveLength(1);
    expect(screen.getByTestId("obras-fora-lote")).toHaveTextContent("1 faixa fora do lote");
  });

  it("obra com tipo do cliente mostra o nome dele e a família cadastrada", () => {
    render(
      <EtapaObras
        concessao={concessao}
        obras={[obra({ tipo_catalogo: null, tipo_cliente_id: "77777777-7777-7777-7777-777777777777" })]}
        tiposCliente={tiposCliente}
        lotes={lotes}
        marcos={[]}
      />
    );
    expect(screen.getByText("Viaduto urbano")).toBeInTheDocument();
    expect(screen.getByText("Melhorias")).toBeInTheDocument();
  });

  it("card mostra lote, tipo do catálogo e o mapa com os marcos cobertos", () => {
    render(
      <EtapaObras
        concessao={concessao}
        obras={[obra()]}
        tiposCliente={[]}
        lotes={lotes}
        marcos={marcos}
      />
    );
    expect(screen.getByTestId("obra-aaaaaaaa-0000-0000-0000-000000000001")).toHaveTextContent("LT01");
    expect(screen.getByText("Duplicação")).toBeInTheDocument();
    // Marco 10,1 está na faixa 10–20; o 50 não.
    expect(screen.getByTestId("malha-previa-mapa")).toHaveTextContent("1 pontos");
  });

  it("sem obras mostra convite; sem malha não renderiza mapa", () => {
    render(<EtapaObras concessao={concessao} obras={[]} tiposCliente={[]} lotes={[]} marcos={[]} />);
    expect(screen.getByText(/Nenhuma obra cadastrada/)).toBeInTheDocument();
    expect(screen.queryByTestId("malha-previa-mapa")).not.toBeInTheDocument();
  });
});

describe("T-169 f6 FaixasDaObra (via EtapaObras)", () => {
  beforeEach(() => {
    adicionarMock.mockResolvedValue({ ok: true });
    removerMock.mockResolvedValue({ ok: true });
  });

  it("remover faixa chama a action com o id e atualiza a página", async () => {
    render(
      <EtapaObras
        concessao={concessao}
        obras={[obra()]}
        tiposCliente={[]}
        lotes={lotes}
        marcos={[]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Remover faixa BR-116\/BA/ }));
    await waitFor(() => expect(removerMock).toHaveBeenCalledWith("fa1"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("erro na remoção aparece no card, sem refresh", async () => {
    removerMock.mockResolvedValue({ ok: false, error: "Falha ao remover a faixa." });
    render(
      <EtapaObras
        concessao={concessao}
        obras={[obra()]}
        tiposCliente={[]}
        lotes={lotes}
        marcos={[]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Remover faixa BR-116\/BA/ }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Falha ao remover a faixa."));
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
