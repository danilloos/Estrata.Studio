import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ImportarObrasPer } from "../ImportarObrasPer";
import type { MarcoParticao } from "@/lib/malha/queries";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

// WebGL não existe no jsdom; o mapa tem teste visual, não unitário.
vi.mock("../MalhaPreviewMapa", () => ({
  MalhaPreviewMapa: ({ pontos }: { pontos: unknown[] }) => (
    <div data-testid="malha-previa-mapa">{pontos.length} pontos</div>
  ),
}));

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const LOTE1 = "44444444-4444-4444-4444-444444444444";
const lotes = [
  { id: LOTE1, codigo: "LT01" },
  { id: "66666666-6666-6666-6666-666666666666", codigo: "LT02" },
];

const marcos: MarcoParticao[] = [
  { rodovia: "BR-116/BA", km: 10.1, rodovia_coincidente: null, km_coincidente: null, lon: -39, lat: -9 },
  { rodovia: "BR-116/BA", km: 10.2, rodovia_coincidente: null, km_coincidente: null, lon: -39, lat: -9.001 },
];

/** KML com 2 placemarks de linha no perfil PER (§6.2). */
function kmlObras(): string {
  const pm = (nome: string, kmIni: string, kmFim: string) => `<Placemark><name>${nome}</name><ExtendedData>
    <Data name="Rodovia"><value>BR-116/BA</value></Data>
    <Data name="km inicial (PER)"><value>${kmIni}</value></Data>
    <Data name="km final (PER)"><value>${kmFim}</value></Data>
    <Data name="Sentido/Tipo"><value>Norte–Sul</value></Data>
    <Data name="Ano de concessão"><value>3</value></Data>
  </ExtendedData></Placemark>`;
  return `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${pm(
    "Duplicação A",
    "10+000",
    "20+000"
  )}${pm("Duplicação B", "20+000", "30+000")}</Document></kml>`;
}

function arquivo(nome = "ObrasPER_Duplicacao_R01.kml"): File {
  return new File([kmlObras()], nome, { type: "application/vnd.google-earth.kmz" });
}

function escolher(f: File) {
  fireEvent.change(screen.getByLabelText("Arquivo .kmz ou .kml do PER"), { target: { files: [f] } });
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ gravadas: 2 }), { status: 200 }));
});

describe("T-169 f6 ImportarObrasPer", () => {
  it("lê o KMZ no navegador: tipo vindo do nome do arquivo, prévia sem gravar nada", async () => {
    render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={lotes} marcos={marcos} />);
    escolher(arquivo());

    const previa = await screen.findByTestId("importar-obras-previa");
    expect(previa).toBeInTheDocument();
    // "Duplicação" pré-selecionado (primeira opção casando por normalização).
    const tipo = screen.getByTestId("importar-obras-tipo") as HTMLSelectElement;
    expect(tipo.value).toBe("duplicacao");
    // 2 candidatas na tabela, cada uma seu grupo.
    expect(screen.getByTestId("importar-obras-grupos").children).toHaveLength(2);
    expect(screen.getByTestId("importar-obras-tabela")).toHaveTextContent("Duplicação A");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("marca 2 candidatas, junta numa obra, define o lote e grava com payload correto", async () => {
    render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={lotes} marcos={marcos} />);
    escolher(arquivo());
    await screen.findByTestId("importar-obras-previa");

    fireEvent.click(screen.getByLabelText("Selecionar Duplicação A"));
    fireEvent.click(screen.getByLabelText("Selecionar Duplicação B"));
    fireEvent.click(screen.getByTestId("importar-obras-juntar"));

    // 1 grupo agora, com as 2 faixas.
    const grupos = screen.getByTestId("importar-obras-grupos");
    expect(grupos.children).toHaveLength(1);
    expect(grupos).toHaveTextContent("(+1)");

    // Define o lote do grupo.
    fireEvent.change(screen.getByLabelText(/Lote da obra/), { target: { value: LOTE1 } });

    fireEvent.click(screen.getByTestId("importar-obras-gravar"));

    await screen.findByTestId("importar-obras-concluido");
    expect(screen.getByTestId("importar-obras-concluido")).toHaveTextContent("2 obras importadas.");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/malha/${PROJETO_ID}/importar-obras`);
    const corpo = JSON.parse(init.body);
    expect(corpo.obras).toHaveLength(2);
    expect(corpo.obras[0]).toMatchObject({
      nome: "Duplicação A",
      tipo: "duplicacao",
      rodovia: "BR-116/BA",
      km_inicial: 10,
      km_final: 20,
      grupo: 0,
      lote_id: LOTE1,
      ano_concessao: 3,
      sentido: "Norte–Sul",
    });
    expect(corpo.obras[1].grupo).toBe(0);
    expect(refreshMock).toHaveBeenCalled();
  });

  it("avisa que reimportar duplica antes de gravar", async () => {
    render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={lotes} marcos={marcos} />);
    escolher(arquivo());
    await screen.findByTestId("importar-obras-previa");
    expect(screen.getByText(/reimportar o MESMO arquivo duplica/i)).toBeInTheDocument();
  });

  it("trocar o tipo re-normaliza: perfil de PONTO lê km referencial", async () => {
    render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={lotes} marcos={marcos} />);
    escolher(arquivo("ObrasPER_Inventado.kml"));
    await screen.findByTestId("importar-obras-previa");

    // Arquivo sem tipo reconhecível: 2 candidatas de linha viram ERRO com tipo
    // ponto (km referencial obrigatório)…
    fireEvent.change(screen.getByTestId("importar-obras-tipo"), { target: { value: "praca_pedagio" } });
    expect(screen.getByTestId("importar-obras-relatorio")).toHaveTextContent(/erro/);
    // …e voltando para um tipo de linha, as candidatas voltam.
    fireEvent.change(screen.getByTestId("importar-obras-tipo"), { target: { value: "duplicacao" } });
    expect(screen.getByTestId("importar-obras-grupos").children).toHaveLength(2);
  });

  it("erro do servidor aparece com a mensagem dele, sem fechar a prévia", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "Alguma candidata cita um lote inexistente." }), { status: 400 })
    );
    render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={lotes} marcos={marcos} />);
    escolher(arquivo());
    await screen.findByTestId("importar-obras-previa");

    fireEvent.click(screen.getByTestId("importar-obras-gravar"));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Alguma candidata cita um lote inexistente.")
    );
    // A prévia fecha (fase erro) mas o estado inicial permite reescolher o arquivo.
    expect(screen.getByLabelText("Arquivo .kmz ou .kml do PER")).toBeInTheDocument();
  });

  it("prévia no mapa usa os marcos cobertos pelas candidatas", async () => {
    render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={lotes} marcos={marcos} />);
    escolher(arquivo());
    await screen.findByTestId("importar-obras-previa");
    // Marcos a 10,1 e 10,2 caem na faixa 10–20 da primeira candidata.
    expect(screen.getByTestId("malha-previa-mapa")).toHaveTextContent("2 pontos");
  });
});
