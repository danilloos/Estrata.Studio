import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ImportarObrasPer } from "../ImportarObrasPer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../MalhaPreviewMapa", () => ({ MalhaPreviewMapa: () => <div /> }));

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const fetchMock = vi.fn();

const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Duplicação A</name><ExtendedData>
  <Data name="Rodovia"><value>BR-116/BA</value></Data>
  <Data name="km inicial (PER)"><value>10+000</value></Data>
  <Data name="km final (PER)"><value>20+000</value></Data>
  <Data name="Sentido/Tipo"><value>Norte–Sul</value></Data>
  <Data name="Ano de concessão"><value>3</value></Data>
</ExtendedData></Placemark></Document></kml>`;

async function importar(resposta: Record<string, unknown>) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(resposta), { status: 200 }));
  render(<ImportarObrasPer projetoId={PROJETO_ID} lotes={[]} marcos={[]} />);
  fireEvent.change(screen.getByLabelText("Arquivo .kmz ou .kml do PER"), {
    target: { files: [new File([kml], "ObrasPER_Duplicacao_R01.kml")] },
  });
  await screen.findByTestId("importar-obras-previa");
  fireEvent.click(screen.getByTestId("importar-obras-gravar"));
  await screen.findByTestId("importar-obras-concluido");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("ImportarObrasPer — divisão por trecho homogêneo (T-281)", () => {
  it("diz quantas obras foram divididas e em quantas", async () => {
    await importar({ gravadas: 5, divididas: 2, pedacos: 5 });
    expect(screen.getByTestId("importar-obras-divisao")).toHaveTextContent(
      "2 obras atravessavam trechos homogêneos e foram divididas em 5."
    );
  });

  it("singular", async () => {
    await importar({ gravadas: 1, divididas: 1, pedacos: 2 });
    expect(screen.getByTestId("importar-obras-divisao")).toHaveTextContent(
      "1 obra atravessava trechos homogêneos e foi dividida em 2."
    );
  });

  it("sem obra dividida, a frase não aparece", async () => {
    await importar({ gravadas: 1, divididas: 0, pedacos: 0 });
    expect(screen.queryByTestId("importar-obras-divisao")).not.toBeInTheDocument();
  });

  it("aviso do servidor aparece sem esconder o sucesso da importação", async () => {
    await importar({ gravadas: 1, divididas: 0, pedacos: 0, aviso: "Não foi possível dividir agora." });
    expect(screen.getByTestId("importar-obras-concluido")).toHaveTextContent("1 obra importada.");
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível dividir agora.");
  });
});
