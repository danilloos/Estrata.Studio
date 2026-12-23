/**
 * Paridade `maisProximo` (TypeScript) x `superficie_cota_no_ponto` (SQL) em 1 000 consultas.
 * O conjunto de pontos e as consultas são gerados aqui, por conta de inteiros, igual ao gerador `f5_r` / `f5_pts` / `f5_qs` do bloco da fatia 5 em
 * `db/tests/rls_isolation_test.sql` (caso C1235). O valor de ouro é o md5 das 1 000 linhas mais o número de consultas com ponto: o SQL o calcula sobre a função
 * e o compara com o literal do arquivo; este teste calcula o mesmo valor com `maisProximo` e compara com o MESMO literal.
 * Mudou a regra de `maisProximo` ou da função SQL? Rode este teste, copie o valor do erro para o literal de C1235 e confira que a suíte SQL passa.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { agruparEmBlocos, lerBloco, maisProximo, montarBloco, type BlocoParaBusca } from "../bloco";

const SUITE = readFileSync(join(__dirname, "../../../../../db/tests/rls_isolation_test.sql"), "utf8");

/** Mesmo gerador do SQL (`pg_temp.f5_r`): congruencial de 32 bits, 24 bits altos. */
const r = (k: number): number => Number(((((BigInt(k) * 1103515245n + 12345n) % 2147483648n) * 1664525n + 1013904223n) % 4294967296n) / 256n);

interface Ponto { f: number; p: number; n: number; e: number; z: number }
const N0 = 70000000000; // 7 000 000 m em dmm
const E0 = 5000000000; // 500 000 m em dmm
const ARQUIVOS = [
  { dt: "2026-01-10", criadoEm: "2026-02-01T10:00:00Z" },
  { dt: "2026-03-05", criadoEm: "2026-03-06T10:00:00Z" },
  { dt: null, criadoEm: "2026-04-01T10:00:00Z" },
  { dt: "2026-03-05", criadoEm: "2026-03-07T10:00:00Z" },
];

/** 4 arquivos x 600 pontos; cópias exatas (de outro arquivo e do mesmo arquivo) e cópia a 3 mm (arquivo 3). */
function gerarPontos(): Ponto[] {
  const cru = (f: number, p: number) => {
    const k = f * 10000 + p;
    return { n: N0 + (r(3 * k + 1) % 3000000), e: E0 + (r(3 * k + 2) % 3000000), z: 1000000 + (r(3 * k) % 500000) };
  };
  const saida: Ponto[] = [];
  for (let f = 1; f <= 4; f++) {
    for (let p = 0; p < 600; p++) {
      const [sf, sp] = f === 1 && p % 50 === 1 ? [1, p - 1] : f > 1 && p % 5 === 0 ? [1, p] : f === 3 && p % 7 === 0 ? [1, p] : [f, p];
      const dez = f === 3 && p % 7 === 0 && p % 5 !== 0 ? 30 : 0;
      const s = cru(sf, sp);
      saida.push({ f, p, n: s.n, e: s.e + dez, z: cru(f, p).z });
    }
  }
  return saida;
}

/** 1 000 consultas em dmm: exatas, nas bordas de bloco, a 5,0000 e 5,0001 m, em coincidentes, a 3 mm e ao acaso. */
function gerarConsultas(pts: Ponto[]): { i: number; n: number; e: number }[] {
  const pt = (f: number, p: number) => pts[(f - 1) * 600 + p];
  return Array.from({ length: 1000 }, (_, i) => {
    const t = i % 10, j = Math.floor(i / 10), k = 100000 + i;
    const nb = N0 - 100000 + (r(3 * k + 1) % 3200000), eb = E0 - 100000 + (r(3 * k + 2) % 3200000);
    const borda = (c: number) => 1000000 * (1 + (r(3 * k) % 2)) - 60000 + (r(3 * k + c) % 120000);
    switch (t) {
      case 0: { const a = pt(1, (j * 6) % 600); return { i, n: a.n, e: a.e }; }
      case 1: return { i, n: N0 + borda(1), e: eb };
      case 2: return { i, n: nb, e: E0 + borda(2) };
      case 3: { const a = pt(1, (j * 6 + 1) % 600); return { i, n: a.n, e: a.e + (j % 2 === 0 ? 50000 : 50001) }; }
      case 4: { const a = pt(1, 5 * (j % 100)); return { i, n: a.n, e: a.e }; }
      case 5: { const a = pt(3, (j * 7) % 600); return { i, n: a.n, e: a.e }; }
      default: return { i, n: nb, e: eb };
    }
  });
}

/** Linhas `i:achou:norte:leste:cota:n_no_lugar:cota_min:cota_max:arquivo` (dmm), como o caso C1235 monta no SQL. */
function linhasDoTypeScript() {
  const pts = gerarPontos();
  const blocos: (BlocoParaBusca & { arq: number; parte: number })[] = [];
  for (let f = 1; f <= 4; f++) {
    const doArquivo = pts.filter((p) => p.f === f).map((p) => ({ norte: p.n / 10000, leste: p.e / 10000, cota: p.z / 10000 }));
    for (const g of agruparEmBlocos(doArquivo)) {
      blocos.push({ bn: g.bn, be: g.be, parte: g.parte, arq: f, dados: lerBloco(montarBloco(g.pontos)), dt: ARQUIVOS[f - 1].dt, criadoEm: ARQUIVOS[f - 1].criadoEm });
    }
  }
  // Ordem do desempate final do SQL: bloco (bn, be), depois arquivo, depois parte.
  blocos.sort((a, b) => a.bn - b.bn || a.be - b.be || a.arq - b.arq || a.parte - b.parte);
  return gerarConsultas(pts).map(({ i, n, e }) => {
    const x = maisProximo(blocos, n / 10000, e / 10000);
    return x
      ? { i, achou: true, linha: [i, 1, x.norteDmm, x.lesteDmm, x.cotaDmm, x.nNoLugar, x.cotaMinDmm, x.cotaMaxDmm, blocos[x.indiceBloco].arq].join(":"), x, arq: blocos[x.indiceBloco].arq }
      : { i, achou: false, linha: `${i}:0`, x: null, arq: 0 };
  });
}

describe("paridade maisProximo x superficie_cota_no_ponto (C1235)", () => {
  const linhas = linhasDoTypeScript();
  const md5 = createHash("md5").update(linhas.map((l) => l.linha).join(",")).digest("hex");
  const comPonto = linhas.filter((l) => l.achou).length;

  it("o conjunto cobre os casos que importam", () => {
    expect(linhas).toHaveLength(1000);
    expect(comPonto).toBeGreaterThan(500);
    expect(comPonto).toBeLessThan(950); // há consultas sem medida
    expect(linhas.filter((l) => l.x && l.x.nNoLugar > 1).length).toBeGreaterThan(60); // medidas coincidentes
    expect(new Set(linhas.filter((l) => l.achou).map((l) => l.arq))).toEqual(new Set([1, 2, 3, 4])); // todos os arquivos ganham alguma vez
    expect(linhas.filter((l) => l.x && l.x.distanciaDmm === 50000).length).toBeGreaterThan(1); // limite do raio incluído
    expect(linhas.filter((l) => l.x && l.x.cotaMinDmm !== l.x.cotaMaxDmm).length).toBeGreaterThan(40); // cotas diferentes no mesmo lugar
  });

  it("o resultado do TypeScript é o literal de ouro do caso C1235 da suíte SQL", () => {
    const i = SUITE.indexOf("-- C1235");
    expect(i).toBeGreaterThan(0);
    const ouro = /'lt_paridade'\) = '([0-9a-f]{32}\/\d+)'/.exec(SUITE.slice(i));
    expect(ouro?.[1]).toBe(`${md5}/${comPonto}`);
  });
});
