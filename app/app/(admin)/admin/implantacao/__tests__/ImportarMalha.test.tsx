import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImportarMalha } from "../ImportarMalha";
import { extrairPlacemarks } from "@/lib/domain/malha/kml";
import { normalizarMarcos } from "@/lib/domain/malha/marcos";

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

function kml(marcos: { km: string; rodovia?: string; uf?: string }[]): string {
  const pms = marcos
    .map(
      (m, i) => `<Placemark><name>${m.km}</name><ExtendedData>
        <Data name="Rodovia"><value>${m.rodovia ?? "BR-116/BA"}</value></Data>
        <Data name="UF"><value>${m.uf ?? "BA"}</value></Data>
        <Data name="Km"><value>${m.km}</value></Data>
      </ExtendedData><Point><coordinates>-39,${-9 + i * 0.0009},0</coordinates></Point></Placemark>`
    )
    .join("");
  return `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${pms}</Document></kml>`;
}

function arquivo(conteudo: string, nome = "malha.kml"): File {
  return new File([conteudo], nome, { type: "application/vnd.google-earth.kml+xml" });
}

function escolher(f: File) {
  fireEvent.change(screen.getByLabelText("Arquivo .kmz ou .kml"), { target: { files: [f] } });
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ gravados: 1 }), { status: 200 }));
});

describe("T-169 f3 ImportarMalha", () => {
  it("lê o arquivo no navegador e mostra prévia com contagens, sem gravar nada", async () => {
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml([{ km: "0+000" }, { km: "0+100" }, { km: "0+200", uf: "PE" }])));

    const resumo = await screen.findByTestId("malha-previa-resumo");
    expect(resumo).toHaveTextContent("Marcos no arquivo3");
    expect(resumo).toHaveTextContent("Serão gravados2");
    expect(resumo).toHaveTextContent("Com erro (ficam fora)1");
    expect(screen.getByTestId("malha-previa-relatorio")).toHaveTextContent(/UF "PE" diferente/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("avisa, antes de gravar, quantos marcos já cadastrados não vieram no arquivo", async () => {
    render(
      <ImportarMalha
        projetoId={PROJETO_ID}
        enderecosExistentes={["BR-116/BA|0", "BR-116/BA|50", "BR-116/BA|51"]}
      />
    );
    escolher(arquivo(kml([{ km: "0+000" }])));
    expect(await screen.findByTestId("malha-previa-ausentes")).toHaveTextContent(
      "2 marco(s) já cadastrado(s) não estão neste arquivo e serão mantidos."
    );
  });

  it("confirmar grava só os válidos, em lotes de 1000, e atualiza a página", async () => {
    const kms = Array.from({ length: 1500 }, (_, i) => ({ km: String(i / 10).replace(".", ",") }));
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml(kms)));

    fireEvent.click(await screen.findByRole("button", { name: "Gravar 1500 marcos" }));

    await screen.findByText("1500 marcos gravados.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/malha/${PROJETO_ID}/importar`);
    expect(JSON.parse(init.body).marcos).toHaveLength(1000);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).marcos).toHaveLength(500);
    expect(JSON.parse(init.body).final).toBe(false);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).final).toBe(true);
    expect(refreshMock).toHaveBeenCalled();
    // 1500 marcos pelo parser no jsdom: ~3,3 s isolado, passou de 5 s sob a
    // suíte completa (`/code-audit` 2026-10-18) — mesmo caso do marcos.test.ts.
  }, 20_000);

  it("erro do servidor aparece com a mensagem dele e permite tentar de novo", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Só o administrador do cliente importa a malha." }), { status: 403 })
    );
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml([{ km: "0+000" }])));
    fireEvent.click(await screen.findByRole("button", { name: "Gravar 1 marcos" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Só o administrador do cliente importa a malha.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("1 marcos gravados.")).toBeInTheDocument();
  });

  it("T-208: mostra quantas obras tiveram o nome atualizado pela nova malha", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ gravados: 1, obrasRenomeadas: 3 }), { status: 200 }));
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml([{ km: "0+000" }])));
    fireEvent.click(await screen.findByRole("button", { name: "Gravar 1 marcos" }));
    expect(await screen.findByText("1 marcos gravados. 3 obras renomeadas.")).toBeInTheDocument();
  });

  it("T-281: mostra o aviso da hierarquia (vindo do último lote) e não mostra nada quando não há", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ gravados: 1, obrasRenomeadas: 0, aviso: "aviso da hierarquia" }), { status: 200 }));
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml([{ km: "0+000" }])));
    fireEvent.click(await screen.findByRole("button", { name: "Gravar 1 marcos" }));
    expect(await screen.findByText("1 marcos gravados.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("aviso da hierarquia");
  });

  it("T-281: sem aviso do servidor, nenhum alerta aparece", async () => {
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml([{ km: "0+000" }])));
    fireEvent.click(await screen.findByRole("button", { name: "Gravar 1 marcos" }));
    expect(await screen.findByText("1 marcos gravados.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("T-208: só o último lote pede a renomeação e a mensagem usa o número dele (sem somar)", async () => {
    const kms = Array.from({ length: 2100 }, (_, i) => ({ km: String(i / 10).replace(".", ",") }));
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ gravados: 1000, obrasRenomeadas: 0 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ gravados: 1000, obrasRenomeadas: 9 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ gravados: 100, obrasRenomeadas: 4 }), { status: 200 }));
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo(kml(kms)));
    fireEvent.click(await screen.findByRole("button", { name: "Gravar 2100 marcos" }));
    expect(await screen.findByText("2100 marcos gravados. 4 obras renomeadas.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const finais = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).final);
    expect(finais).toEqual([false, false, true]);
  }, 20_000);

  it("arquivo com extensão errada vira mensagem legível", async () => {
    render(<ImportarMalha projetoId={PROJETO_ID} enderecosExistentes={[]} />);
    escolher(arquivo("x", "malha.shp"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Envie um arquivo .kml ou .kmz.");
  });
});

describe("T-169 f3 modelo-malha.kml baixável", () => {
  it("passa no próprio leitor sem erro nem aviso (o modelo não pode ensinar errado)", () => {
    const texto = readFileSync(join(process.cwd(), "public", "modelos", "modelo-malha.kml"), "utf-8");
    const r = normalizarMarcos(extrairPlacemarks(texto));
    expect(r.relatorio).toEqual([]);
    expect(r.marcos).toHaveLength(4);
    expect(r.marcos.find((m) => m.rodovia_coincidente)).toMatchObject({
      rodovia: "BR-324/BA",
      rodovia_coincidente: "BR-116/BA",
      km_coincidente: 200,
    });
  });
});
