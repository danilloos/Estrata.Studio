import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { extrairPlacemarks, lerArquivoMalha, type PlacemarkBruto } from "@/lib/domain/malha/kml";
import { normalizarMarcos } from "@/lib/domain/malha/marcos";

const FIXTURE = readFileSync(
  join(__dirname, "fixtures", "malha_sintetica.kml"),
  "utf-8"
);

/** Placemark sintético mínimo e válido; `dados` sobrescreve campos. */
function pm(km: string, dados: Record<string, string> = {}, lonLat = { lon: -39, lat: -9 }): PlacemarkBruto {
  return {
    nome: km,
    geometria: "Point",
    lon: lonLat.lon,
    lat: lonLat.lat,
    dados: { Rodovia: "BR-116/BA", UF: "BA", Km: km, ...dados },
  };
}

/** Marcos a cada ~100 m para norte (0,0009° de latitude ≈ 100 m). */
function sequencia(kms: string[]): PlacemarkBruto[] {
  return kms.map((km, i) => pm(km, {}, { lon: -39, lat: -9 + i * 0.0009 }));
}

const codigos = (r: ReturnType<typeof normalizarMarcos>) => r.relatorio.map((i) => i.codigo);

describe("T-169 f2 normalizarMarcos — recorte sintético", () => {
  const r = normalizarMarcos(extrairPlacemarks(FIXTURE));

  it("os 2 marcos 'coincidentes' sem Km coincidente saem como erro (teste negativo §2.1)", () => {
    const erros = r.relatorio.filter((i) => i.nivel === "erro");
    expect(erros).toHaveLength(2);
    expect(erros.every((e) => e.codigo === "coincidente_sem_km")).toBe(true);
  });

  it("os 3 marcos regulares viram linhas normalizadas", () => {
    expect(r.marcos).toHaveLength(3);
    expect(r.total).toBe(5);
  });

  it("normaliza campos reconhecidos em `atributos` com a chave canônica e o tipo certo", () => {
    const m = r.marcos.find((x) => x.rodovia === "BR-116/BA" && x.km === 422)!;
    expect(m.uf).toBe("BA");
    expect(typeof m.atributos.km_snv).toBe("number");
    expect(typeof m.atributos.acostamento_atual).toBe("boolean");
    expect(m.atributos.trecho_snv).toMatch(/^116B/);
  });

  it("rótulos fora do padrão vão verbatim para `extras`", () => {
    const m = r.marcos[0];
    expect(m.extras["Situação (SNV)"]).toBeDefined();
    expect(m.extras["Rodovia"]).toBeUndefined();
  });

  it("'—' é ausente: não entra em atributos nem extras", () => {
    const m = r.marcos.find((x) => x.rodovia === "BR-116/BA" && x.km === 422)!;
    expect(Object.values(m.atributos)).not.toContain("—");
    expect(Object.values(m.extras)).not.toContain("—");
  });
});

describe("T-208 Município e Zona de projeto (KMZ)", () => {
  const kml = (dados: Record<string, string>) =>
    `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>1+000</name><ExtendedData>` +
    Object.entries({ Rodovia: "BR-116/BA", UF: "BA", Km: "1+000", ...dados })
      .map(([k, v]) => `<Data name="${k}"><value>${v}</value></Data>`)
      .join("") +
    `</ExtendedData><Point><coordinates>-39,-9,0</coordinates></Point></Placemark></Document></kml>`;
  const ler = (dados: Record<string, string>) => normalizarMarcos(extrairPlacemarks(kml(dados)));

  it("guarda os dois textos aparados em atributos", () => {
    const r = ler({
      Município: " Euclides da Cunha ",
      "Zona de projeto": "Z03 Macururé - Canudos - Euclides da Cunha",
    });
    expect(r.relatorio).toEqual([]);
    expect(r.marcos[0].atributos.municipio).toBe("Euclides da Cunha");
    expect(r.marcos[0].atributos.zona_projeto).toBe("Z03 Macururé - Canudos - Euclides da Cunha");
    expect(r.marcos[0].extras).toEqual({});
  });

  it("zona fora do padrão importa sem erro, como veio", () => {
    const r = ler({ "Zona de projeto": "zona 5" });
    expect(r.relatorio).toEqual([]);
    expect(r.marcos[0].atributos.zona_projeto).toBe("zona 5");
  });

  it("sem as colunas, as chaves ficam ausentes", () => {
    const r = ler({});
    expect(r.marcos[0].atributos).not.toHaveProperty("municipio");
    expect(r.marcos[0].atributos).not.toHaveProperty("zona_projeto");
  });
});

describe("T-169 f2 normalizarMarcos — erros bloqueiam a linha (§2.2)", () => {
  it("obrigatório ausente", () => {
    const r = normalizarMarcos([pm("1+000", { Rodovia: "" })]);
    expect(codigos(r)).toEqual(["obrigatorio_ausente"]);
    expect(r.marcos).toHaveLength(0);
  });

  it("sem campo Km usa o <name> do placemark", () => {
    const p = pm("7+300");
    delete p.dados.Km;
    const r = normalizarMarcos([p]);
    expect(r.marcos[0].km).toBe(7.3);
  });

  it("km ilegível", () => {
    const r = normalizarMarcos([pm("km sete")]);
    expect(codigos(r)).toEqual(["km_ilegivel"]);
  });

  it("UF divergente do sufixo da Rodovia", () => {
    const r = normalizarMarcos([pm("1+000", { UF: "PE" })]);
    expect(codigos(r)).toEqual(["uf_divergente"]);
  });

  it("geometria que não é ponto, ou coordenada fora do mundo", () => {
    const linha: PlacemarkBruto = { ...pm("1+000"), geometria: "LineString", lon: null, lat: null };
    const fora = pm("1+100", {}, { lon: -39, lat: -95 });
    const r = normalizarMarcos([linha, fora]);
    expect(codigos(r)).toEqual(["geometria_invalida", "geometria_invalida"]);
  });

  it("rodovia+km duplicado no arquivo: a segunda ocorrência é erro", () => {
    const r = normalizarMarcos([pm("1+000"), pm("1+000")]);
    expect(r.marcos).toHaveLength(1);
    expect(codigos(r)).toEqual(["duplicado"]);
    expect(r.relatorio[0].linha).toBe(2);
  });

  it("coincidente completo gera os dois endereços", () => {
    const r = normalizarMarcos([
      pm("20+000", { Rodovia: "BR-116+BR-324/BA", "Km coincidente": "5+000" }),
    ]);
    expect(r.relatorio).toEqual([]);
    expect(r.marcos[0]).toMatchObject({
      rodovia: "BR-116/BA",
      km: 20,
      rodovia_coincidente: "BR-324/BA",
      km_coincidente: 5,
    });
  });

  it("endereço coincidente que já é endereço principal de outro marco é conflito", () => {
    const r = normalizarMarcos([
      pm("5+000", { Rodovia: "BR-324/BA" }),
      pm("20+000", { Rodovia: "BR-116+BR-324/BA", "Km coincidente": "5+000" }),
    ]);
    expect(codigos(r)).toEqual(["endereco_conflitante"]);
    expect(r.marcos).toHaveLength(1);
  });
});

describe("T-169 f2 normalizarMarcos — avisos não bloqueiam (§2.2)", () => {
  it("sequência regular de 100 m não gera aviso", () => {
    const r = normalizarMarcos(sequencia(["0+000", "0+100", "0+200", "0+300"]));
    expect(r.relatorio).toEqual([]);
  });

  it("salto de numeração vira aviso, e o marco é gravado", () => {
    const r = normalizarMarcos(sequencia(["0+000", "0+100", "0+400"]));
    expect(codigos(r)).toEqual(["salto_km"]);
    expect(r.marcos).toHaveLength(3);
  });

  it("último marco da rodovia pode ser curto (fim de trecho, ex. 428+930)", () => {
    const r = normalizarMarcos(sequencia(["0+000", "0+100", "0+130"]));
    expect(r.relatorio).toEqual([]);
  });

  it("marco a mais de 500 m do anterior vira aviso de posição", () => {
    const longe = pm("0+100", {}, { lon: -39, lat: -8.99 }); // ~1,1 km
    const r = normalizarMarcos([pm("0+000"), longe]);
    expect(codigos(r)).toEqual(["distancia_anomala"]);
  });

  it("ordem do arquivo não importa: avisos consideram a sequência por km", () => {
    const r = normalizarMarcos(sequencia(["0+000", "0+100", "0+200"]).reverse());
    expect(r.relatorio).toEqual([]);
  });
});

// Regressão contra o arquivo real inteiro. Não roda no CI (o KMZ vive no
// disco do usuário, fora do repo): `MALHA_KMZ_REAL=<caminho> npx vitest run marcos`.
// `MALHA_KMZ_MARCOS` (opcional) é o número de marcos esperado no arquivo.
const MALHA_KMZ_REAL = process.env.MALHA_KMZ_REAL;
describe.skipIf(!MALHA_KMZ_REAL || !existsSync(MALHA_KMZ_REAL))("T-169 f2 KMZ real de malha", () => {
  it("0 erros e a quantidade de marcos esperada", async () => {
    // Copia para um Uint8Array do realm do teste: o ArrayBuffer de um Buffer do
    // Node é de outro realm no jsdom e o `instanceof` do jszip o rejeita. No
    // navegador `File.arrayBuffer()` não tem esse problema.
    const bytes = new Uint8Array(readFileSync(MALHA_KMZ_REAL!)).buffer;
    const kml = await lerArquivoMalha(bytes, "r03.kmz");
    const r = normalizarMarcos(extrairPlacemarks(kml));
    const erros = r.relatorio.filter((i) => i.nivel === "erro");
    expect(erros).toEqual([]);
    const esperados = Number(process.env.MALHA_KMZ_MARCOS);
    if (esperados > 0) expect(r.marcos).toHaveLength(esperados);
    else expect(r.marcos.length).toBeGreaterThan(0);
    // Registro do ruído de avisos no dado real, para calibrar limiares.
    const porCodigo: Record<string, number> = {};
    for (const i of r.relatorio) porCodigo[i.codigo] = (porCodigo[i.codigo] ?? 0) + 1;
    process.stdout.write(`avisos do KMZ real:${JSON.stringify(porCodigo)}\n`);
  }, 120_000);
});
