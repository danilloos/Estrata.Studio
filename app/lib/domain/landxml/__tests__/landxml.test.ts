import { describe, it, expect } from "vitest";
import { lerLandXml, posicaoNaEstaca, amostrarEixo, cotaNaEstaca } from "../index";
import type { Alinhamento, DadosLandXml } from "../index";
import { montarXml, linha, arco, alinhamento, CS_UTM_24S } from "./fixtures";

function ler(xml: string): DadosLandXml {
  const r = lerLandXml(xml);
  if (!r.ok) throw new Error(`esperava ok, veio erro: ${r.erro}`);
  return r.dados;
}
function primeiro(xml: string): Alinhamento {
  return ler(xml).alinhamentos[0];
}

// Reta 3-4-5 ampliada: (N 1000, E 2000) -> (N 1030, E 2040); comprimento 50.
const RETA = linha("1000 2000", "1030 2040", 50);

// Círculo de centro (N 1000, E 2000), raio 100. Quarto de volta = 100 * pi / 2.
const QUARTO = (100 * Math.PI) / 2; // 157,0796...
// Ponto do meio (45 graus): desloca R*sen45 = R*cos45 = 70,7107 em N e em E em relação ao centro.
const D45 = 100 * Math.SQRT1_2;

describe("lerLandXml: reta simples", () => {
  it("lê cabeçalho, unidade, elementos e comprimento", () => {
    const d = ler(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA) }));
    expect(d.versao).toBe("1.2");
    expect(d.unidadeLinear).toBe("meter");
    expect(d.alinhamentos).toHaveLength(1);
    const a = d.alinhamentos[0];
    expect(a.nome).toBe("EIXO-A");
    expect(a.comprimento).toBe(50);
    expect(a.estacaInicial).toBe(0);
    expect(a.erro).toBeNull();
    expect(a.elementos).toHaveLength(1);
    expect(a.elementos[0]).toMatchObject({
      tipo: "reta",
      inicio: { norte: 1000, leste: 2000 },
      fim: { norte: 1030, leste: 2040 },
      comprimento: 50,
      estacaInicial: 0,
    });
    expect(a.avisos).toEqual([]);
  });

  it("posicaoNaEstaca interpola na reta, respeitando staStart", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA, "", "100") }));
    expect(a.estacaInicial).toBe(100);
    const meio = posicaoNaEstaca(a, 125)!;
    expect(meio.norte).toBeCloseTo(1015, 6);
    expect(meio.leste).toBeCloseTo(2020, 6);
    expect(posicaoNaEstaca(a, 100)).toEqual({ norte: 1000, leste: 2000 });
    expect(posicaoNaEstaca(a, 150)!.leste).toBeCloseTo(2040, 6);
  });

  it("posicaoNaEstaca devolve null fora do alinhamento", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA) }));
    expect(posicaoNaEstaca(a, -1)).toBeNull();
    expect(posicaoNaEstaca(a, 50.5)).toBeNull();
  });

  it("staStart minúsculo (ruído do Civil 3D) vira 0", () => {
    const a = primeiro(
      montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA, "", "-0.000000001467") }),
    );
    expect(a.estacaInicial).toBe(0);
  });
});

describe("arcos: ponto do meio conferido à mão", () => {
  // ccw (anti-horário, vendo N para cima e E para a direita): parte de leste do centro (θ=0),
  // sobe para o norte. Fim: N=1100, E=2000. Meio (θ=45°): N = 1000 + 70,7107, E = 2000 + 70,7107.
  it("arco ccw", () => {
    const geom = arco("ccw", "1000 2100", "1000 2000", "1100 2000", QUARTO, 100);
    const a = primeiro(montarXml({ alinhamentos: alinhamento("ARC", QUARTO, geom) }));
    expect(a.elementos[0]).toMatchObject({ tipo: "arco", sentido: "ccw", raio: 100 });
    const meio = posicaoNaEstaca(a, QUARTO / 2)!;
    expect(meio.norte).toBeCloseTo(1000 + D45, 3);
    expect(meio.leste).toBeCloseTo(2000 + D45, 3);
    const fim = posicaoNaEstaca(a, QUARTO)!;
    expect(fim.norte).toBeCloseTo(1100, 3);
    expect(fim.leste).toBeCloseTo(2000, 3);
  });

  // cw (horário): parte de leste do centro e desce para o sul. Fim: N=900, E=2000.
  // Meio (θ=-45°): N = 1000 - 70,7107, E = 2000 + 70,7107.
  it("arco cw", () => {
    const geom = arco("cw", "1000 2100", "1000 2000", "900 2000", QUARTO, 100);
    const a = primeiro(montarXml({ alinhamentos: alinhamento("ARC", QUARTO, geom) }));
    const meio = posicaoNaEstaca(a, QUARTO / 2)!;
    expect(meio.norte).toBeCloseTo(1000 - D45, 3);
    expect(meio.leste).toBeCloseTo(2000 + D45, 3);
    const fim = posicaoNaEstaca(a, QUARTO)!;
    expect(fim.norte).toBeCloseTo(900, 3);
    expect(fim.leste).toBeCloseTo(2000, 3);
  });

  it("reta seguida de arco: estaca do arco soma o comprimento da reta", () => {
    // Reta de 50 m terminando em (N 1000, E 2100); depois o arco ccw.
    const r = linha("1000 2150", "1000 2100", 50);
    const geom = r + arco("ccw", "1000 2100", "1000 2000", "1100 2000", QUARTO, 100);
    const a = primeiro(montarXml({ alinhamentos: alinhamento("MIX", 50 + QUARTO, geom) }));
    expect(a.elementos[1].estacaInicial).toBeCloseTo(50, 9);
    const meio = posicaoNaEstaca(a, 50 + QUARTO / 2)!;
    expect(meio.norte).toBeCloseTo(1000 + D45, 3);
    expect(meio.leste).toBeCloseTo(2000 + D45, 3);
    expect(a.avisos).toEqual([]);
  });
});

describe("amostrarEixo", () => {
  it("amostra a cada passo e inclui o fim", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA) }));
    const pts = amostrarEixo(a, 20);
    expect(pts.map((p) => p.estaca)).toEqual([0, 20, 40, 50]);
    expect(pts[1].norte).toBeCloseTo(1012, 6);
    expect(pts[1].leste).toBeCloseTo(2016, 6);
    expect(pts[3]).toMatchObject({ estaca: 50, norte: 1030, leste: 2040 });
  });

  it("não duplica o fim quando o passo divide o comprimento", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA) }));
    expect(amostrarEixo(a, 25).map((p) => p.estaca)).toEqual([0, 25, 50]);
  });

  it("passo inválido devolve lista vazia; alinhamento com erro também", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA) }));
    expect(amostrarEixo(a, 0)).toEqual([]);
    expect(amostrarEixo(a, -5)).toEqual([]);
  });
});

describe("alinhamento sem perfil", () => {
  it("devolve listas vazias de perfis e greides", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA) }));
    expect(a.perfisTerreno).toEqual([]);
    expect(a.greides).toEqual([]);
  });
});

describe("perfil do terreno e greide", () => {
  const perfil = `<Profile name="PERFIL-1">
    <ProfSurf name="TERRENO"><PntList2D>0.000 512.000 20.000 514.000 50.000 520.000</PntList2D></ProfSurf>
    <ProfAlign name="GREIDE"><PVI>0.0 512.3</PVI><ParaCurve length="80.">400.0 515.2</ParaCurve><PVI>900.0 510.0</PVI></ProfAlign>
  </Profile>`;
  const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50, RETA, perfil) }));

  it("lê pontos do terreno", () => {
    expect(a.perfisTerreno).toHaveLength(1);
    expect(a.perfisTerreno[0].nome).toBe("TERRENO");
    expect(a.perfisTerreno[0].pontos).toEqual([
      { estaca: 0, cota: 512 },
      { estaca: 20, cota: 514 },
      { estaca: 50, cota: 520 },
    ]);
  });

  it("lê greide com PVIs e curva parabólica", () => {
    expect(a.greides).toHaveLength(1);
    expect(a.greides[0].nome).toBe("GREIDE");
    expect(a.greides[0].pivs).toEqual([
      { estaca: 0, cota: 512.3, curva: null },
      { estaca: 400, cota: 515.2, curva: { tipo: "parabolica", comprimento: 80 } },
      { estaca: 900, cota: 510, curva: null },
    ]);
  });

  it("cotaNaEstaca interpola linearmente entre vizinhos", () => {
    const p = a.perfisTerreno[0];
    expect(cotaNaEstaca(p, 10)).toBeCloseTo(513, 9);
    expect(cotaNaEstaca(p, 35)).toBeCloseTo(517, 9); // 514 + (15/30)*6
    expect(cotaNaEstaca(p, 20)).toBe(514);
    expect(cotaNaEstaca(p, 0)).toBe(512);
    expect(cotaNaEstaca(p, 50)).toBe(520);
  });

  it("cotaNaEstaca fora do intervalo devolve null", () => {
    const p = a.perfisTerreno[0];
    expect(cotaNaEstaca(p, -0.1)).toBeNull();
    expect(cotaNaEstaca(p, 50.1)).toBeNull();
    expect(cotaNaEstaca({ nome: "x", pontos: [] }, 1)).toBeNull();
  });
});

describe("espiral", () => {
  it("erro só no alinhamento com espiral; os outros seguem", () => {
    const espiral = `<Spiral length="40" radiusEnd="500" radiusStart="INF" rot="ccw" spiType="clothoid"><Start>1000 2000</Start><PI>1000 2100</PI><End>1010 2040</End></Spiral>`;
    const d = ler(
      montarXml({
        alinhamentos:
          alinhamento("COM-ESPIRAL", 40, linha("1000 2000", "1030 2040", 50) + espiral) +
          alinhamento("BOM", 50, RETA),
      }),
    );
    expect(d.alinhamentos).toHaveLength(2);
    const [ruim, bom] = d.alinhamentos;
    expect(ruim.erro).toMatch(/espiral não suportada/i);
    expect(ruim.elementos).toEqual([]);
    expect(posicaoNaEstaca(ruim, 10)).toBeNull();
    expect(amostrarEixo(ruim, 10)).toEqual([]);
    expect(bom.erro).toBeNull();
    expect(bom.elementos).toHaveLength(1);
  });
});

describe("recusas", () => {
  it("arquivo cortado (sem </LandXML>)", () => {
    const r = lerLandXml(montarXml({ alinhamentos: alinhamento("A", 50, RETA), fechar: false }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/cortado|incompleto/i);
  });

  it("unidade em pés", () => {
    const r = lerLandXml(
      montarXml({ unidade: "foot", alinhamentos: alinhamento("A", 50, RETA) }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/unidade/i);
  });

  it("bloco Imperial", () => {
    const r = lerLandXml(
      montarXml({
        unitsXml: '<Units><Imperial linearUnit="foot" areaUnit="squareFoot"></Imperial></Units>',
        alinhamentos: alinhamento("A", 50, RETA),
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/unidade/i);
  });

  it("não é LandXML", () => {
    const r1 = lerLandXml('<?xml version="1.0"?><kml><Document/></kml>');
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.erro).toMatch(/não é (um arquivo )?LandXML/i);
    const r2 = lerLandXml("isto nem é XML");
    expect(r2.ok).toBe(false);
  });
});

describe("CRLF", () => {
  it("lê arquivo com quebras CRLF igual ao com LF", () => {
    const base = { alinhamentos: alinhamento("EIXO-A", 50, RETA) };
    const a = ler(montarXml({ ...base, crlf: true })).alinhamentos[0];
    const b = ler(montarXml(base)).alinhamentos[0];
    expect(a).toEqual(b);
  });
});

describe("avisos de qualidade", () => {
  it("soma dos comprimentos diferente do length do alinhamento", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 60, RETA) }));
    expect(a.avisos).toHaveLength(1);
    expect(a.avisos[0]).toMatch(/soma dos comprimentos/i);
  });

  it("diferença até 0,01 m não avisa", () => {
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 50.005, RETA) }));
    expect(a.avisos).toEqual([]);
  });

  it("salto entre o fim de um elemento e o início do seguinte", () => {
    // Segunda reta começa 0,5 m a leste do fim da primeira.
    const geom = linha("1000 2000", "1030 2040", 50) + linha("1030 2040.5", "1060 2080.5", 50);
    const a = primeiro(montarXml({ alinhamentos: alinhamento("EIXO-A", 100, geom) }));
    expect(a.avisos).toHaveLength(1);
    expect(a.avisos[0]).toMatch(/salto/i);
  });
});

describe("sistema de coordenadas", () => {
  it("extrai fuso e hemisfério de desc", () => {
    const d = ler(montarXml({ alinhamentos: alinhamento("A", 50, RETA) }));
    expect(d.sistemaCoordenadas).toMatchObject({ fuso: 24, hemisferio: "S" });
    expect(d.sistemaCoordenadas?.texto).toContain("UTM Zone 24S");
  });

  it("extrai do ogcWktCode (meridiano central e falso norte) e decodifica &quot;", () => {
    const cs =
      '<CoordinateSystem desc="" ogcWktCode="PROJCS[&quot;X&quot;,PARAMETER[&quot;central_meridian&quot;,-39.0],PARAMETER[&quot;false_northing&quot;,10000000.0]]"></CoordinateSystem>';
    const d = ler(montarXml({ coordenadasXml: cs, alinhamentos: alinhamento("A", 50, RETA) }));
    expect(d.sistemaCoordenadas).toMatchObject({ fuso: 24, hemisferio: "S" });
  });

  it("hemisfério norte pelo falso norte zero", () => {
    const cs =
      '<CoordinateSystem desc="" ogcWktCode="PROJCS[&quot;X&quot;,PARAMETER[&quot;central_meridian&quot;,-45.0],PARAMETER[&quot;false_northing&quot;,0.0]]"></CoordinateSystem>';
    const d = ler(montarXml({ coordenadasXml: cs, alinhamentos: alinhamento("A", 50, RETA) }));
    expect(d.sistemaCoordenadas).toMatchObject({ fuso: 23, hemisferio: "N" });
  });

  it("sem informação: fuso e hemisfério nulos; sem o elemento: sistema nulo", () => {
    const cs = '<CoordinateSystem desc="Local grid"></CoordinateSystem>';
    const d = ler(montarXml({ coordenadasXml: cs, alinhamentos: alinhamento("A", 50, RETA) }));
    expect(d.sistemaCoordenadas).toEqual({ texto: "Local grid", fuso: null, hemisferio: null });
    expect(CS_UTM_24S).toContain("UTM Zone");
  });
});

describe("desempenho", () => {
  it("lê ~1 MB e 16 mil linhas em menos de 1 s", () => {
    const n = 8000;
    const geom: string[] = [];
    for (let i = 0; i < n; i++) {
      const e0 = 500000 + i * 10;
      geom.push(
        `<Line dir="90" length="10"><Start>8650000.00 ${e0}.00</Start><End>8650000.00 ${e0 + 10}.00</End></Line>`,
      );
    }
    const pts: string[] = [];
    for (let i = 0; i < 8000; i++) pts.push(`${(i * 10).toFixed(3)} ${(500 + (i % 7)).toFixed(3)}`);
    const perfil = `<Profile name="P">\n<ProfSurf name="TERRENO"><PntList2D>${pts.join(" ")}</PntList2D></ProfSurf>\n</Profile>`;
    const xml = montarXml({
      alinhamentos: alinhamento("GRANDE", n * 10, "\n" + geom.join("\n") + "\n", perfil),
    });
    expect(xml.split("\n").length).toBeGreaterThan(8000);
    expect(xml.length).toBeGreaterThan(900_000);
    const t0 = performance.now();
    const r = lerLandXml(xml);
    const dt = performance.now() - t0;
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.dados.alinhamentos[0].elementos).toHaveLength(n);
      expect(r.dados.alinhamentos[0].perfisTerreno[0].pontos).toHaveLength(8000);
      expect(r.dados.alinhamentos[0].avisos).toEqual([]);
    }
    expect(dt).toBeLessThan(1000);
  });
});
