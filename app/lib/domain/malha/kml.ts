/**
 * Leitura de arquivo KML/KMZ de malha (T-169 f2).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §8. Roda NO NAVEGADOR (a
 * prévia no mapa precisa dos dados no cliente de qualquer forma):
 *   - `jszip` para o KMZ (já vinha no lockfile como dependência do exceljs);
 *   - `DOMParser` nativo para o XML — não resolve entidade externa, então não
 *     há XXE, e não entra dependência de XML nova.
 * O servidor NÃO confia neste resultado: revalida tudo com zod na rota de
 * importação (f3).
 *
 * Limites anti zip-bomb: o tamanho descompactado declarado no diretório do
 * zip é checado ANTES de extrair; como o declarado pode mentir, o tamanho real
 * é checado de novo depois. O pior caso de um arquivo malicioso é travar a
 * aba de quem o enviou — nunca o servidor.
 */
import JSZip from "jszip";

export class ErroArquivoMalha extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroArquivoMalha";
  }
}

export interface LimitesArquivo {
  maxBytesArquivo: number;
  maxBytesDescompactado: number;
}

const MB = 1024 * 1024;
export const LIMITES_PADRAO: LimitesArquivo = {
  maxBytesArquivo: 20 * MB,
  maxBytesDescompactado: 50 * MB,
};

/** Devolve o texto KML de um arquivo .kml ou .kmz. */
export async function lerArquivoMalha(
  bytes: ArrayBuffer,
  nomeArquivo: string,
  limites: Partial<LimitesArquivo> = {}
): Promise<string> {
  const { maxBytesArquivo, maxBytesDescompactado } = { ...LIMITES_PADRAO, ...limites };
  const extensao = nomeArquivo.toLowerCase().match(/\.(kml|kmz)$/)?.[1];
  if (!extensao) throw new ErroArquivoMalha("Envie um arquivo .kml ou .kmz.");
  if (bytes.byteLength > maxBytesArquivo) {
    throw new ErroArquivoMalha(`Arquivo excede o limite de ${Math.round(maxBytesArquivo / MB)} MB.`);
  }

  if (extensao === "kml") return new TextDecoder("utf-8").decode(bytes);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ErroArquivoMalha("KMZ corrompido: não foi possível abrir o zip.");
  }

  const entradas = Object.values(zip.files).filter((f) => !f.dir);
  // `_data.uncompressedSize` é o tamanho declarado no diretório central do zip
  // (campo interno do jszip, sem API pública equivalente).
  const declarado = entradas.reduce(
    (soma, f) =>
      soma + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0
  );
  if (declarado > maxBytesDescompactado) throw erroDescompactado(maxBytesDescompactado);

  const kmls = entradas.filter((f) => f.name.toLowerCase().endsWith(".kml"));
  if (kmls.length === 0) throw new ErroArquivoMalha("O KMZ não contém arquivo .kml.");
  // Convenção do Google Earth: o documento principal é doc.kml.
  const principal = kmls.find((f) => f.name.toLowerCase().endsWith("doc.kml")) ?? kmls[0];

  const texto = await principal.async("string");
  if (texto.length > maxBytesDescompactado) throw erroDescompactado(maxBytesDescompactado);
  return texto;
}

function erroDescompactado(limite: number): ErroArquivoMalha {
  return new ErroArquivoMalha(
    `Conteúdo descompactado excede o limite de ${Math.round(limite / MB)} MB.`
  );
}

export interface PlacemarkBruto {
  nome: string;
  /** Primeira geometria encontrada no placemark (Point, LineString…) ou null. */
  geometria: string | null;
  /** Preenchidos só quando a geometria é Point. */
  lon: number | null;
  lat: number | null;
  /** ExtendedData: rótulo (`Data@name` / `SimpleData@name`) → valor textual. */
  dados: Record<string, string>;
}

const GEOMETRIAS = ["Point", "LineString", "Polygon", "MultiGeometry", "LinearRing"];

export function extrairPlacemarks(kml: string): PlacemarkBruto[] {
  const doc = new DOMParser().parseFromString(kml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new ErroArquivoMalha("O arquivo não é um XML/KML válido.");
  }
  return Array.from(doc.getElementsByTagName("Placemark")).map(lerPlacemark);
}

function lerPlacemark(el: Element): PlacemarkBruto {
  const nome = el.getElementsByTagName("name")[0]?.textContent?.trim() ?? "";
  const geometria = GEOMETRIAS.find((g) => el.getElementsByTagName(g).length > 0) ?? null;

  let lon: number | null = null;
  let lat: number | null = null;
  if (geometria === "Point") {
    const partes = (el.getElementsByTagName("coordinates")[0]?.textContent ?? "").trim().split(",");
    const x = Number(partes[0]);
    const y = Number(partes[1]);
    if (partes.length >= 2 && Number.isFinite(x) && Number.isFinite(y)) {
      lon = x;
      lat = y;
    }
  }

  const dados: Record<string, string> = {};
  for (const d of Array.from(el.getElementsByTagName("Data"))) {
    const rotulo = d.getAttribute("name");
    if (rotulo) dados[rotulo] = d.getElementsByTagName("value")[0]?.textContent?.trim() ?? "";
  }
  for (const d of Array.from(el.getElementsByTagName("SimpleData"))) {
    const rotulo = d.getAttribute("name");
    if (rotulo) dados[rotulo] = d.textContent?.trim() ?? "";
  }

  return { nome, geometria, lon, lat, dados };
}
