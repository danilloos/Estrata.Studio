import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EtapaSegmentos, EtapaRevisao } from "../EtapaSegmentos";
import type { LoteComFaixas, MarcoParticao, ObraComFaixas } from "@/lib/malha/queries";
import { verificarParticao } from "@/lib/domain/malha/particao";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

const removerMock = vi.fn();
const criarMock = vi.fn();
vi.mock("@/lib/admin/obra/segmento_actions", () => ({
  criarSegmentoWizardAction: (...a: unknown[]) => criarMock(...a),
  removerSegmentoWizardAction: (...a: unknown[]) => removerMock(...a),
}));

vi.mock("../MalhaPreviewMapa", () => ({
  MalhaPreviewMapa: ({ pontos }: { pontos: unknown[] }) => (
    <div data-testid="malha-previa-mapa">{pontos.length} pontos</div>
  ),
}));

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const LOTE1 = "44444444-4444-4444-4444-444444444444";
const concessao = { id: PROJETO_ID, nome: "Concessão Demo" };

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
      { id: "fa1", ordem: 1, rodovia: "BR-116/BA", km_inicial: 10, km_final: 20, sentido: null },
    ],
    trechos: [],
    ...over,
  };
}

const lotes: LoteComFaixas[] = [
  {
    id: LOTE1,
    codigo: "LT01",
    descricao: "Lote 1",
    faixas: [{ id: "f1", rodovia: "BR-116/BA", km_inicial: 0, km_final: 100 }],
  },
];

const marcos: MarcoParticao[] = [
  { rodovia: "BR-116/BA", km: 10.1, rodovia_coincidente: null, km_coincidente: null, lon: -39, lat: -9 },
  { rodovia: "BR-116/BA", km: 50, rodovia_coincidente: null, km_coincidente: null, lon: -39, lat: -9.1 },
];

beforeEach(() => {
  vi.clearAllMocks();
  removerMock.mockResolvedValue({ ok: true });
});

describe("T-169 f7 EtapaSegmentos", () => {
  it("resumo com N segmentos e aviso de obra sem segmento", () => {
    render(
      <EtapaSegmentos
        concessao={concessao}
        obras={[obra(), obra({ id: "aaaaaaaa-0000-0000-0000-000000000002", nome: "Praça km 40" })]}
        lotes={lotes}
        marcos={marcos}
      />
    );
    const resumo = screen.getByTestId("segmentos-resumo");
    expect(resumo).toHaveTextContent("0 segmentos");
    expect(screen.getByTestId("obras-sem-segmento")).toHaveTextContent("2 obras sem segmento");
    expect(screen.getAllByTestId("sem-segmento")).toHaveLength(2);
  });

  it("todas as obras com segmento mostra o OK", () => {
    render(
      <EtapaSegmentos
        concessao={concessao}
        obras={[
          obra({
            trechos: [
              { id: "t1", rodovia: "BR-116/BA", km_inicial: 10, km_final: 15, sentido: "Norte–Sul" },
              { id: "t2", rodovia: "BR-116/BA", km_inicial: 15, km_final: 20, sentido: null },
            ],
          }),
        ]}
        lotes={lotes}
        marcos={[]}
      />
    );
    expect(screen.getByTestId("obras-com-segmento-ok")).toBeInTheDocument();
    expect(screen.getByTestId("segmentos-resumo")).toHaveTextContent("2 segmentos");
    // Ambos dentro da faixa 10–20 da obra → sem aviso.
    expect(screen.queryByTestId(/segmento-fora-obra-/)).toBeNull();
  });

  it("segmento fora das faixas da obra ganha badge 'fora da obra' (§6.3)", () => {
    render(
      <EtapaSegmentos
        concessao={concessao}
        obras={[
          obra({
            trechos: [
              { id: "t1", rodovia: "BR-116/BA", km_inicial: 18, km_final: 25, sentido: null },
              { id: "t2", rodovia: "BR-116/BA", km_inicial: 12, km_final: 14, sentido: null },
            ],
          }),
        ]}
        lotes={lotes}
        marcos={[]}
      />
    );
    expect(screen.getByTestId("segmento-fora-obra-t1")).toHaveTextContent("fora da obra");
    expect(screen.queryByTestId("segmento-fora-obra-t2")).toBeNull();
  });

  it("remover segmento chama a action e atualiza a página", async () => {
    render(
      <EtapaSegmentos
        concessao={concessao}
        obras={[
          obra({
            trechos: [{ id: "t1", rodovia: "BR-116/BA", km_inicial: 10, km_final: 15, sentido: null }],
          }),
        ]}
        lotes={lotes}
        marcos={[]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Remover segmento BR-116\/BA/ }));
    await waitFor(() => expect(removerMock).toHaveBeenCalledWith("t1"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });
});

describe("T-169 f7 EtapaRevisao", () => {
  it("resumo com malha, cobertura, obras por família e segmentos", () => {
    const particao = verificarParticao(marcos, [
      { rodovia: "BR-116/BA", km_inicial: 0, km_final: 100, lote: "LT01" },
    ]);
    render(
      <EtapaRevisao
        concessao={concessao}
        resumo={{
          total: 5018,
          porRodovia: [{ rodovia: "BR-116/BA", marcos: 5018, kmMin: 0, kmMax: 428.93 }],
        }}
        particao={particao}
        obras={[
          obra({
            trechos: [{ id: "t2", rodovia: "BR-116/BA", km_inicial: 10, km_final: 20, sentido: null }],
          }),
          obra({
            id: "aaaaaaaa-0000-0000-0000-000000000002",
            nome: "Praça km 40",
            tipo_catalogo: "praca_pedagio",
            trechos: [{ id: "t1", rodovia: "BR-116/BA", km_inicial: 40, km_final: 40, sentido: null }],
          }),
          obra({
            id: "aaaaaaaa-0000-0000-0000-000000000003",
            nome: "Recape do cliente",
            tipo_catalogo: null,
            tipo_cliente_id: "tc1",
            trechos: [],
          }),
        ]}
        lotes={lotes}
        tiposCliente={[{ id: "tc1", codigo: "recape", nome: "Recape", familia: "restauracao" }]}
      />
    );
    const resumo = screen.getByTestId("revisao-resumo");
    // Tipo do cliente conta na família que ele declarou, não num balde à parte.
    expect(resumo).toHaveTextContent("Restauração: 1");
    expect(resumo).toHaveTextContent("5.018");
    expect(resumo).toHaveTextContent("100%");
    expect(resumo).toHaveTextContent("Ampliação de capacidade: 1");
    expect(resumo).toHaveTextContent("Operacional: 1");
    // Card de segmentos: 1 trecho por obra (2 no total).
    expect(resumo).toHaveTextContent("Segmentos2");
    // Praça km 40 com faixa da obra 10–20 → segmento fora da obra.
    expect(screen.getByTestId("revisao-avisos")).toHaveTextContent(
      "1 segmento fora das faixas da sua obra (§6.3)."
    );
  });

  it("avisos: faixa fora do lote (§6.3) e obra sem segmento", () => {
    const particao = verificarParticao(marcos, [
      { rodovia: "BR-116/BA", km_inicial: 0, km_final: 12, lote: "LT01" },
    ]);
    render(
      <EtapaRevisao
        concessao={concessao}
        resumo={{ total: 2, porRodovia: [] }}
        particao={particao}
        obras={[
          obra({
            faixas: [
              { id: "fa1", ordem: 1, rodovia: "BR-116/BA", km_inicial: 10, km_final: 20, sentido: null },
            ],
          }),
        ]}
        lotes={[
          {
            id: LOTE1,
            codigo: "LT01",
            descricao: "Lote 1",
            faixas: [{ id: "f1", rodovia: "BR-116/BA", km_inicial: 0, km_final: 12 }],
          },
        ]}
        tiposCliente={[]}
      />
    );
    const avisos = screen.getByTestId("revisao-avisos");
    expect(avisos).toHaveTextContent("1 faixa de obra fora das fatias do lote da obra (§6.3).");
    expect(avisos).toHaveTextContent("1 obra sem segmento.");
  });
});
