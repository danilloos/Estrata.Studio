// Leitor de LandXML 1.2 exportado do Civil 3D. Puro: recebe o texto, devolve dados ou erro.
// Coordenadas no arquivo vêm em "Norte Leste" (metros).

import { filho, filhos, lerXml, type NoXml } from "./xml";
import type {
  Alinhamento,
  Elemento,
  Greide,
  PerfilTerreno,
  Piv,
  Ponto,
  ResultadoLandXml,
  SistemaCoordenadas,
} from "./tipos";

/** Tolerância (m) dos avisos de soma de comprimentos e de salto entre elementos. */
const TOL_AVISO = 0.01;

function num(valor: string | undefined, o: string): number {
  const v = valor === undefined || valor.trim() === "" ? NaN : Number(valor);
  if (!Number.isFinite(v)) throw new Error(`valor numérico inválido em ${o}: "${valor ?? ""}"`);
  return v;
}

function ponto(no: NoXml | undefined, o: string): Ponto {
  if (!no) throw new Error(`falta <${o}>`);
  const [n, e, ...resto] = no.texto.split(/\s+/);
  if (resto.length > 0 && resto.some((r) => r !== "")) throw new Error(`<${o}> com coordenadas demais`);
  return { norte: num(n, `<${o}>`), leste: num(e, `<${o}>`) };
}

const dist = (a: Ponto, b: Ponto) => Math.hypot(b.norte - a.norte, b.leste - a.leste);

function lerElementos(geom: NoXml, estacaInicial: number): Elemento[] {
  const els: Elemento[] = [];
  let estaca = estacaInicial;
  for (const no of geom.filhos) {
    if (no.nome === "Line") {
      const inicio = ponto(filho(no, "Start"), "Start");
      const fim = ponto(filho(no, "End"), "End");
      const comprimento = no.attrs.length !== undefined ? num(no.attrs.length, "Line length") : dist(inicio, fim);
      els.push({ tipo: "reta", inicio, fim, comprimento, estacaInicial: estaca });
      estaca += comprimento;
    } else if (no.nome === "Curve") {
      const sentido = no.attrs.rot;
      if (sentido !== "cw" && sentido !== "ccw") throw new Error(`curva sem sentido (rot) válido: "${sentido ?? ""}"`);
      const inicio = ponto(filho(no, "Start"), "Start");
      const fim = ponto(filho(no, "End"), "End");
      const centro = ponto(filho(no, "Center"), "Center");
      const raio = num(no.attrs.radius, "Curve radius");
      const comprimento = num(no.attrs.length, "Curve length");
      els.push({ tipo: "arco", inicio, fim, centro, raio, sentido, comprimento, estacaInicial: estaca });
      estaca += comprimento;
    } else if (no.nome === "Spiral") {
      throw new Error("espiral não suportada (elemento <Spiral>)");
    } else {
      throw new Error(`elemento <${no.nome}> não suportado`);
    }
  }
  return els;
}

function lerPontosPerfil(no: NoXml): PerfilTerreno {
  const lista = filho(no, "PntList2D");
  const v = lista && lista.texto ? lista.texto.split(/\s+/) : [];
  if (v.length % 2 !== 0) throw new Error("PntList2D com número ímpar de valores");
  const pontos = [];
  for (let i = 0; i < v.length; i += 2) {
    pontos.push({ estaca: num(v[i], "PntList2D"), cota: num(v[i + 1], "PntList2D") });
  }
  return { nome: no.attrs.name ?? "", pontos };
}

function lerGreide(no: NoXml): Greide {
  const pivs: Piv[] = [];
  for (const f of no.filhos) {
    const curva =
      f.nome === "ParaCurve" || f.nome === "UnsymParaCurve"
        ? ("parabolica" as const)
        : f.nome === "CircCurve"
          ? ("circular" as const)
          : null;
    if (f.nome !== "PVI" && !curva) continue;
    const [e, c] = f.texto.split(/\s+/);
    pivs.push({
      estaca: num(e, `<${f.nome}>`),
      cota: num(c, `<${f.nome}>`),
      curva: curva ? { tipo: curva, comprimento: num(f.attrs.length, `${f.nome} length`) } : null,
    });
  }
  return { nome: no.attrs.name ?? "", pivs };
}

function lerAlinhamento(no: NoXml): Alinhamento {
  const nome = no.attrs.name ?? "";
  const avisos: string[] = [];
  const vazio = (erro: string | null, comprimento = 0, estacaInicial = 0): Alinhamento => ({
    nome,
    comprimento,
    estacaInicial,
    elementos: [],
    perfisTerreno: [],
    greides: [],
    erro,
    avisos,
  });

  let comprimento = 0;
  let estacaInicial = 0;
  let elementos: Elemento[];
  try {
    comprimento = num(no.attrs.length, "length do alinhamento");
    // Civil 3D grava ruído tipo -0.000000001467 em staStart: abaixo de 1 µm vale 0.
    const sta = no.attrs.staStart === undefined ? 0 : num(no.attrs.staStart, "staStart");
    estacaInicial = Math.abs(sta) < 1e-6 ? 0 : sta;
    const geom = filho(no, "CoordGeom");
    if (!geom) throw new Error("alinhamento sem <CoordGeom>");
    elementos = lerElementos(geom, estacaInicial);
  } catch (e) {
    return vazio((e as Error).message, comprimento, estacaInicial);
  }

  // Checagens de qualidade.
  const soma = elementos.reduce((s, el) => s + el.comprimento, 0);
  if (Math.abs(soma - comprimento) > TOL_AVISO) {
    avisos.push(
      `soma dos comprimentos dos elementos (${soma.toFixed(3)} m) difere do comprimento do alinhamento (${comprimento.toFixed(3)} m)`,
    );
  }
  for (let i = 0; i + 1 < elementos.length; i++) {
    const salto = dist(elementos[i].fim, elementos[i + 1].inicio);
    if (salto > TOL_AVISO) {
      avisos.push(`salto de ${salto.toFixed(3)} m entre o elemento ${i + 1} e o elemento ${i + 2}`);
    }
  }

  const perfisTerreno: PerfilTerreno[] = [];
  const greides: Greide[] = [];
  for (const perfil of filhos(no, "Profile")) {
    for (const f of perfil.filhos) {
      try {
        if (f.nome === "ProfSurf") perfisTerreno.push(lerPontosPerfil(f));
        else if (f.nome === "ProfAlign") greides.push(lerGreide(f));
      } catch (e) {
        avisos.push(`perfil "${f.attrs.name ?? ""}" ignorado: ${(e as Error).message}`);
      }
    }
  }

  return { nome, comprimento, estacaInicial, elementos, perfisTerreno, greides, erro: null, avisos };
}

const ZONA_DESC = /UTM[\s_-]*zone[\s_-]*(\d{1,2})\s*([NS])?\b/i;

/** Texto + fuso/hemisfério UTM quando o arquivo permite descobrir; senão null nos dois. */
function lerSistema(no: NoXml | undefined): SistemaCoordenadas | null {
  if (!no) return null;
  const desc = no.attrs.desc ?? "";
  const wkt = no.attrs.ogcWktCode ?? "";
  const nomeSis = no.attrs.horizontalCoordinateSystemName ?? "";
  const texto = desc || nomeSis || wkt;
  let fuso: number | null = null;
  let hemisferio: "N" | "S" | null = null;

  const m = ZONA_DESC.exec(desc) ?? ZONA_DESC.exec(wkt);
  if (m) {
    fuso = Number(m[1]);
    hemisferio = (m[2]?.toUpperCase() as "N" | "S" | undefined) ?? null;
  } else {
    const n = /^[A-Za-z]+-[A-Za-z]+-(\d{1,2})([NS])$/.exec(nomeSis); // ex.: SA-SIR-24S
    if (n) {
      fuso = Number(n[1]);
      hemisferio = n[2] as "N" | "S";
    }
  }
  if (fuso === null) {
    const cm = /"?central_meridian"?\s*,\s*(-?\d+(?:\.\d+)?)/i.exec(wkt);
    if (cm) fuso = Math.floor((Number(cm[1]) + 180) / 6) + 1;
  }
  if (fuso !== null && hemisferio === null) {
    const fn = /"?false_northing"?\s*,\s*(-?\d+(?:\.\d+)?)/i.exec(wkt);
    if (fn) hemisferio = Number(fn[1]) > 0 ? "S" : "N";
  }
  if (fuso !== null && (fuso < 1 || fuso > 60)) fuso = hemisferio = null;
  return { texto, fuso, hemisferio };
}

export function lerLandXml(texto: string): ResultadoLandXml {
  if (!/<(?:[\w-]+:)?LandXML[\s>/]/.test(texto)) {
    return { ok: false, erro: "o arquivo não é LandXML (elemento <LandXML> não encontrado)" };
  }
  const fim = texto.lastIndexOf("</LandXML>");
  if (fim < 0 || texto.slice(fim + "</LandXML>".length).trim() !== "") {
    return { ok: false, erro: "arquivo cortado ou incompleto (falta </LandXML> no final)" };
  }

  let raiz: NoXml;
  try {
    raiz = lerXml(texto);
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
  if (raiz.nome !== "LandXML") {
    return { ok: false, erro: "o arquivo não é LandXML (elemento raiz diferente de <LandXML>)" };
  }

  const units = filho(raiz, "Units");
  const metric = units && filho(units, "Metric");
  if (!units || !metric) {
    return { ok: false, erro: "unidade linear não suportada: o arquivo não está em sistema métrico (<Metric>)" };
  }
  if (metric.attrs.linearUnit !== "meter") {
    return {
      ok: false,
      erro: `unidade linear não suportada: "${metric.attrs.linearUnit ?? ""}" (só metro)`,
    };
  }

  const versao = raiz.attrs.version ?? "";
  const avisos = versao !== "1.2" ? [`versão do LandXML é "${versao}"; o leitor foi feito para a 1.2`] : [];

  const alinhamentos = filhos(raiz, "Alignments").flatMap((bloco) => filhos(bloco, "Alignment").map(lerAlinhamento));

  return {
    ok: true,
    dados: {
      versao,
      unidadeLinear: "meter",
      sistemaCoordenadas: lerSistema(filho(raiz, "CoordinateSystem")),
      alinhamentos,
      avisos,
    },
  };
}
