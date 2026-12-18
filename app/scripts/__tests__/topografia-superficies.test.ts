import { describe, it, expect, vi, beforeEach } from "vitest";
import { executar, type Dependencias } from "../topografia-comando";
import { montarXml, alinhamento, linha } from "../../lib/domain/landxml/__tests__/fixtures";

// Várias superfícies, uma por vez: o índice de uma não pode ficar retido ao abrir a próxima, e onde duas se
// sobrepõem a cota é a MÉDIA. Tudo fictício (rodovia BR-999). Plano base z = 100 + 0,1 N + 0,2 E.

const eventos = vi.hoisted(() => [] as string[]);

vi.mock("@/lib/domain/landxml", async (importar) => {
  const real = await importar<typeof import("@/lib/domain/landxml")>();
  return {
    ...real,
    construirIndice: (tri: ArrayLike<number>, celulaM?: number) => {
      eventos.push(`construir:${tri.length / 9}`);
      return real.construirIndice(tri, celulaM);
    },
    cotaNoPonto: (indice: Parameters<typeof real.cotaNoPonto>[0], n: number, e: number) => {
      eventos.push(`cota:${indice.quantidade}`);
      return real.cotaNoPonto(indice, n, e);
    },
  };
});

const plano = (n: number, e: number) => 100 + 0.1 * n + 0.2 * e;

/** <Surface> retangular de malha 10 m: N 990..1010 (3 linhas), E de eIni a eFim. */
function superficie(eIni: number, eFim: number, desloc = 0): string {
  const es: number[] = [];
  for (let e = eIni; e <= eFim; e += 10) es.push(e);
  const ns = [990, 1000, 1010];
  const id = (i: number, j: number) => i * es.length + j + 1;
  const pontos = ns.flatMap((n, i) => es.map((e, j) => `<P id="${id(i, j)}">${n} ${e} ${plano(n, e) + desloc}</P>`)).join("");
  const faces: string[] = [];
  for (let i = 0; i < ns.length - 1; i++) {
    for (let j = 0; j < es.length - 1; j++) {
      faces.push(`<F>${id(i, j)} ${id(i + 1, j)} ${id(i + 1, j + 1)}</F>`, `<F>${id(i, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)}</F>`);
    }
  }
  return `<Surface name="TN"><Definition surfType="TIN"><Pnts>${pontos}</Pnts><Faces>${faces.join("")}</Faces></Definition></Surface>`;
}
const arquivo = (...superficies: string[]) => `<LandXML><Surfaces>${superficies.join("")}</Surfaces></LandXML>`;
/** Triângulos de uma superfície: (colunas - 1) × 2 linhas de células × 2. */
const triangulos = (eIni: number, eFim: number) => ((eFim - eIni) / 10) * 2 * 2;

// Eixo de 200 m (E 500 a 700), passo 20 → 11 pontos.
const TRACADO = montarXml({ alinhamentos: alinhamento("BR-999-A", 100, linha("1000 500", "1000 700", 200)) });

function montar(fontes: Record<string, string>) {
  const saidas: string[] = [];
  const erros: string[] = [];
  const gravados = new Map<string, string>();
  const deps: Dependencias = {
    env: {},
    lerArquivo: async (c) => {
      if (c === "tracado.xml") return TRACADO;
      throw new Error(`ENOENT: ${c}`);
    },
    abrirFluxo: (c) => {
      eventos.push(`abrir:${c}`);
      const texto = c === "tracado.xml" ? TRACADO : fontes[c];
      if (texto === undefined) throw new Error(`ENOENT: ${c}`);
      return (async function* () {
        for (let i = 0; i < texto.length; i += 997) yield texto.slice(i, i + 997);
      })();
    },
    gravarArquivo: async (c, t) => void gravados.set(c, t),
    abrirBanco: vi.fn(async () => {
      throw new Error("a etapa extrair não abre banco");
    }),
    saida: (m) => void saidas.push(m),
    erro: (m) => void erros.push(m),
  };
  const extrair = async (...nomes: string[]) => {
    const argv = ["--tracado", "tracado.xml", ...nomes.flatMap((n) => ["--superficie", n]), "--extrair", "p.json"];
    const cod = await executar(argv, deps);
    return { cod, json: gravados.has("p.json") ? JSON.parse(gravados.get("p.json")!) : null };
  };
  return { extrair, saidas, erros };
}

beforeEach(() => {
  eventos.length = 0;
});

describe("várias superfícies, uma por vez", () => {
  it("sem sobreposição, o resultado é o mesmo de uma superfície só com tudo", async () => {
    const s1 = superficie(480, 590);
    const s2 = superficie(610, 730);
    const separadas = montar({ "s1.xml": arquivo(s1), "s2.xml": arquivo(s2) });
    const a = await separadas.extrair("s1.xml", "s2.xml");
    const junta = montar({ "tudo.xml": arquivo(s1, s2) });
    const b = await junta.extrair("tudo.xml");
    expect(a.cod).toBe(0);
    expect(b.cod).toBe(0);
    expect(a.json.pontos).toEqual(b.json.pontos);
    // E = 600 cai entre as duas superfícies: sem cota; os outros 10 pontos seguem o plano.
    expect(a.json.pontos).toHaveLength(10);
    expect(a.json.alinhamentos[0]).toMatchObject({ pontos: 10, semCota: 1 });
    for (const p of a.json.pontos) expect(p.cota).toBeCloseTo(plano(p.n, p.e), 3);
    expect(a.json.pontos.map((p: { e: number }) => p.e)).toEqual([500, 520, 540, 560, 580, 620, 640, 660, 680, 700]);
  });

  it("onde duas superfícies cobrem o ponto, vale a média das cotas e o resumo conta os pontos em média", async () => {
    const m = montar({ "s1.xml": arquivo(superficie(480, 650)), "s2.xml": arquivo(superficie(550, 720, 10)) });
    const r = await m.extrair("s1.xml", "s2.xml");
    expect(r.cod).toBe(0);
    const porE = new Map<number, number>(r.json.pontos.map((p: { e: number; cota: number }) => [p.e, p.cota]));
    expect(r.json.pontos).toHaveLength(11);
    for (const e of [500, 520, 540]) expect(porE.get(e)).toBeCloseTo(plano(1000, e), 3); // só a primeira
    for (const e of [560, 580, 600, 620, 640]) expect(porE.get(e)).toBeCloseTo(plano(1000, e) + 5, 3); // média
    for (const e of [660, 680, 700]) expect(porE.get(e)).toBeCloseTo(plano(1000, e) + 10, 3); // só a segunda
    expect(m.saidas.join("\n")).toMatch(/5 ponto\(s\) em média/);
  });

  it("a ordem das superfícies não muda a média", async () => {
    const m = montar({ "s1.xml": arquivo(superficie(480, 650)), "s2.xml": arquivo(superficie(550, 720, 10)) });
    const ab = await m.extrair("s1.xml", "s2.xml");
    const ba = await m.extrair("s2.xml", "s1.xml");
    expect(ba.json.pontos).toEqual(ab.json.pontos);
  });

  it("constrói um índice por superfície, só com os triângulos dela, e termina de usá-lo antes de abrir a próxima", async () => {
    const m = montar({
      "s1.xml": arquivo(superficie(480, 590)),
      "s2.xml": arquivo(superficie(610, 730)),
      "s3.xml": arquivo(superficie(5000, 5100)), // longe do eixo: nada na faixa
    });
    const r = await m.extrair("s1.xml", "s2.xml", "s3.xml");
    expect(r.cod).toBe(0);
    const n1 = triangulos(480, 590);
    const n2 = triangulos(610, 730);
    // Eventos das superfícies, sem repetição seguida (cada ponto amostrado gera um "cota").
    const seq = eventos.filter((e) => !e.startsWith("abrir:tracado")).filter((e, i, v) => e !== v[i - 1]);
    expect(seq).toEqual([
      "abrir:s1.xml", `construir:${n1}`, `cota:${n1}`,
      "abrir:s2.xml", `construir:${n2}`, `cota:${n2}`,
      "abrir:s3.xml", // sem triângulo na faixa: nem índice se constrói
    ]);
    // Nenhuma chamada recebeu a soma dos triângulos.
    expect(eventos.some((e) => e === `construir:${n1 + n2}`)).toBe(false);
  });
});
