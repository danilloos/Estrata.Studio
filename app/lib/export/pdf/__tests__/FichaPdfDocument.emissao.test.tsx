/**
 * 0228: PDF emitido antes da validação. Toda página (retrato e paisagem) leva, em elemento `fixed`, a faixa com
 * "NÃO VALIDADO", a situação, quem emitiu e quando; e a marca diagonal clara, desenhada ANTES do conteúdo (fica atrás).
 * Sem `marca`, o documento é o de sempre: nenhum texto da marca em lugar nenhum.
 */
import { describe, it, expect } from "vitest";
import type { ReactElement } from "react";
import { FichaPdfDocument } from "../FichaPdfDocument";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { MARCA_NAO_VALIDADO } from "@/lib/ficha/emissao";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";

type No = { type?: unknown; props?: Record<string, unknown> };

function textoDe(no: unknown): string {
  if (typeof no === "string" || typeof no === "number") return String(no);
  if (Array.isArray(no)) return no.map(textoDe).join("");
  if (no && typeof no === "object") return textoDe((no as No).props?.children);
  return "";
}

function filhos(no: unknown): unknown[] {
  const c = (no as No | undefined)?.props?.children;
  return (Array.isArray(c) ? c.flat(Infinity) : [c]).filter((x) => x && typeof x === "object");
}

/** Todas as páginas do documento. */
function paginas(doc: ReactElement): No[] {
  return filhos(doc).filter((n) => (n as No).props && "size" in (n as No).props!) as No[];
}

/** Filhos diretos da página marcados `fixed`. */
const fixos = (pagina: No) => filhos(pagina).filter((n) => (n as No).props?.fixed === true) as No[];

function estilo(no: No): Record<string, unknown> {
  const s = no.props?.style;
  return Object.assign({}, ...(Array.isArray(s) ? s.flat(Infinity) : [s]));
}

const marca = { situacao: "Reprovado", emitidoPor: "Maria Fictícia", emitidoEm: "01/08/2031 22:30" };

function ficha(over: Partial<FichaDetalheRow> = {}): FichaDetalheRow {
  return {
    id: "f1", unique_id: "FE17-2031-000001", codigo_exibicao: "X-1", fe_code: "FE17", familia: "ligantes", variante: null,
    unidade: "U", obra: "O", rodovia: "BR", pista: null, registro_num: null, estaca_km: "km 1", faixa: null, posicao: null,
    hora_ensaio: null, contrato: "C", data_coleta: "2031-08-01", data_ensaio: "2031-08-01", atributos: {}, resultado_bruto: {},
    resultado_calc: {}, inconsistencias: null, status: "reprovado", parecer: null, versao: 2, motivo_reprovacao: null,
    ...over,
  } as unknown as FichaDetalheRow;
}

/** FE17 com um campo de log: gera páginas em paisagem. */
function specComLog(): { spec: FichaSpec; ficha: FichaDetalheRow } {
  const base = getSpec("FE17")!;
  const campo = {
    name: "furos", label: "Furos", tipo: "table_log_rows", required: false,
    logRowsConfig: { colunas: [{ name: "furo", label: "Furo", tipo: "text" }, { name: "massa", label: "Massa (g)", tipo: "number", decimals: 1 }] },
  } as never;
  return {
    spec: { ...base, resultado_bruto: [...base.resultado_bruto, campo] } as FichaSpec,
    ficha: ficha({ resultado_bruto: { furos: [{ furo: "F1", massa: 10 }, { furo: "F2", massa: 20 }] } as never }),
  };
}

describe("PDF com marca: toda página leva a faixa e a marca", () => {
  const spec = getSpec("FE17")!;

  it("a página de retrato tem faixa fixa com NÃO VALIDADO, situação, nome e data", () => {
    const doc = FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: ficha(), marca }) as ReactElement;
    const pgs = paginas(doc);
    expect(pgs.length).toBeGreaterThan(0);
    for (const p of pgs) {
      const t = fixos(p).map(textoDe);
      const faixa = t.find((x) => x.includes(MARCA_NAO_VALIDADO) && x.includes("Reprovado"));
      expect(faixa, "faixa").toBeDefined();
      expect(faixa).toContain("Maria Fictícia");
      expect(faixa).toContain("01/08/2031 22:30");
    }
  });

  it("páginas em paisagem também levam a faixa e a marca", () => {
    const { spec: s, ficha: f } = specComLog();
    const pgs = paginas(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: s, ficha: f, marca }) as ReactElement);
    const paisagem = pgs.filter((p) => p.props?.orientation === "landscape");
    expect(paisagem.length).toBeGreaterThan(0);
    expect(pgs.length).toBeGreaterThan(paisagem.length);
    for (const p of pgs) {
      expect(fixos(p).map(textoDe).some((x) => x.includes(MARCA_NAO_VALIDADO) && x.includes("Maria Fictícia"))).toBe(true);
    }
  });

  it("marca diagonal clara: fixa, girada, em texto claro, e desenhada antes do conteúdo (fica atrás)", () => {
    const { spec: s, ficha: f } = specComLog();
    for (const p of paginas(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: s, ficha: f, marca }) as ReactElement)) {
      const todos = filhos(p) as No[];
      const idx = todos.findIndex((n) => n.props?.fixed === true && marcaDiagonal(n));
      expect(idx, "marca diagonal").toBeGreaterThanOrEqual(0);
      // Tudo que não é fixo (o conteúdo) vem depois dela.
      const primeiroConteudo = todos.findIndex((n) => n.props?.fixed !== true);
      expect(idx).toBeLessThan(primeiroConteudo);
    }
  });

  it("a página abre espaço no alto para a faixa (o conteúdo não fica sob ela)", () => {
    const sem = paginas(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: ficha() }) as ReactElement)[0];
    const com = paginas(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: ficha(), marca }) as ReactElement)[0];
    const topo = (p: No) => Number(estilo(p).paddingTop ?? estilo(p).padding ?? 0);
    expect(topo(com)).toBeGreaterThan(topo(sem));
  });

  it("o cabeçalho da tabela de log continua e a faixa é a primeira coisa de cada página", () => {
    const { spec: s, ficha: f } = specComLog();
    for (const p of paginas(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: s, ficha: f, marca }) as ReactElement)) {
      const faixa = fixos(p).find((n) => textoDe(n).includes(MARCA_NAO_VALIDADO) && textoDe(n).includes("Maria"));
      expect(faixa).toBeDefined();
      expect(estilo(faixa!).position).toBe("absolute");
      expect(estilo(faixa!).top).toBe(0);
    }
  });
});

/** Elemento fixo, de texto claro, com rotação, que traz a marca. */
function marcaDiagonal(n: No): boolean {
  const txt = textoDe(n);
  if (!txt.includes(MARCA_NAO_VALIDADO) || txt.includes("Maria")) return false;
  const nos: No[] = [n, ...(filhos(n) as No[])];
  return nos.some((x) => {
    const s = estilo(x);
    return typeof s.transform === "string" && /rotate\(-?\d+/.test(s.transform) && typeof s.opacity === "number" && s.opacity <= 0.2;
  });
}

describe("PDF sem marca (ficha validada): idêntico ao de sempre", () => {
  const spec = getSpec("FE17")!;

  it("nenhum texto de marca em lugar nenhum e a mesma árvore", () => {
    const f = ficha({ status: "validado" });
    const a = FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: f }) as ReactElement;
    const b = FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha: f, marca: undefined }) as ReactElement;
    expect(textoDe(a)).not.toContain(MARCA_NAO_VALIDADO);
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
    expect(fixos(paginas(a)[0]).length).toBe(1); // só o rodapé
  });
});
