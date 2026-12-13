import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { extrairPlacemarks, lerArquivoMalha, ErroArquivoMalha } from "@/lib/domain/malha/kml";

const FIXTURE = readFileSync(
  join(__dirname, "fixtures", "malha_sintetica.kml"),
  "utf-8"
);

async function kmzCom(nome: string, conteudo: string): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(nome, conteudo);
  return zip.generateAsync({ type: "arraybuffer" });
}

describe("T-169 f2 extrairPlacemarks — KML de concessão", () => {
  const pms = extrairPlacemarks(FIXTURE);

  it("lê os 5 placemarks do recorte sintético, na ordem do arquivo", () => {
    expect(pms).toHaveLength(5);
    expect(pms[0].nome).toBe("25+700");
  });

  it("lê ponto (lon, lat) e ExtendedData/Data como mapa rótulo → valor", () => {
    const p = pms[0];
    expect(p.geometria).toBe("Point");
    expect(p.lon).toBeCloseTo(-39.0, 0);
    expect(p.lat).toBeLessThan(0);
    expect(p.dados["Rodovia"]).toBe("BR-116/PE");
  });

  it("entidade XML (&gt;) chega decodificada", () => {
    const situacoes = pms.map((p) => p.dados["Situação (SNV)"]).filter(Boolean);
    expect(situacoes.some((s) => s.includes(">100 m"))).toBe(true);
  });
});

describe("T-169 f2 extrairPlacemarks — casos sintéticos", () => {
  it("placemark sem Point informa a geometria encontrada", () => {
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>x</name>
      <LineString><coordinates>-39,-9,0 -39,-9.1,0</coordinates></LineString></Placemark></Document></kml>`;
    const [p] = extrairPlacemarks(kml);
    expect(p.geometria).toBe("LineString");
    expect(p.lon).toBeNull();
  });

  it("aceita SimpleData (variante de schema do Google Earth/QGIS)", () => {
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>1+000</name>
      <ExtendedData><SchemaData schemaUrl="#s"><SimpleData name="Rodovia">BR-101/SC</SimpleData></SchemaData></ExtendedData>
      <Point><coordinates>-48.6,-27.5,0</coordinates></Point></Placemark></Document></kml>`;
    const [p] = extrairPlacemarks(kml);
    expect(p.dados["Rodovia"]).toBe("BR-101/SC");
  });

  it("XML malformado vira ErroArquivoMalha, não exceção genérica", () => {
    expect(() => extrairPlacemarks("<kml><Document>")).toThrow(ErroArquivoMalha);
  });
});

describe("T-169 f2 lerArquivoMalha — KMZ/KML e limites (§8)", () => {
  it("KML puro passa direto", async () => {
    const bytes = new TextEncoder().encode(FIXTURE).buffer;
    const kml = await lerArquivoMalha(bytes as ArrayBuffer, "recorte.kml");
    expect(extrairPlacemarks(kml)).toHaveLength(5);
  });

  it("KMZ: extrai o .kml de dentro do zip", async () => {
    const bytes = await kmzCom("doc.kml", FIXTURE);
    const kml = await lerArquivoMalha(bytes, "malha.kmz");
    expect(extrairPlacemarks(kml)).toHaveLength(5);
  });

  it("KMZ sem .kml dentro é erro legível", async () => {
    const bytes = await kmzCom("leia-me.txt", "nada");
    await expect(lerArquivoMalha(bytes, "malha.kmz")).rejects.toThrow(/não contém arquivo .kml/);
  });

  it("arquivo acima do limite é recusado antes de abrir", async () => {
    const bytes = new ArrayBuffer(11);
    await expect(
      lerArquivoMalha(bytes, "malha.kml", { maxBytesArquivo: 10 })
    ).rejects.toThrow(/limite/);
  });

  it("KMZ que descompacta acima do limite é recusado (anti zip-bomb)", async () => {
    const bytes = await kmzCom("doc.kml", "x".repeat(5000));
    await expect(
      lerArquivoMalha(bytes, "malha.kmz", { maxBytesDescompactado: 1000 })
    ).rejects.toThrow(/descompactado/);
  });

  it("extensão diferente de .kml/.kmz é recusada", async () => {
    await expect(lerArquivoMalha(new ArrayBuffer(1), "malha.shp")).rejects.toThrow(ErroArquivoMalha);
  });
});
