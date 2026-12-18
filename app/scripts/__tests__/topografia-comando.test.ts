import { describe, it, expect, vi } from "vitest";
import { executar, lerArgumentos, type Banco, type Dependencias, type ParametrosGravar } from "../topografia-comando";
import { montarXml, alinhamento, linha } from "../../lib/domain/landxml/__tests__/fixtures";

// Tudo fictício: rodovia BR-999, coordenadas inventadas, plano z = 100 + 0,1 N + 0,2 E.
const z = (n: number, e: number) => 100 + 0.1 * n + 0.2 * e;
const P = (id: number, n: number, e: number) => `<P id="${id}">${n} ${e} ${z(n, e)}</P>`;

const TRACADO = montarXml({
  alinhamentos:
    alinhamento("BR-999-A", 100, linha("1000 500", "1000 600", 100)) +
    alinhamento("BR-999-B", 100, linha("1100 500", "1100 600", 100)),
});
const TRACADO_SEM_CS = montarXml({
  coordenadasXml: "",
  alinhamentos: alinhamento("BR-999-A", 100, linha("1000 500", "1000 600", 100)),
});
// Malha de 25 m (N 900..1200, E 400..700), cada célula em dois triângulos.
const NS = Array.from({ length: 13 }, (_, i) => 900 + i * 25);
const ES = Array.from({ length: 13 }, (_, i) => 400 + i * 25);
const id = (i: number, j: number) => i * 13 + j + 1;
const FACES = NS.slice(0, -1).flatMap((_, i) =>
  ES.slice(0, -1).flatMap((__, j) => [
    `<F>${id(i, j)} ${id(i + 1, j)} ${id(i + 1, j + 1)}</F>`,
    `<F>${id(i, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)}</F>`,
  ]),
);
const SUPERFICIE = `<LandXML><Surfaces><Surface name="TN"><Definition surfType="TIN"><Pnts>${NS.flatMap((n, i) =>
  ES.map((e, j) => P(id(i, j), n, e)),
).join("")}</Pnts><Faces>${FACES.join("")}</Faces></Definition></Surface></Surfaces></LandXML>`;

const UUID_P = "00000000-0000-0000-0000-0000000000a1";
const UUID_E = "00000000-0000-0000-0000-0000000000e1";
const UUID_U = "00000000-0000-0000-0000-0000000a0100";

const ARGS_BASE = [
  "--tracado", "tracado.xml",
  "--superficie", "s1.xml",
  "--projeto", UUID_P,
  "--eixo", UUID_E,
  "--admin", UUID_U,
  "--saida", "/tmp/saida-teste",
];
const ARGS_GRAVAR = [
  ...ARGS_BASE,
  "--justificativa", "Carga de teste da topografia",
  "--referencia", "tn.xml sha256:abc",
  "--datum", "SIRGAS 2000",
  "--data-levantamento", "2026-01-15",
];

function montar(opcoes: { tracado?: string; env?: Record<string, string>; conferirRecusa?: number[]; falhaConferir?: unknown } = {}) {
  const conferir = vi.fn<Banco["conferir"]>(async (p) => {
    if (opcoes.falhaConferir) throw opcoes.falhaConferir;
    return p.pontos.map((_, i) => ({
      indice: i + 1,
      kmConc: i,
      kmSnv: i,
      trechoSnv: "BR-999-X",
      distanciaM: (opcoes.conferirRecusa ?? []).includes(i + 1) ? 45 : 2.5,
      aceito: !(opcoes.conferirRecusa ?? []).includes(i + 1),
      motivo: (opcoes.conferirRecusa ?? []).includes(i + 1) ? "a mais de 30 m do eixo" : null,
    }));
  });
  const gravar = vi.fn<Banco["gravar"]>(async () => ({
    total: 12, aceitos: 12, gravados: 12, recusados: 0, mediados: 0, pontos_em_media: 0, substituidos: 3,
    recusados_lista: [], recusados_lista_cortada: false,
  }));
  const abrirBanco = vi.fn(async () => ({ banco: { conferir, gravar } as Banco, fechar: vi.fn(async () => {}) }));
  const saidas: string[] = [];
  const erros: string[] = [];
  const arquivos = new Map<string, string>();
  const deps: Dependencias = {
    env: { TOPOGRAFIA_DATABASE_URL: "postgresql://u:senha@db.exemplo.test/estrata_teste", ...(opcoes.env ?? {}) },
    lerArquivo: async (c) => {
      if (c === "tracado.xml") return opcoes.tracado ?? TRACADO;
      throw new Error(`ENOENT: ${c}`);
    },
    abrirFluxo: (c) => {
      if (!c.startsWith("s")) throw new Error(`ENOENT: ${c}`);
      return (async function* () {
        for (let i = 0; i < SUPERFICIE.length; i += 37) yield SUPERFICIE.slice(i, i + 37);
      })();
    },
    gravarArquivo: async (c, t) => void arquivos.set(c, t),
    abrirBanco,
    saida: (m) => void saidas.push(m),
    erro: (m) => void erros.push(m),
  };
  return { deps, conferir, gravar, abrirBanco, saidas, erros, arquivos };
}

describe("lerArgumentos", () => {
  it("aceita várias superfícies, valores padrão e o botão --dry-run", () => {
    const r = lerArgumentos([...ARGS_BASE, "--superficie", "s2.xml", "--dry-run"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.args.superficies).toEqual(["s1.xml", "s2.xml"]);
    expect(r.args.passoM).toBe(20);
    expect(r.args.limiteM).toBe(30);
    expect(r.args.faixaM).toBe(60);
    expect(r.args.dryRun).toBe(true);
  });

  it("lista tudo que falta, em português", () => {
    const r = lerArgumentos(["--tracado", "t.xml"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const txt = r.erros.join("\n");
    expect(txt).toContain("--superficie");
    expect(txt).toContain("--projeto");
    expect(txt).toContain("--eixo");
    expect(txt).toContain("--admin");
  });

  it("gravar exige justificativa e referência; dry-run não", () => {
    const g = lerArgumentos(ARGS_BASE);
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.erros.join("\n")).toMatch(/--justificativa[\s\S]*--referencia|--referencia[\s\S]*--justificativa/);
    expect(lerArgumentos([...ARGS_BASE, "--dry-run"]).ok).toBe(true);
  });

  it("recusa uuid, data, número e hemisfério inválidos", () => {
    const r = lerArgumentos([
      ...ARGS_GRAVAR, "--passo", "-3", "--limite", "abc", "--hemisferio", "X", "--fuso", "99", "--data-levantamento", "15/01/2026",
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const txt = r.erros.join("\n");
    expect(txt).toContain("--passo");
    expect(txt).toContain("--limite");
    expect(txt).toContain("--hemisferio");
    expect(txt).toContain("--fuso");
    expect(txt).toContain("--data-levantamento");
    const u = lerArgumentos(ARGS_GRAVAR.map((a) => (a === UUID_E ? "nao-e-uuid" : a)));
    expect(u.ok).toBe(false);
  });
});

describe("executar", () => {
  it("--dry-run confere, escreve o relatório e não grava", async () => {
    const m = montar();
    const cod = await executar([...ARGS_BASE, "--dry-run"], m.deps);
    expect(cod).toBe(0);
    expect(m.conferir).toHaveBeenCalledTimes(1);
    expect(m.gravar).not.toHaveBeenCalled();
    const p = m.conferir.mock.calls[0][0];
    expect(p.projetoId).toBe(UUID_P);
    expect(p.eixoId).toBe(UUID_E);
    expect(p.fuso).toBe(24);
    expect(p.hemisferio).toBe("S");
    expect(p.limiteM).toBe(30);
    // dois alinhamentos de 100 m, passo 20 → 6 + 6 pontos, num lote só
    expect(p.pontos).toHaveLength(12);
    expect(p.pontos[1]).toEqual({ n: 1000, e: 520, cota: Math.round(z(1000, 520) * 1000) / 1000 });
    const csv = [...m.arquivos].find(([c]) => c.endsWith(".csv"));
    expect(csv).toBeDefined();
    expect(csv![0].startsWith("/tmp/saida-teste")).toBe(true);
    expect(csv![1]).toContain("alinhamento;estaca_m;distancia_m;situacao");
    expect(csv![1].split("\n")).toHaveLength(13);
    expect(m.saidas.join("\n")).toMatch(/nada foi gravado|--dry-run/i);
  });

  it("sem --dry-run chama conferir e depois gravar com os argumentos certos", async () => {
    const m = montar();
    const cod = await executar(ARGS_GRAVAR, m.deps);
    expect(cod).toBe(0);
    expect(m.abrirBanco).toHaveBeenCalledWith("postgresql://u:senha@db.exemplo.test/estrata_teste", UUID_U);
    expect(m.conferir).toHaveBeenCalledTimes(1);
    expect(m.gravar).toHaveBeenCalledTimes(1);
    const g: ParametrosGravar = m.gravar.mock.calls[0][0];
    expect(g).toMatchObject({
      projetoId: UUID_P,
      eixoId: UUID_E,
      fuso: 24,
      hemisferio: "S",
      limiteM: 30,
      justificativa: "Carga de teste da topografia",
      fonteRef: "tn.xml sha256:abc",
      datumVertical: "SIRGAS 2000",
      dtLevantamento: "2026-01-15",
    });
    expect(g.pontos).toHaveLength(12);
    const t = m.saidas.join("\n");
    expect(t).toContain("12");
    expect(t).toMatch(/gravados/i);
    expect(t).toMatch(/substitu/i);
  });

  it("a senha da conexão nunca aparece na saída; o servidor e o banco aparecem", async () => {
    const m = montar();
    await executar(ARGS_GRAVAR, m.deps);
    const t = [...m.saidas, ...m.erros].join("\n");
    expect(t).not.toContain("senha");
    expect(t).toContain("db.exemplo.test");
    expect(t).toContain("estrata_teste");
  });

  it("ponto recusado pelo banco entra no resumo e o CSV marca como recusado", async () => {
    const m = montar({ conferirRecusa: [3, 4] });
    const cod = await executar([...ARGS_BASE, "--dry-run"], m.deps);
    expect(cod).toBe(0);
    const csv = [...m.arquivos].find(([c]) => c.endsWith(".csv"))![1];
    expect(csv.match(/recusado/g)).toHaveLength(2);
    expect(m.saidas.join("\n")).toMatch(/recusados.*2|2.*recusad/i);
  });

  it("argumento faltando: código 2, mensagem clara, sem pilha, sem ler arquivo nem abrir banco", async () => {
    const m = montar();
    const lerArquivo = vi.spyOn(m.deps, "lerArquivo");
    const cod = await executar(["--tracado", "tracado.xml"], m.deps);
    expect(cod).toBe(2);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(lerArquivo).not.toHaveBeenCalled();
    const t = m.erros.join("\n");
    expect(t).toContain("--eixo");
    expect(t).not.toMatch(/\bat .*\(|Error:/);
  });

  it("sem TOPOGRAFIA_DATABASE_URL: código 2 e não usa DATABASE_URL_ADMIN", async () => {
    const m = montar({ env: { TOPOGRAFIA_DATABASE_URL: "", DATABASE_URL_ADMIN: "postgresql://x@producao/y" } });
    const cod = await executar([...ARGS_BASE, "--dry-run"], m.deps);
    expect(cod).toBe(2);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(m.erros.join("\n")).toContain("TOPOGRAFIA_DATABASE_URL");
  });

  it("traçado sem sistema de coordenadas: exige --fuso e --hemisferio; com eles segue", async () => {
    const m = montar({ tracado: TRACADO_SEM_CS });
    expect(await executar([...ARGS_BASE, "--dry-run"], m.deps)).toBe(2);
    expect(m.erros.join("\n")).toMatch(/--fuso/);
    const m2 = montar({ tracado: TRACADO_SEM_CS });
    expect(await executar([...ARGS_BASE, "--dry-run", "--fuso", "23", "--hemisferio", "S"], m2.deps)).toBe(0);
    expect(m2.conferir.mock.calls[0][0]).toMatchObject({ fuso: 23, hemisferio: "S" });
  });

  it("--fuso do argumento vale sobre o do arquivo", async () => {
    const m = montar();
    expect(await executar([...ARGS_BASE, "--dry-run", "--fuso", "22"], m.deps)).toBe(0);
    expect(m.conferir.mock.calls[0][0].fuso).toBe(22);
  });

  it("arquivo inexistente: mensagem em português, código 1, sem pilha", async () => {
    const m = montar();
    const cod = await executar(ARGS_BASE.map((a) => (a === "s1.xml" ? "nao-existe.xml" : a)).concat("--dry-run"), m.deps);
    expect(cod).toBe(1);
    expect(m.erros.join("\n")).toContain("nao-existe.xml");
    expect(m.erros.join("\n")).not.toMatch(/\bat .*\(/);
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it("nenhum ponto com cota (superfície não cobre o eixo): código 1 e não chama o banco", async () => {
    const m = montar({ tracado: montarXml({ alinhamentos: alinhamento("BR-999-Z", 100, linha("5000 5000", "5000 5100", 100)) }) });
    const cod = await executar([...ARGS_BASE, "--dry-run"], m.deps);
    expect(cod).toBe(1);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(m.erros.join("\n")).toMatch(/nenhum ponto/i);
  });

  it("erro 42501 do banco vira mensagem sobre permissão do administrador", async () => {
    const m = montar({ falhaConferir: Object.assign(new Error("Sem permissão para a topografia do perfil."), { code: "42501" }) });
    const cod = await executar([...ARGS_BASE, "--dry-run"], m.deps);
    expect(cod).toBe(1);
    expect(m.erros.join("\n")).toMatch(/administrador/i);
    expect(m.erros.join("\n")).not.toMatch(/\bat .*\(/);
  });

  it("lote com mais de 100000 pontos é recusado antes do banco, sem fatiar", async () => {
    const m = montar();
    // passo de 0,001 m sobre 200 m → mais de 100000 pontos
    const cod = await executar([...ARGS_BASE, "--dry-run", "--passo", "0.001"], m.deps);
    expect(cod).toBe(1);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(m.erros.join("\n")).toMatch(/100000/);
  });
});
