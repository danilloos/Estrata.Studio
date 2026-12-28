import { describe, it, expect } from "vitest";
import { FICHA_CATALOG, listFeCodes } from "./index";
import type { Campo, FichaSpec } from "./_types";

/**
 * Lista final do T-182 (.superpowers/t182/vereditos_consolidado.md §5), gerada
 * a partir do Catálogo de Normas DNIT (IPR 24/09/2026) e do catálogo ABNT
 * (2026-10-18). Pode aparecer em `nota`/`tooltip` (histórico), nunca em
 * `norma_principal` nem em `norma` (fórmula ou coluna de log).
 */
const NORMAS_SUBSTITUIDAS = [
  "DNIT 031/2006-ES", // substituída pela DNIT 031/2024-ES (catálogo DNIT, "Edições antigas")
  "DNIT 095/2006-ES", // não existe: é DNIT 095/2006-EM (CAP); a "faixa B" é a B-19 da 031/2024-ES Tab. 1
  "DNER-ME 164/94", // não existe como ME (DNER-PRO 164/94 = irregularidade); compactação é DNIT 164/2013-ME
  "DNER-ME 026/94", // não existe com esse nº/ano; penetração = DNIT 155/2010-ME
  "DNER-ME 042/94", // não existe; ponto de amolecimento = DNIT 131/2010-ME
  "DNER-EM 095/94", // não existe; asfalto-borracha = DNIT 111/2009-EM
  "DNER-ME 003/99", // cancelada e substituída pela DNIT 155/2010-ME
  "DNER-ME 247/94", // anel e bola de termoplástico de demarcação; para ligante é a DNIT 131/2010-ME
  "DNIT 093/2006-ES", // não existe; requisito é da DNIT 095/2006-EM
  "NBR NM 67", // substituída pela ABNT NBR 16889:2020 (cobre também "ABNT NBR NM 67")
  "DNER-ME 382/99", // substituída pela DNIT 130/2010-ME (recuperação elástica)
  "DNER-ME 384/99", // substituída pela DNIT 384/2022-ME (estabilidade à estocagem)
  "DNER-EM 396/99", // substituída pela DNIT 129/2011-EM (CAP modificado por polímero)
  "DNER-ME 148/94", // cancelada (set/2026); ponto de fulgor = ABNT NBR 11341:2014
  "DNER-ME 256/94", // substituída pela DNIT 258/2023-ME e não é ensaio de DUI
  "DNER-ME 043/95", // Marshall: substituída pela DNIT 447/2024-ME
  "DNIT 428/2020-ME", // edição anterior; vigente DNIT 428/2022-ME
  "DNIT 412/2019-ME", // edição anterior da granulometria; vigente DNIT 412/2025-ME
] as const;

/** Edição obrigatória: DNIT ddd/aaaa-XX · DNER-(ME|EM|PRO) ddd/aa · NBR n:aaaa. */
const COM_EDICAO =
  /^(?:DNIT \d{3}\/\d{4}-(?:ME|PRO|ES|EM)|DNER-(?:ME|EM|PRO) \d{3}\/\d{2}|(?:ABNT )?NBR \d{4,5}:\d{4})$/;

/** Toda menção a DNIT/DNER/NBR dentro do texto (com ou sem edição). */
const MENCAO_NORMA =
  /\b(?:DNIT|DNER-(?:ME|EM|PRO|ES)|(?:ABNT )?NBR(?: NM)?) \d+(?:\/\d+(?:-[A-Z]{2,3})?|:\d{4})?/g;

/** `norma` que não é norma: só estes prefixos explícitos, levantados do catálogo. */
const MARCADORES = [
  "indicador interno", // FE19/FE20/FE18: métrica interna, não normativa
  "estatística descritiva", // FE20: média/desvio, sem norma
  "Eurocode 2:2023", // FE07: curva de resistência no tempo; norma estrangeira, com a edição no próprio texto
  "Método Merlin", // FE24: TRL 229, fora da política do cliente
];

/** Devolve o motivo da reprovação, ou null se a citação está ok. */
function problemaDeEdicao(norma: string): string | null {
  const mencoes = norma.match(MENCAO_NORMA) ?? [];
  const semEdicao = mencoes.filter((m) => !COM_EDICAO.test(m));
  if (semEdicao.length > 0) return `sem edição: ${semEdicao.join(", ")}`;
  if (mencoes.length > 0) return null;
  const marcador = MARCADORES.some((m) => norma.toLowerCase().startsWith(m.toLowerCase()));
  return marcador ? null : "sem citação normativa nem marcador permitido";
}

interface Citacao {
  readonly onde: string;
  readonly texto: string;
}

function camposDe(spec: FichaSpec): readonly Campo[] {
  const variantes = (spec.variantes ?? []).flatMap((v) => [
    ...(v.overrides.atributos ?? []),
    ...(v.overrides.resultado_bruto ?? []),
  ]);
  return [...spec.atributos, ...spec.resultado_bruto, ...variantes];
}

function formulasDe(spec: FichaSpec) {
  return [...spec.formulas, ...(spec.variantes ?? []).flatMap((v) => v.overrides.formulas ?? [])];
}

/** Citações primárias: norma_principal, formulas[].norma e colunas[].norma de log. */
function citacoesPrimarias(fe: string, spec: FichaSpec): Citacao[] {
  const colunas = camposDe(spec).flatMap((c) => c.logRowsConfig?.colunas ?? []);
  return [
    { onde: `${fe}.norma_principal`, texto: spec.norma_principal },
    ...formulasDe(spec).flatMap((f) => (f.norma ? [{ onde: `${fe}.${f.id}.norma`, texto: f.norma }] : [])),
    ...colunas.flatMap((c) => (c.norma ? [{ onde: `${fe}.coluna ${c.name}.norma`, texto: c.norma }] : [])),
  ];
}

describe("catálogo de fichas — citações normativas (T-182)", () => {
  const codes = listFeCodes();
  const todas = codes.flatMap((fe) => citacoesPrimarias(fe, FICHA_CATALOG[fe]));

  it("o teste enxerga as citações (guarda contra varredura vazia)", () => {
    expect(codes.length).toBeGreaterThanOrEqual(14);
    expect(todas.some((c) => c.onde.includes("coluna"))).toBe(true);
    expect(todas.some((c) => c.onde.endsWith(".norma"))).toBe(true);
  });

  it("toda FE tem norma_principal com edição ou marcador explícito", () => {
    const ofensas = codes.flatMap((fe) => {
      const motivo = problemaDeEdicao(FICHA_CATALOG[fe].norma_principal);
      return motivo ? [`${fe}.norma_principal: ${FICHA_CATALOG[fe].norma_principal} (${motivo})`] : [];
    });
    expect(ofensas, ofensas.join("\n")).toEqual([]);
  });

  it("toda `norma` de fórmula ou coluna de log cita edição ou é marcador explícito", () => {
    const ofensas = todas
      .filter((c) => !c.onde.endsWith("norma_principal"))
      .flatMap((c) => {
        const motivo = problemaDeEdicao(c.texto);
        return motivo ? [`${c.onde}: ${c.texto} (${motivo})`] : [];
      });
    expect(ofensas, ofensas.join("\n")).toEqual([]);
  });

  it("nenhuma norma substituída/cancelada é citação primária (só em `nota`)", () => {
    const ofensas = todas.flatMap((c) =>
      NORMAS_SUBSTITUIDAS.filter((antiga) => c.texto.includes(antiga)).map((antiga) => `${c.onde} → ${antiga}`)
    );
    expect(ofensas, ofensas.join("\n")).toEqual([]);
  });

  it("nenhuma fórmula ou coluna de log segue marcada como [DEDUZID*]", () => {
    const pendentes = codes.flatMap((fe) => {
      const spec = FICHA_CATALOG[fe];
      const colunas = camposDe(spec).flatMap((c) => c.logRowsConfig?.colunas ?? []);
      return [
        ...formulasDe(spec).filter((f) => f.nota?.includes("[DEDUZID")).map((f) => `${fe}.${f.id}`),
        ...colunas.filter((c) => c.nota?.includes("[DEDUZID")).map((c) => `${fe}.coluna ${c.name}`),
      ];
    });
    expect(pendentes).toEqual([]);
  });
});
