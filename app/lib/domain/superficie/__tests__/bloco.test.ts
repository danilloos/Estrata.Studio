import { describe, it, expect } from "vitest";
import { agruparEmBlocos, chaveDoBloco, lerBloco, maisProximo, montarBloco, quantizar, type Ponto } from "../bloco";
import { BLOCO_FORMATO, BLOCO_LIMITES } from "../constantes";
import { OURO_HEX, OURO_PONTOS } from "./ouro";

/** Gerador com semente (mulberry32): sem dependência, mesma sequência sempre. */
function gerador(semente: number): () => number {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const montar = (pontos: Ponto[]) => agruparEmBlocos(pontos).map((g) => ({ bn: g.bn, be: g.be, parte: g.parte, bytes: montarBloco(g.pontos) }));

describe("quantizar", () => {
  it("arredonda metade para longe do zero, em 0,1 mm", () => {
    expect(quantizar(1234.56785)).toBe(12345679);
    expect(quantizar(-1234.56785)).toBe(-12345679);
    expect(quantizar(0.00005)).toBe(1);
    expect(quantizar(-0.00005)).toBe(-1);
    expect(quantizar(-0.00004)).toBe(0);
    expect(Object.is(quantizar(-0.00004), 0)).toBe(true);
    expect(quantizar(7123456.1234)).toBe(71234561234);
  });
});

describe("borda de bloco (C.2)", () => {
  it("o ponto em k x 100 m, um pouco abaixo e um pouco acima cai no bloco certo", () => {
    for (const k of [1, 3, 71234]) {
      const exato = chaveDoBloco(quantizar(k * 100), quantizar(k * 100));
      expect(exato).toEqual({ bn: k, be: k, dn: 0, de: 0 });
      // k x 100 - 0,00005 m = k x 1 000 000 - 0,5 dmm: arredonda para cima, para o bloco k.
      const abaixo = chaveDoBloco(quantizar(k * 100 - 0.00005), quantizar(k * 100 - 0.00005));
      expect(abaixo).toEqual({ bn: k, be: k, dn: 0, de: 0 });
      const acima = chaveDoBloco(quantizar(k * 100 + 0.00005), quantizar(k * 100 + 0.00005));
      expect(acima).toEqual({ bn: k, be: k, dn: 1, de: 1 });
      // 0,0001 m abaixo ainda é o bloco anterior, no último dmm.
      const antes = chaveDoBloco(quantizar(k * 100 - 0.0001), quantizar(k * 100 - 0.0001));
      expect(antes).toEqual({ bn: k - 1, be: k - 1, dn: 999999, de: 999999 });
    }
  });

  it("cada ponto vai para um bloco só e a coordenada fica em 0..999 999", () => {
    const pts: Ponto[] = [100, 99.99995, 100.00005, 99.9999, 200].map((v) => ({ norte: 7000000 + v, leste: 300000 + v, cota: 1 }));
    const blocos = agruparEmBlocos(pts);
    expect(blocos.reduce((s, b) => s + b.pontos.length, 0)).toBe(pts.length);
    for (const b of blocos) for (const p of b.pontos) {
      expect(p.dn).toBeGreaterThanOrEqual(0);
      expect(p.dn).toBeLessThanOrEqual(BLOCO_LIMITES.coordenadaMax);
      expect(p.de).toBeGreaterThanOrEqual(0);
      expect(p.de).toBeLessThanOrEqual(BLOCO_LIMITES.coordenadaMax);
    }
  });
});

describe("partes acima de 250 000 pontos", () => {
  it("o bloco com 250 001 pontos vira duas partes, 250 000 e 1", () => {
    const r = gerador(7);
    const pts: Ponto[] = Array.from({ length: BLOCO_LIMITES.pontosPorParte + 1 }, () => ({ norte: 7000000 + r() * 99, leste: 300000 + r() * 99, cota: r() * 100 }));
    const blocos = agruparEmBlocos(pts);
    expect(blocos.map((b) => [b.bn, b.be, b.parte, b.pontos.length])).toEqual([
      [70000, 3000, 0, BLOCO_LIMITES.pontosPorParte],
      [70000, 3000, 1, 1],
    ]);
    expect(montarBloco(blocos[0].pontos).length).toBe(BLOCO_FORMATO.cabecalhoBytes + BLOCO_FORMATO.bytesPorPonto * BLOCO_LIMITES.pontosPorParte);
  });
});

describe("ordem determinística", () => {
  it("o mesmo conjunto em outra ordem gera os mesmos blocos, byte a byte", () => {
    const r = gerador(11);
    const pts: Ponto[] = Array.from({ length: 5000 }, () => ({ norte: 7000000 + r() * 350, leste: 300000 + r() * 350, cota: r() * 50 - 10 }));
    const emb = [...pts];
    for (let i = emb.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [emb[i], emb[j]] = [emb[j], emb[i]]; }
    const a = montar(pts), b = montar(emb);
    expect(a.map((x) => [x.bn, x.be, x.parte, hex(x.bytes)])).toEqual(b.map((x) => [x.bn, x.be, x.parte, hex(x.bytes)]));
    expect(a.map((x) => [x.bn, x.be])).toEqual([...a].sort((p, q) => p.bn - q.bn || p.be - q.be).map((x) => [x.bn, x.be]));
  });
});

describe("ida e volta", () => {
  it("100 000 pontos aleatórios voltam sem perda além de 0,05 mm", () => {
    const r = gerador(2026);
    const pts: Ponto[] = Array.from({ length: 100000 }, () => ({ norte: 7000000 + r() * 450, leste: 300000 + r() * 450, cota: r() * 950 - 50 }));
    const lidos: [number, number, number][] = [];
    for (const g of montar(pts)) {
      const l = lerBloco(g.bytes);
      expect(l.n).toBe(l.dn.length);
      for (let i = 0; i < l.n; i++) lidos.push([g.bn * 1000000 + l.dn[i], g.be * 1000000 + l.de[i], l.dz[i]]);
    }
    expect(lidos.length).toBe(pts.length);
    const esperados = pts.map((p): [number, number, number] => [quantizar(p.norte), quantizar(p.leste), quantizar(p.cota)]);
    const ord = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    lidos.sort(ord); esperados.sort(ord);
    expect(lidos).toEqual(esperados);
    // perda em metros: cada valor original contra o lido (mesma quantização, então no máximo meio dmm)
    let maior = 0;
    for (const p of pts) maior = Math.max(maior, Math.abs(p.norte - quantizar(p.norte) / 10000), Math.abs(p.leste - quantizar(p.leste) / 10000), Math.abs(p.cota - quantizar(p.cota) / 10000));
    // 0,05 mm, mais o ruído de ponto flutuante do próprio valor de entrada (norte ~ 7 000 000 m tem ulp ~ 1e-9 m)
    expect(maior).toBeLessThanOrEqual(0.00005 + 1e-8);
  });

  it("guarda cota negativa", () => {
    const [g] = agruparEmBlocos([{ norte: 7000050, leste: 300050, cota: -12.3456 }]);
    const l = lerBloco(montarBloco(g.pontos));
    expect(l.dz[0]).toBe(-123456);
    expect(l.caixa).toEqual({ nMin: l.dn[0], nMax: l.dn[0], eMin: l.de[0], eMax: l.de[0], zMin: -123456, zMax: -123456 });
  });
});

describe("vetor de ouro", () => {
  it("o bloco fixo monta para o hexadecimal do SQL e lê de volta", () => {
    const bytes = montarBloco([...OURO_PONTOS].reverse());
    expect(hex(bytes)).toBe(OURO_HEX);
    const l = lerBloco(Uint8Array.from(Buffer.from(OURO_HEX, "hex")));
    expect(l.n).toBe(3);
    expect([...l.dn]).toEqual([5, 150000, 999999]);
    expect([...l.de]).toEqual([7, 250000, 999999]);
    expect([...l.dz]).toEqual([-123456, 987654, 0]);
    expect(l.celulas[0]).toBe(0);
    expect(l.celulas[12]).toBe(0 + 1);
    expect(l.celulas[100]).toBe(3);
  });
});

describe("maisProximo (espelho da regra SQL)", () => {
  // bloco (10, 20): canto em norte 1 000 000 m x leste 2 000 000 m. Valores fictícios.
  const N0 = 1000000, E0 = 2000000;
  const ler = (pts: Ponto[]) => agruparEmBlocos(pts).map((g) => ({ bn: g.bn, be: g.be, dados: lerBloco(montarBloco(g.pontos)) }));

  it("devolve o ponto clicado, a distância zero", () => {
    const r = maisProximo(ler([{ norte: N0 + 50, leste: E0 + 50, cota: 12.5 }, { norte: N0 + 53, leste: E0 + 50, cota: 99 }]), N0 + 50, E0 + 50);
    expect(r).toMatchObject({ cotaDmm: 125000, distanciaDmm: 0, nNoLugar: 1 });
  });

  it("aceita até 5 m e recusa acima, e acha o vizinho do outro lado da borda do bloco", () => {
    const p: Ponto[] = [{ norte: N0 + 100 + 0.0001, leste: E0 + 10, cota: 7 }]; // bloco bn=10001
    expect(maisProximo(ler(p), N0 + 100 - 4.99, E0 + 10)).not.toBeNull();
    expect(maisProximo(ler(p), N0 + 100 - 5.01, E0 + 10)).toBeNull();
    expect(maisProximo(ler(p), N0 + 100 - 4.99, E0 + 10)!.cotaDmm).toBe(70000);
  });

  it("repetidos: mesma distância escolhe o levantamento mais recente e mostra o intervalo de cotas", () => {
    const antigo = ler([{ norte: N0 + 10, leste: E0 + 10, cota: 100 }])[0];
    const novo = ler([{ norte: N0 + 10, leste: E0 + 10, cota: 102 }, { norte: N0 + 10.005, leste: E0 + 10, cota: 101 }])[0];
    const r = maisProximo([{ ...antigo, dt: "2024-01-10" }, { ...novo, dt: "2025-03-02" }], N0 + 10, E0 + 10)!;
    expect(r.cotaDmm).toBe(1020000);
    expect(r.nNoLugar).toBe(3);
    expect([r.cotaMinDmm, r.cotaMaxDmm]).toEqual([1000000, 1020000]);
    // sem data nas duas: vale a mais recente em criado_em, depois a primeira da lista
    const r2 = maisProximo([{ ...antigo, criadoEm: "2025-02-01" }, { ...novo, criadoEm: "2025-01-01" }], N0 + 10, E0 + 10)!;
    expect(r2.cotaDmm).toBe(1000000);
  });
});
