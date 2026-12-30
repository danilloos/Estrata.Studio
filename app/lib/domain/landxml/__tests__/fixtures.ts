// Montagem de LandXML sintético para os testes. Dados fictícios (BR-999, coordenadas inventadas).

export interface OpcoesXml {
  unidade?: string; // linearUnit
  /** Substitui o bloco <Units> inteiro (ex.: Imperial). */
  unitsXml?: string;
  coordenadasXml?: string;
  alinhamentos: string; // conteúdo dentro de <Alignments>
  fechar?: boolean;
  crlf?: boolean;
  raiz?: string;
}

export const CS_UTM_24S =
  '<CoordinateSystem desc="SIRGAS datum, UTM Zone 24S; Brasil" horizontalDatum="SIRGAS" horizontalCoordinateSystemName="SA-SIR-24S" ogcWktCode="PROJCS[&quot;SIRGAS 2000 / UTM zone 24S&quot;,PARAMETER[&quot;central_meridian&quot;,-39.0]]"></CoordinateSystem>';

export function montarXml(o: OpcoesXml): string {
  const raiz = o.raiz ?? "LandXML";
  const units =
    o.unitsXml ??
    `<Units><Metric areaUnit="squareMeter" linearUnit="${o.unidade ?? "meter"}" angularUnit="decimal degrees" directionUnit="decimal degrees"></Metric></Units>`;
  const partes = [
    '<?xml version="1.0"?>',
    `<${raiz} xmlns="http://www.landxml.org/schema/LandXML-1.2" date="2026-01-01" time="10:00:00" version="1.2">`,
    `  ${units}`,
    `  ${o.coordenadasXml ?? CS_UTM_24S}`,
    '  <Application name="Autodesk Civil 3D" version="2026"></Application>',
    `  <Alignments name="">${o.alinhamentos}</Alignments>`,
  ];
  if (o.fechar !== false) partes.push(`</${raiz}>`);
  const texto = partes.join("\n");
  return o.crlf ? texto.replace(/\n/g, "\r\n") : texto;
}

export const linha = (ini: string, fim: string, length: number) =>
  `<Line dir="90" length="${length}"><Start>${ini}</Start><End>${fim}</End></Line>`;

export function arco(
  rot: "cw" | "ccw",
  ini: string,
  centro: string,
  fim: string,
  length: number,
  radius: number,
) {
  return `<Curve rot="${rot}" crvType="arc" length="${length}" radius="${radius}"><Start>${ini}</Start><Center>${centro}</Center><End>${fim}</End><PI>0 0</PI></Curve>`;
}

export const alinhamento = (nome: string, length: number, geom: string, extra = "", staStart = "0.") =>
  `<Alignment name="${nome}" length="${length}" staStart="${staStart}" desc=""><CoordGeom>${geom}</CoordGeom>${extra}</Alignment>`;
