import { createHash } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { agruparEmBlocos, montarBloco, type Ponto } from "@/lib/domain/superficie/bloco";
import { executar, lerArgumentos, type Dependencias } from "../superficie-comando";

// Tudo fictício. Origem das coordenadas: N 8 000 000 m, E 300 000 m (blocos de 100 m).
const N0 = 8_000_000;
const E0 = 300_000;
type P = [n: number, e: number, z: number];

// Superfície A: pontos na borda do bloco. Os pontos 2 e 3 caem no mesmo bloco (a borda é decidida em 0,1 mm);
// o ponto 4 fica 0,06 mm abaixo da borda, no bloco de baixo.
const A: P[] = [
  [N0, E0, 100],
  [N0 + 100, E0, 101],
  [N0 + 99.99995, E0, 102],
  [N0 + 99.99994, E0, 103],
  [N0 + 50, E0 + 50, 104],
  [N0 + 50, E0 + 150, 105],
];
// Superfície B (numeração própria): dois pontos na mesma posição de 0,1 mm com cotas diferentes (0,5 m), um a 5 mm.
const B: P[] = [
  [N0 + 200, E0 + 200, 10],
  [N0 + 200, E0 + 200, 10.5],
  [N0 + 200.005, E0 + 200, 11],
  [N0 + 300, E0 + 300, 12],
];
const pontosXml = (ps: P[]) => ps.map(([n, e, z], i) => `<P id="${i + 1}">${n.toFixed(5)} ${e.toFixed(5)} ${z}</P>`).join("");
const superficie = (nome: string, ps: P[], faces: string[], extra = "") =>
  `<Surface name="${nome}"><Definition surfType="TIN"><Pnts>${pontosXml(ps)}${extra}</Pnts><Faces>${faces.join("")}</Faces></Definition></Surface>`;
const arquivo = (...s: string[]) => `<?xml version="1.0"?><LandXML version="1.2"><Surfaces>${s.join("")}</Surfaces></LandXML>`;

const XML = arquivo(
  superficie("A", A, ["<F>1 2 5</F>", "<F>2 5 6</F>", '<F i="1">1 2 3</F>', "<F>1 2 99</F>", "<F>1 2</F>"]),
  superficie("B", B, ["<F>1 3 4</F>", "<F>2 3 4</F>"]),
);
const PONTOS_TODOS: Ponto[] = [...A, ...B].map(([norte, leste, cota]) => ({ norte, leste, cota }));

function montar(texto: string | Error = XML) {
  const abrirBanco = vi.fn(async () => {
    throw new Error("abrirBanco não pode ser chamado");
  });
  const abrirFluxo = vi.fn((_c: string) => {
    if (texto instanceof Error) throw texto;
    return (async function* () {
      for (let i = 0; i < texto.length; i += 64) yield texto.slice(i, i + 64);
    })();
  });
  const saidas: string[] = [];
  const erros: string[] = [];
  const deps: Dependencias = { abrirFluxo, abrirBanco, saida: (m) => saidas.push(m), erro: (m) => erros.push(m) };
  return { deps, abrirBanco, abrirFluxo, saida: () => saidas.join("\n"), erro: () => erros.join("\n") };
}

describe("lerArgumentos", () => {
  it("exige --arquivo e recusa opção desconhecida, fuso fora da faixa e hemisfério norte no fuso 24", () => {
    const r = lerArgumentos(["--fuso", "30", "--tamanho", "1"]);
    expect(r.ok).toBe(false);
    const erros = r.ok ? [] : r.erros.join("|");
    expect(erros).toContain("Falta --arquivo");
    expect(erros).toContain("Opção desconhecida");
    expect(erros).toContain("--fuso");
    const n = lerArgumentos(["--arquivo", "a.xml", "--fuso", "24", "--hemisferio", "N"]);
    expect(n.ok).toBe(false);
  });

  it("aceita as opções da carga completa sem usá-las", () => {
    const r = lerArgumentos(["--arquivo", "a.xml", "--projeto", "p", "--superficie", "s", "--admin", "u", "--justificativa", "texto", "--dry-run"]);
    expect(r.ok).toBe(true);
  });
});

describe("executar sem --dry-run", () => {
  it("recusa com mensagem clara e saída 2, sem abrir arquivo nem banco", async () => {
    const m = montar();
    const codigo = await executar(["--arquivo", "a.xml"], m.deps);
    expect(codigo).toBe(2);
    expect(m.erro()).toContain("--dry-run");
    expect(m.abrirFluxo).not.toHaveBeenCalled();
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });
});

describe("executar --dry-run", () => {
  it("dá as contagens conhecidas do arquivo sintético, sem abrir banco", async () => {
    const m = montar();
    const codigo = await executar(["--arquivo", "/tmp/levantamento-ficticio.xml", "--dry-run"], m.deps);
    expect(codigo).toBe(0);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    const r = m.saida();
    expect(r).toContain("arquivo: levantamento-ficticio.xml");
    expect(r).toContain(`${Buffer.byteLength(XML)} bytes`);
    expect(r).toContain(createHash("sha256").update(XML).digest("hex"));
    expect(r).toContain("<Surface> no arquivo: 2");
    expect(r).toContain("pontos: 10 lidos, 0 inválidos");
    expect(r).toContain("faces: 7 lidas, 1 invisíveis, 4 válidas, 1 sem ponto, 1 inválidas");
    // Blocos: (A) 3 pontos, 2 pontos, 1 ponto; (B) 3 pontos, 1 ponto.
    expect(r).toContain("blocos de 100 m: 5 (5 partes)");
    expect(r).toContain("pontos por bloco: média 2,0, mediana 2, máximo 3");
    expect(r).toContain("blocos acima de 250.000 pontos: 0");
  });

  it("os bytes de bloco são os do codec: 440 por bloco mais 12 por ponto", async () => {
    const blocos = agruparEmBlocos(PONTOS_TODOS);
    const esperado = blocos.reduce((s, b) => s + montarBloco(b.pontos).length, 0);
    expect(blocos).toHaveLength(5);
    expect(esperado).toBe(5 * 440 + 12 * 10);
    const m = montar();
    await executar(["--arquivo", "a.xml", "--dry-run"], m.deps);
    expect(m.saida()).toContain(`bytes de bloco: ${esperado.toLocaleString("pt-BR")}`);
  });

  it("conta a repetição dentro de cada <Surface>, com o intervalo de cotas", async () => {
    const m = montar();
    await executar(["--arquivo", "a.xml", "--dry-run"], m.deps);
    const r = m.saida();
    // Mesma posição de 0,1 mm: em A os pontos 2 e 3 (a borda arredonda para o mesmo lugar; cotas 1 m distantes) e em B os dois
    // primeiros (0,5 m distantes).
    expect(r).toContain("mesma posição de 0,1 mm: grupos: 2, pontos além do primeiro: 2, grupos com cota diferente: 2, maior intervalo de cota: 1,00 m");
    // Célula de 1 cm: os mesmos dois grupos de A e B, mais o terceiro ponto de B (a 5 mm).
    expect(r).toContain("mesma célula de 1 cm (aproximação): grupos: 2, pontos além do primeiro: 3");
  });

  it("conta os ladrilhos de 128 m que as faces tocam, por caixa (limite superior)", async () => {
    const m = montar();
    await executar(["--arquivo", "a.xml", "--dry-run"], m.deps);
    expect(m.saida()).toMatch(/ladrilhos de 128 m tocados por faces \(limite superior, por caixa da face\): \d+/);
  });

  it("ponto não numérico: relatório completo, saída 3 e nenhum banco", async () => {
    const m = montar(arquivo(superficie("A", A, ["<F>1 2 5</F>"], '<P id="7">abc 300000 10</P>')));
    const codigo = await executar(["--arquivo", "a.xml", "--dry-run"], m.deps);
    expect(codigo).toBe(3);
    expect(m.saida()).toContain("pontos: 6 lidos, 1 inválidos");
    expect(m.erro()).toContain("1 ponto(s) inválido(s)");
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it("ponto que não cabe no bloco (norte negativo) também é inválido: saída 3", async () => {
    const m = montar(arquivo(superficie("A", [...A, [-5, E0, 1]], ["<F>1 2 5</F>"])));
    const codigo = await executar(["--arquivo", "a.xml", "--dry-run"], m.deps);
    expect(codigo).toBe(3);
    expect(m.saida()).toContain("1 inválidos");
  });

  it("cota fora do int32 em 0,1 mm (acima de 214 km) é inválida: saída 3", async () => {
    const m = montar(arquivo(superficie("A", [...A, [N0, E0, 300000]], ["<F>1 2 5</F>"])));
    expect(await executar(["--arquivo", "a.xml", "--dry-run"], m.deps)).toBe(3);
  });

  it("registra fuso de origem e de destino; fuso diferente = conversão a fazer na carga, só avisada", async () => {
    const igual = montar();
    await executar(["--arquivo", "a.xml", "--dry-run", "--fuso", "24", "--hemisferio", "S", "--datum", "Imbituba"], igual.deps);
    expect(igual.saida()).toContain("fuso de origem: 24 S; de destino: 24 S (sem conversão)");
    expect(igual.saida()).toContain("datum vertical: Imbituba");

    const outro = montar();
    await executar(["--arquivo", "a.xml", "--dry-run", "--fuso", "23", "--hemisferio", "S", "--fuso-destino", "24"], outro.deps);
    expect(outro.saida()).toContain("fuso de origem: 23 S; de destino: 24 S (convertido na carga");

    const sem = montar();
    await executar(["--arquivo", "a.xml", "--dry-run"], sem.deps);
    expect(sem.saida()).toContain("fuso de origem: não informado");
  });

  it("arquivo que não abre: saída 1", async () => {
    const m = montar(new Error("ENOENT"));
    expect(await executar(["--arquivo", "nada.xml", "--dry-run"], m.deps)).toBe(1);
    expect(m.erro()).toContain("ENOENT");
  });
});
