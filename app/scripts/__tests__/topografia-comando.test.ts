import { createHash } from "node:crypto";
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

function montar(
  opcoes: {
    tracado?: string;
    env?: Record<string, string>;
    conferirRecusa?: number[];
    falhaConferir?: unknown;
    /** Arquivos de texto extras que `lerArquivo` devolve (por exemplo o JSON de pontos). */
    arquivosEntrada?: Record<string, string>;
    /** Resposta do conferir por eixo e por ponto (índice de 1 a N); sem ela vale `conferirRecusa` para todos os eixos. */
    conferirFn?: (eixoId: string, indice: number) => { aceito: boolean; distanciaM: number | null; motivo?: string | null };
    /** O `gravar` deste eixo falha (simula erro do banco no meio da transação). */
    falhaGravarEixo?: string;
  } = {},
) {
  const conferir = vi.fn<Banco["conferir"]>(async (p) => {
    if (opcoes.falhaConferir) throw opcoes.falhaConferir;
    if (opcoes.conferirFn) {
      return p.pontos.map((_, i) => {
        const r = opcoes.conferirFn!(p.eixoId, i + 1);
        return {
          indice: i + 1, kmConc: i, kmSnv: i, trechoSnv: "BR-999-X", jaExiste: false,
          distanciaM: r.distanciaM, aceito: r.aceito, motivo: r.aceito ? null : (r.motivo ?? "a mais de 30 m do eixo"),
        };
      });
    }
    return p.pontos.map((_, i) => ({
      indice: i + 1,
      kmConc: i,
      kmSnv: i,
      trechoSnv: "BR-999-X",
      jaExiste: false,
      distanciaM: (opcoes.conferirRecusa ?? []).includes(i + 1) ? 45 : 2.5,
      aceito: !(opcoes.conferirRecusa ?? []).includes(i + 1),
      motivo: (opcoes.conferirRecusa ?? []).includes(i + 1) ? "a mais de 30 m do eixo" : null,
    }));
  });
  const gravar = vi.fn<Banco["gravar"]>(async (p) => {
    if (opcoes.falhaGravarEixo === p.eixoId) throw Object.assign(new Error("falha simulada ao gravar"), { code: "23514" });
    return {
      total: p.pontos.length, aceitos: p.pontos.length, gravados: p.pontos.length, recusados: 0, mediados: 0, pontos_em_media: 0,
      acrescentados: p.pontos.length, ja_existentes: 2, recusados_lista: [], recusados_lista_cortada: false,
    };
  });
  // Simulador de transação: o que o `gravar` de dentro faz só vale (`efetivados`) se a função terminar sem erro.
  const efetivados: ParametrosGravar[] = [];
  const estado = { transacoes: 0, rollbacks: 0 };
  const transacao: Banco["transacao"] = async (f) => {
    estado.transacoes++;
    const pendentes: ParametrosGravar[] = [];
    try {
      const r = await f({
        gravar: async (p) => {
          const ret = await gravar(p);
          pendentes.push(p);
          return ret;
        },
      });
      efetivados.push(...pendentes);
      return r;
    } catch (e) {
      estado.rollbacks++;
      throw e;
    }
  };
  const abrirBanco = vi.fn(async () => ({ banco: { conferir, gravar, transacao } as Banco, fechar: vi.fn(async () => {}) }));
  const saidas: string[] = [];
  const erros: string[] = [];
  const arquivos = new Map<string, string>();
  const deps: Dependencias = {
    env: { TOPOGRAFIA_DATABASE_URL: "postgresql://u:senha@db.exemplo.test/estrata_teste", ...(opcoes.env ?? {}) },
    lerArquivo: async (c) => {
      if (c === "tracado.xml") return opcoes.tracado ?? TRACADO;
      if (opcoes.arquivosEntrada && c in opcoes.arquivosEntrada) return opcoes.arquivosEntrada[c];
      throw new Error(`ENOENT: ${c}`);
    },
    abrirFluxo: (c) => {
      // O traçado também abre em fluxo (para o sha256 da etapa "extrair"); as superfícies começam com "s".
      const texto = c === "tracado.xml" ? (opcoes.tracado ?? TRACADO) : c.startsWith("s") ? SUPERFICIE : null;
      if (texto === null) throw new Error(`ENOENT: ${c}`);
      return (async function* () {
        for (let i = 0; i < texto.length; i += 37) yield texto.slice(i, i + 37);
      })();
    },
    gravarArquivo: async (c, t) => void arquivos.set(c, t),
    abrirBanco,
    saida: (m) => void saidas.push(m),
    erro: (m) => void erros.push(m),
  };
  return { deps, conferir, gravar, abrirBanco, saidas, erros, arquivos, efetivados, estado };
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
    expect(t).toMatch(/acrescentadas 12/i);
    expect(t).toMatch(/já gravado.*2/i);
    expect(t).not.toMatch(/substitu/i);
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

// ---------------------------------------------------------------------------
// Duas etapas: extrair (sem banco) e carregar (--pontos), mais a trava de divergência (--max-fora)
// ---------------------------------------------------------------------------

const ARGS_EXTRAIR = ["--tracado", "tracado.xml", "--superficie", "s1.xml", "--extrair", "/tmp/saida-teste/pontos.json"];
const sha = (t: string) => createHash("sha256").update(Buffer.from(t, "utf8")).digest("hex");
const ARGS_PONTOS_BASE = ["--pontos", "pontos.json", "--projeto", UUID_P, "--eixo", UUID_E, "--admin", UUID_U, "--saida", "/tmp/saida-teste"];

/** Dois alinhamentos de 180 m, passo 20 → 10 + 10 = 20 pontos (1 ponto = 5%). */
const TRACADO_20 = montarXml({
  alinhamentos:
    alinhamento("BR-999-A", 100, linha("1000 500", "1000 680", 180)) + alinhamento("BR-999-B", 100, linha("1100 500", "1100 680", 180)),
});

/** Roda a etapa "extrair" e devolve o texto do JSON gravado. */
async function extrairTexto(tracado?: string): Promise<string> {
  const m = montar({ tracado });
  expect(await executar(ARGS_EXTRAIR, m.deps)).toBe(0);
  return m.arquivos.get("/tmp/saida-teste/pontos.json")!;
}

describe("lerArgumentos: etapas", () => {
  it("--extrair só pede --tracado e --superficie", () => {
    const r = lerArgumentos(ARGS_EXTRAIR);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.args.extrair).toBe("/tmp/saida-teste/pontos.json");
  });

  it("--pontos pede projeto, eixo, admin e, sem --dry-run, justificativa e referência", () => {
    expect(lerArgumentos(["--pontos", "pontos.json"]).ok).toBe(false);
    expect(lerArgumentos([...ARGS_PONTOS_BASE]).ok).toBe(false);
    expect(lerArgumentos([...ARGS_PONTOS_BASE, "--dry-run"]).ok).toBe(true);
  });

  it.each([["--tracado", "tracado.xml"], ["--superficie", "s1.xml"], ["--extrair", "x.json"]])(
    "--pontos junto com %s é erro de uso",
    (opcao, valor) => {
      const r = lerArgumentos([...ARGS_PONTOS_BASE, "--dry-run", opcao, valor]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.erros.join("\n")).toContain("--pontos");
    },
  );

  it("--max-fora: padrão 5; aceita 0 a 100; recusa o resto", () => {
    const base = [...ARGS_BASE, "--dry-run"];
    const r = lerArgumentos(base);
    if (r.ok) expect(r.args.maxForaPct).toBe(5);
    const r2 = lerArgumentos([...base, "--max-fora", "12,5"]);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.args.maxForaPct).toBe(12.5);
    for (const ruim of ["-1", "101", "abc"]) {
      const x = lerArgumentos([...base, "--max-fora", ruim]);
      expect(x.ok).toBe(false);
      if (!x.ok) expect(x.erros.join("\n")).toContain("--max-fora");
    }
  });
});

describe("executar: etapa extrair (sem banco)", () => {
  it("grava o JSON versão 1, sem env, sem abrir o banco e sem exigir projeto, eixo, admin nem justificativa", async () => {
    const m = montar({ env: { TOPOGRAFIA_DATABASE_URL: "" } });
    const cod = await executar(ARGS_EXTRAIR, m.deps);
    expect(cod).toBe(0);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(m.conferir).not.toHaveBeenCalled();
    expect(m.erros).toEqual([]);
    const texto = m.arquivos.get("/tmp/saida-teste/pontos.json");
    expect(texto).toBeDefined();
    const j = JSON.parse(texto!);
    expect(j.versao).toBe(1);
    expect(j.fuso).toBe(24);
    expect(j.hemisferio).toBe("S");
    expect(j.passoM).toBe(20);
    expect(j.faixaM).toBe(60);
    expect(j.pontos).toHaveLength(12);
    expect(j.pontos[1]).toEqual({ n: 1000, e: 520, cota: Math.round(z(1000, 520) * 1000) / 1000 });
    expect(j.alinhamentos).toEqual([
      { nome: "BR-999-A", comprimentoM: 100, pontos: 6, semCota: 0 },
      { nome: "BR-999-B", comprimentoM: 100, pontos: 6, semCota: 0 },
    ]);
    const t = m.saidas.join("\n");
    expect(t).toContain("BR-999-A");
    expect(t).toMatch(/12/);
  });

  it("fontes: nome sem caminho, sha256 e bytes do conteúdo (traçado primeiro, depois as superfícies)", async () => {
    const m = montar();
    expect(await executar(["--tracado", "tracado.xml", "--superficie", "s1.xml", "--extrair", "/tmp/o/p.json"], m.deps)).toBe(0);
    const j = JSON.parse(m.arquivos.get("/tmp/o/p.json")!);
    expect(j.fontes).toEqual([
      { nome: "tracado.xml", sha256: sha(TRACADO), bytes: Buffer.byteLength(TRACADO) },
      { nome: "s1.xml", sha256: sha(SUPERFICIE), bytes: Buffer.byteLength(SUPERFICIE) },
    ]);
  });

  it("tira o caminho do nome da fonte", async () => {
    const m = montar();
    m.deps.abrirFluxo = ((orig) => (c: string) => orig(c.split("/").pop()!))(m.deps.abrirFluxo);
    m.deps.lerArquivo = ((orig) => (c: string) => orig(c.split("/").pop()!))(m.deps.lerArquivo);
    expect(await executar(["--tracado", "/dados/a/tracado.xml", "--superficie", "/dados/a/s1.xml", "--extrair", "/tmp/o/p.json"], m.deps)).toBe(0);
    const nomes = JSON.parse(m.arquivos.get("/tmp/o/p.json")!).fontes.map((f: { nome: string }) => f.nome);
    expect(nomes).toEqual(["tracado.xml", "s1.xml"]);
  });

  it("conta os pontos sem cota por alinhamento", async () => {
    const m = montar({
      tracado: montarXml({ alinhamentos: alinhamento("BR-999-A", 100, linha("1000 500", "1000 900", 400)) }),
    });
    expect(await executar(ARGS_EXTRAIR, m.deps)).toBe(0);
    const j = JSON.parse(m.arquivos.get("/tmp/saida-teste/pontos.json")!);
    expect(j.alinhamentos[0].semCota).toBeGreaterThan(0);
    expect(j.alinhamentos[0].pontos + j.alinhamentos[0].semCota).toBe(21);
    expect(m.saidas.join("\n")).toMatch(/sem cota/i);
  });

  it("nenhum ponto com cota: código 1 e não grava arquivo", async () => {
    const m = montar({ tracado: montarXml({ alinhamentos: alinhamento("BR-999-Z", 100, linha("5000 5000", "5000 5100", 100)) }) });
    expect(await executar(ARGS_EXTRAIR, m.deps)).toBe(1);
    expect(m.arquivos.size).toBe(0);
  });

  it("mantém o limite de 100000 pontos", async () => {
    const m = montar();
    expect(await executar([...ARGS_EXTRAIR, "--passo", "0.001"], m.deps)).toBe(1);
    expect(m.erros.join("\n")).toMatch(/100000/);
    expect(m.arquivos.size).toBe(0);
  });
});

describe("executar: etapa carregar (--pontos)", () => {
  it("confere e grava com os mesmos pontos do caminho completo", async () => {
    const completo = montar();
    expect(await executar(ARGS_GRAVAR, completo.deps)).toBe(0);
    const texto = await extrairTexto();
    const m = montar({ arquivosEntrada: { "pontos.json": texto } });
    const cod = await executar(
      [...ARGS_PONTOS_BASE, "--justificativa", "Carga de teste da topografia", "--referencia", "tn.xml sha256:abc", "--datum", "SIRGAS 2000"],
      m.deps,
    );
    expect(cod).toBe(0);
    expect(m.conferir).toHaveBeenCalledTimes(1);
    expect(m.gravar).toHaveBeenCalledTimes(1);
    const c = m.conferir.mock.calls[0][0];
    expect(c.pontos).toEqual(completo.conferir.mock.calls[0][0].pontos);
    expect(c).toMatchObject({ projetoId: UUID_P, eixoId: UUID_E, fuso: 24, hemisferio: "S", limiteM: 30 });
    expect(m.gravar.mock.calls[0][0]).toMatchObject({
      justificativa: "Carga de teste da topografia", fonteRef: "tn.xml sha256:abc", datumVertical: "SIRGAS 2000",
    });
    expect(m.abrirBanco).toHaveBeenCalledWith("postgresql://u:senha@db.exemplo.test/estrata_teste", UUID_U);
    const csv = [...m.arquivos].find(([k]) => k.endsWith(".csv"))![1];
    expect(csv).toContain("BR-999-A");
    expect(csv.split("\n")).toHaveLength(13);
  });

  it("--dry-run com --pontos confere e não grava", async () => {
    const m = montar({ arquivosEntrada: { "pontos.json": await extrairTexto() } });
    expect(await executar([...ARGS_PONTOS_BASE, "--dry-run"], m.deps)).toBe(0);
    expect(m.conferir).toHaveBeenCalledTimes(1);
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("sem TOPOGRAFIA_DATABASE_URL: código 2", async () => {
    const m = montar({ env: { TOPOGRAFIA_DATABASE_URL: "" }, arquivosEntrada: { "pontos.json": await extrairTexto() } });
    expect(await executar([...ARGS_PONTOS_BASE, "--dry-run"], m.deps)).toBe(2);
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  describe("arquivo inválido é recusado, em português, sem abrir o banco", () => {
    const bom = async () => JSON.parse(await extrairTexto());
    const casos: [string, (j: Record<string, any>) => unknown, RegExp][] = [
      ["versão diferente de 1", (j) => ({ ...j, versao: 2 }), /vers/i],
      ["sem a versão", (j) => ({ ...j, versao: undefined }), /vers/i],
      ["fuso fora do Brasil", (j) => ({ ...j, fuso: 99 }), /fuso/i],
      ["hemisfério inválido", (j) => ({ ...j, hemisferio: "X" }), /hemisf/i],
      ["cota que não é número", (j) => ({ ...j, pontos: [{ n: 1, e: 2, cota: "x" }, ...j.pontos.slice(1)] }), /pontos/i],
      ["cota nula",(j) => ({ ...j, pontos: [{ n: 1, e: 2, cota: null }, ...j.pontos.slice(1)] }), /pontos/i],
      ["sem pontos", (j) => ({ ...j, pontos: [], alinhamentos: [] }), /pontos/i],
      ["soma dos alinhamentos diferente do total de pontos", (j) => ({ ...j, alinhamentos: j.alinhamentos.slice(1) }), /alinhamentos/i],
      ["sha256 que não é hexadecimal", (j) => ({ ...j, fontes: [{ nome: "a.xml", sha256: "zz", bytes: 1 }] }), /sha256/i],
    ];
    it.each(casos)("%s", async (_nome, mudar, padrao) => {
      const m = montar({ arquivosEntrada: { "pontos.json": JSON.stringify(mudar(await bom())) } });
      const cod = await executar([...ARGS_PONTOS_BASE, "--dry-run"], m.deps);
      expect(cod).toBe(1);
      expect(m.abrirBanco).not.toHaveBeenCalled();
      const t = m.erros.join("\n");
      expect(t).toContain("pontos.json");
      expect(t).toMatch(padrao);
      expect(t).not.toMatch(/\bat .*\(|ZodError/);
    });

    it("JSON quebrado e arquivo inexistente", async () => {
      const m = montar({ arquivosEntrada: { "pontos.json": "{ não é json" } });
      expect(await executar([...ARGS_PONTOS_BASE, "--dry-run"], m.deps)).toBe(1);
      expect(m.erros.join("\n")).toMatch(/JSON/);
      const m2 = montar();
      expect(await executar([...ARGS_PONTOS_BASE, "--dry-run"], m2.deps)).toBe(1);
      expect(m2.erros.join("\n")).toContain("pontos.json");
      expect(m.abrirBanco).not.toHaveBeenCalled();
      expect(m2.abrirBanco).not.toHaveBeenCalled();
    });

    it("lote com mais de 100000 pontos", async () => {
      const j = await bom();
      j.pontos = Array.from({ length: 100001 }, () => ({ n: 1, e: 2, cota: 3 }));
      j.alinhamentos = [{ nome: "BR-999-A", comprimentoM: 1, pontos: 100001, semCota: 0 }];
      const m = montar({ arquivosEntrada: { "pontos.json": JSON.stringify(j) } });
      expect(await executar([...ARGS_PONTOS_BASE, "--dry-run"], m.deps)).toBe(1);
      expect(m.erros.join("\n")).toMatch(/100000/);
      expect(m.abrirBanco).not.toHaveBeenCalled();
    });
  });

  it("--fuso ou --hemisferio que diverge do arquivo é erro; igual ao do arquivo passa", async () => {
    const texto = await extrairTexto();
    const m = montar({ arquivosEntrada: { "pontos.json": texto } });
    expect(await executar([...ARGS_PONTOS_BASE, "--dry-run", "--fuso", "23"], m.deps)).toBe(2);
    expect(m.erros.join("\n")).toMatch(/fuso.*24|24.*fuso/i);
    const m2 = montar({ arquivosEntrada: { "pontos.json": texto } });
    expect(await executar([...ARGS_PONTOS_BASE, "--dry-run", "--hemisferio", "N"], m2.deps)).toBe(2);
    expect(m2.erros.join("\n")).toMatch(/hemisf/i);
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(m2.abrirBanco).not.toHaveBeenCalled();
    const m3 = montar({ arquivosEntrada: { "pontos.json": texto } });
    expect(await executar([...ARGS_PONTOS_BASE, "--dry-run", "--fuso", "24", "--hemisferio", "S"], m3.deps)).toBe(0);
  });

  it("combinações proibidas: nada é lido nem aberto", async () => {
    const m = montar();
    const lerArquivo = vi.spyOn(m.deps, "lerArquivo");
    for (const extra of [["--tracado", "tracado.xml"], ["--superficie", "s1.xml"], ["--extrair", "x.json"]]) {
      expect(await executar([...ARGS_PONTOS_BASE, "--dry-run", ...extra], m.deps)).toBe(2);
    }
    expect(lerArquivo).not.toHaveBeenCalled();
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });
});

describe("executar: trava de divergência (--max-fora)", () => {
  const completo = (extra: string[] = []) => [...ARGS_GRAVAR, ...extra];

  it("acima de 5%: não grava, sai com código 3, diz o percentual e escreve o relatório", async () => {
    const m = montar({ conferirRecusa: [1] }); // 1 de 12 = 8,3%
    const cod = await executar(completo(), m.deps);
    expect(cod).toBe(3);
    expect(m.gravar).not.toHaveBeenCalled();
    expect(m.conferir).toHaveBeenCalledTimes(1);
    expect(m.erros.join("\n")).toMatch(/8,3\s?%/);
    expect(m.erros.join("\n")).toContain("--max-fora");
    const csv = [...m.arquivos].find(([k]) => k.endsWith(".csv"));
    expect(csv).toBeDefined();
    expect(csv![1].match(/recusado/g)).toHaveLength(1);
  });

  it("exatamente 5% grava; acima de 5% (10%) recusa", async () => {
    const igual = montar({ tracado: TRACADO_20, conferirRecusa: [1] }); // 1 de 20 = 5%
    expect(await executar(completo(), igual.deps)).toBe(0);
    expect(igual.gravar).toHaveBeenCalledTimes(1);
    const acima = montar({ tracado: TRACADO_20, conferirRecusa: [1, 2] }); // 2 de 20 = 10%
    expect(await executar(completo(), acima.deps)).toBe(3);
    expect(acima.gravar).not.toHaveBeenCalled();
  });

  it("zero recusados grava", async () => {
    const m = montar();
    expect(await executar(ARGS_GRAVAR, m.deps)).toBe(0);
    expect(m.gravar).toHaveBeenCalledTimes(1);
  });

  it("--max-fora muda o corte", async () => {
    const mais = montar({ tracado: TRACADO_20, conferirRecusa: [1, 2] }); // 10%
    expect(await executar(completo(["--max-fora", "10"]), mais.deps)).toBe(0);
    expect(mais.gravar).toHaveBeenCalledTimes(1);
    const menos = montar({ tracado: TRACADO_20, conferirRecusa: [1] }); // 5%
    expect(await executar(completo(["--max-fora", "4.9"]), menos.deps)).toBe(3);
    expect(menos.gravar).not.toHaveBeenCalled();
    const zero = montar({ tracado: TRACADO_20, conferirRecusa: [1] });
    expect(await executar(completo(["--max-fora", "0"]), zero.deps)).toBe(3);
    const cem = montar({ conferirRecusa: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
    expect(await executar(completo(["--max-fora", "100"]), cem.deps)).toBe(0);
  });

  it("--dry-run acima do corte só avisa e sai com 0", async () => {
    const m = montar({ conferirRecusa: [1, 2, 3] });
    expect(await executar([...ARGS_BASE, "--dry-run"], m.deps)).toBe(0);
    expect(m.gravar).not.toHaveBeenCalled();
    expect(m.saidas.join("\n")).toMatch(/seria recusada|recusaria/i);
    expect(m.saidas.join("\n")).toMatch(/25,0\s?%/);
    expect([...m.arquivos].some(([k]) => k.endsWith(".csv"))).toBe(true);
  });

  it("vale também para o caminho com --pontos", async () => {
    const texto = await extrairTexto();
    const recusa = montar({ conferirRecusa: [1, 2], arquivosEntrada: { "pontos.json": texto } });
    const args = [...ARGS_PONTOS_BASE, "--justificativa", "Carga de teste da topografia", "--referencia", "tn.xml sha256:abc"];
    expect(await executar(args, recusa.deps)).toBe(3);
    expect(recusa.gravar).not.toHaveBeenCalled();
    expect([...recusa.arquivos].some(([k]) => k.endsWith(".csv"))).toBe(true);
    const passa = montar({ conferirRecusa: [1, 2], arquivosEntrada: { "pontos.json": texto } });
    expect(await executar([...args, "--max-fora", "20"], passa.deps)).toBe(0);
    expect(passa.gravar).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Vários eixos (--eixo repetido): cada ponto vai para o eixo que o aceita mais perto
// ---------------------------------------------------------------------------

const UUID_E1 = UUID_E;
const UUID_E2 = "00000000-0000-0000-0000-0000000000e2";
const UUID_E3 = "00000000-0000-0000-0000-0000000000e3";
/** ARGS_GRAVAR com os eixos dados no lugar do `--eixo` único. */
const comEixos = (eixos: string[], extra: string[] = []) => {
  const base = ARGS_GRAVAR.flatMap((a, i, v) => (a === "--eixo" || v[i - 1] === "--eixo" ? [] : [a]));
  return [...base, ...eixos.flatMap((e) => ["--eixo", e]), ...extra];
};
const lerResumo = (arquivos: Map<string, string>) => {
  const t = arquivos.get("/tmp/saida-teste/topografia-resumo.json");
  expect(t).toBeDefined();
  return JSON.parse(t!);
};
/** 12 pontos: 1 a 6 no alinhamento A, 7 a 12 no B. E1 aceita os do A; E2, os do B. */
const disjuntos = (eixo: string, i: number) => {
  const doE1 = i <= 6;
  const aceito = eixo === UUID_E1 ? doE1 : !doE1;
  return { aceito, distanciaM: aceito ? 3 : 80 };
};

describe("lerArgumentos: vários eixos", () => {
  it("--eixo pode repetir (ou levar vários valores) e guarda a ordem da linha de comando", () => {
    for (const argv of [comEixos([UUID_E1, UUID_E2]), [...comEixos([]), "--eixo", UUID_E1, UUID_E2]]) {
      const r = lerArgumentos(argv);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.args.eixos).toEqual([UUID_E1, UUID_E2]);
    }
  });

  it("o mesmo uuid duas vezes é erro de uso; uuid inválido também", () => {
    const r = lerArgumentos(comEixos([UUID_E1, UUID_E2, UUID_E1]));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erros.join("\n")).toMatch(/--eixo.*(repet|duplic)/i);
    expect(lerArgumentos(comEixos([UUID_E1, "nao-e-uuid"])).ok).toBe(false);
  });
});

describe("executar: vários eixos", () => {
  it("pontos disjuntos: confere todos os eixos com todos os pontos e grava cada eixo só com os seus", async () => {
    const m = montar({ conferirFn: disjuntos });
    expect(await executar(comEixos([UUID_E1, UUID_E2]), m.deps)).toBe(0);
    expect(m.conferir).toHaveBeenCalledTimes(2);
    expect(m.conferir.mock.calls.map((c) => c[0].eixoId)).toEqual([UUID_E1, UUID_E2]);
    for (const c of m.conferir.mock.calls) expect(c[0].pontos).toHaveLength(12);
    expect(m.gravar).toHaveBeenCalledTimes(2);
    const [g1, g2] = m.gravar.mock.calls.map((c) => c[0]);
    expect(g1.eixoId).toBe(UUID_E1);
    expect(g2.eixoId).toBe(UUID_E2);
    const todos = m.conferir.mock.calls[0][0].pontos;
    expect(g1.pontos).toEqual(todos.slice(0, 6));
    expect(g2.pontos).toEqual(todos.slice(6));
    expect(g1).toMatchObject({ projetoId: UUID_P, justificativa: "Carga de teste da topografia", fonteRef: "tn.xml sha256:abc" });
    const t = m.saidas.join("\n");
    expect(t).toContain(UUID_E1);
    expect(t).toContain(UUID_E2);
    expect(t).toMatch(/acrescentadas/i);
    expect(t).not.toMatch(/substitu/i);
  });

  it("ponto aceito por dois eixos fica com o de menor distância; empate, com o primeiro da linha de comando", async () => {
    const m = montar({
      conferirFn: (eixo, i) => {
        if (eixo === UUID_E1) return { aceito: true, distanciaM: 10 };
        // E2 é mais perto nos pontos 1 a 3, empata no 12 e é mais longe nos demais
        if (i <= 3) return { aceito: true, distanciaM: 4 };
        if (i === 12) return { aceito: true, distanciaM: 10 };
        return { aceito: true, distanciaM: 25 };
      },
    });
    expect(await executar(comEixos([UUID_E1, UUID_E2]), m.deps)).toBe(0);
    const todos = m.conferir.mock.calls[0][0].pontos;
    const g = new Map(m.gravar.mock.calls.map((c) => [c[0].eixoId, c[0].pontos]));
    expect(g.get(UUID_E2)).toEqual(todos.slice(0, 3));
    expect(g.get(UUID_E1)).toEqual(todos.slice(3));
    // com os eixos na ordem inversa, o empate do ponto 12 passa para E2
    const m2 = montar({ conferirFn: (eixo, i) => (eixo === UUID_E1 ? { aceito: true, distanciaM: 10 } : { aceito: true, distanciaM: i === 12 ? 10 : 25 }) });
    expect(await executar(comEixos([UUID_E2, UUID_E1]), m2.deps)).toBe(0);
    const g2 = new Map(m2.gravar.mock.calls.map((c) => [c[0].eixoId, c[0].pontos]));
    expect(g2.get(UUID_E2)).toHaveLength(1);
    expect(g2.get(UUID_E1)).toHaveLength(11);
  });

  it("não atribui por ordem: o primeiro eixo não leva o ponto que o segundo aceita mais perto", async () => {
    const m = montar({ conferirFn: (eixo) => ({ aceito: true, distanciaM: eixo === UUID_E1 ? 20 : 1 }) });
    expect(await executar(comEixos([UUID_E1, UUID_E2]), m.deps)).toBe(0);
    // E1 não recebe ponto nenhum: não é gravado
    expect(m.gravar.mock.calls.map((c) => c[0].eixoId)).toEqual([UUID_E2]);
    expect(m.gravar.mock.calls[0][0].pontos).toHaveLength(12);
  });

  it("ponto recusado por todos os eixos conta na trava e vai para o CSV sem eixo", async () => {
    const m = montar({ conferirFn: (eixo, i) => (i === 12 ? { aceito: false, distanciaM: eixo === UUID_E1 ? 45 : 38, motivo: eixo === UUID_E1 ? "a 45 m" : "a 38 m" } : disjuntos(eixo, i)) });
    const cod = await executar(comEixos([UUID_E1, UUID_E2]), m.deps); // 1 de 12 = 8,3%
    expect(cod).toBe(3);
    expect(m.gravar).not.toHaveBeenCalled();
    expect(m.erros.join("\n")).toMatch(/8,3\s?%/);
    const csv = m.arquivos.get("/tmp/saida-teste/topografia-conferencia.csv")!.split("\n");
    expect(csv[0]).toBe("alinhamento;estaca_m;distancia_m;situacao;eixo");
    expect(csv).toHaveLength(13);
    expect(csv[12]).toMatch(/;recusado;$/);
    expect(csv[1]).toMatch(new RegExp(`;aceito;${UUID_E1}$`));
    expect(csv[7]).toMatch(new RegExp(`;aceito;${UUID_E2}$`));
    // o recusado guarda o motivo do eixo em que ficou mais perto (E2, a 38 m)
    const r = lerResumo(m.arquivos);
    expect(r.recusadosLista).toHaveLength(1);
    expect(r.recusadosLista[0]).toMatchObject({ indice: 12, motivo: "a 38 m", distanciaM: 38 });
  });

  it("a trava vale sobre o total: um eixo sozinho recusaria mais de 5%, o conjunto não", async () => {
    const sozinho = montar({ conferirFn: disjuntos });
    // só E1: 6 dos 12 pontos recusados (50%)
    expect(await executar(comEixos([UUID_E1]), sozinho.deps)).toBe(3);
    const junto = montar({ conferirFn: disjuntos });
    expect(await executar(comEixos([UUID_E1, UUID_E2]), junto.deps)).toBe(0);
    expect(junto.gravar).toHaveBeenCalledTimes(2);
  });

  it("grava os eixos na mesma transação: falha no segundo desfaz o primeiro", async () => {
    const m = montar({ conferirFn: disjuntos, falhaGravarEixo: UUID_E2 });
    const cod = await executar(comEixos([UUID_E1, UUID_E2]), m.deps);
    expect(cod).toBe(1);
    expect(m.estado.transacoes).toBe(1);
    expect(m.estado.rollbacks).toBe(1);
    expect(m.gravar).toHaveBeenCalledTimes(2); // E1 chegou a gravar dentro da transação
    expect(m.efetivados).toHaveLength(0); // mas nada valeu
    expect(m.erros.join("\n")).toMatch(/falha simulada/);
    expect(lerResumo(m.arquivos).gravou).toBe(false);
    // sem falha, os dois valem de uma vez
    const ok = montar({ conferirFn: disjuntos });
    expect(await executar(comEixos([UUID_E1, UUID_E2]), ok.deps)).toBe(0);
    expect(ok.estado).toEqual({ transacoes: 1, rollbacks: 0 });
    expect(ok.efetivados.map((p) => p.eixoId)).toEqual([UUID_E1, UUID_E2]);
  });

  it("eixo que não recebeu ponto não é gravado e é avisado", async () => {
    const m = montar({ conferirFn: (eixo) => ({ aceito: eixo === UUID_E1, distanciaM: eixo === UUID_E1 ? 3 : 90 }) });
    expect(await executar(comEixos([UUID_E1, UUID_E2, UUID_E3]), m.deps)).toBe(0);
    expect(m.gravar.mock.calls.map((c) => c[0].eixoId)).toEqual([UUID_E1]);
    const t = m.saidas.join("\n");
    expect(t).toMatch(new RegExp(`${UUID_E2}[^\\n]*(nenhum ponto|sem ponto)`, "i"));
    expect(t).toMatch(new RegExp(`${UUID_E3}[^\\n]*(nenhum ponto|sem ponto)`, "i"));
    const r = lerResumo(m.arquivos);
    expect(r.eixos.map((e: { eixo: string; pontos: number }) => [e.eixo, e.pontos])).toEqual([[UUID_E1, 12], [UUID_E2, 0], [UUID_E3, 0]]);
    expect(r.eixos[1].gravacao).toBeUndefined();
  });

  it("--dry-run: não grava, mostra a divisão por eixo e escreve o resumo com gravou false", async () => {
    const m = montar({ conferirFn: disjuntos });
    expect(await executar([...comEixos([UUID_E1, UUID_E2]), "--dry-run"], m.deps)).toBe(0);
    expect(m.gravar).not.toHaveBeenCalled();
    expect(m.estado.transacoes).toBe(0);
    const r = lerResumo(m.arquivos);
    expect(r.gravou).toBe(false);
    expect(r.eixos.map((e: { pontos: number }) => e.pontos)).toEqual([6, 6]);
  });
});

describe("executar: topografia-resumo.json", () => {
  it("tem total, recusados, percentual, corte, gravou e, por eixo, pontos, km, distâncias e a gravação", async () => {
    const m = montar({
      conferirFn: (eixo, i) => (i === 12 ? { aceito: false, distanciaM: 50, motivo: "a mais de 30 m do eixo" } : { ...disjuntos(eixo, i), distanciaM: disjuntos(eixo, i).aceito ? i : 80 }),
    });
    expect(await executar(comEixos([UUID_E1, UUID_E2], ["--max-fora", "10"]), m.deps)).toBe(0);
    const r = lerResumo(m.arquivos);
    expect(r).toMatchObject({ total: 12, recusados: 1, corte: 10, gravou: true });
    expect(r.percentual).toBeCloseTo(8.33, 1);
    expect(r.eixos).toHaveLength(2);
    // km_conc devolvido pelo simulador é o índice do ponto menos 1 (0 a 11)
    expect(r.eixos[0]).toMatchObject({ eixo: UUID_E1, pontos: 6, kmIni: 0, kmFim: 5, distanciaMaxM: 6 });
    expect(r.eixos[0].distanciaMediaM).toBeCloseTo(3.5, 5);
    expect(r.eixos[0].gravacao).toMatchObject({ aceitos: 6, gravados: 6, mediados: 0, acrescentados: 6, jaExistentes: 2 });
    expect(r.eixos[0].gravacao).not.toHaveProperty("substituidos");
    expect(r.eixos[1]).toMatchObject({ eixo: UUID_E2, pontos: 5, kmIni: 6, kmFim: 10, distanciaMaxM: 11 });
    expect(r.recusadosLista).toEqual([{ indice: 12, n: expect.any(Number), e: expect.any(Number), motivo: "a mais de 30 m do eixo", distanciaM: 50 }]);
  });

  it("sai mesmo quando a trava recusa; a lista de recusados vai até 200", async () => {
    const m = montar({ tracado: TRACADO_20, conferirFn: () => ({ aceito: false, distanciaM: null, motivo: "sem trecho" }) });
    expect(await executar(comEixos([UUID_E1, UUID_E2]), m.deps)).toBe(3);
    const r = lerResumo(m.arquivos);
    expect(r).toMatchObject({ total: 20, recusados: 20, gravou: false, corte: 5 });
    expect(r.percentual).toBe(100);
    expect(r.recusadosLista).toHaveLength(20);
    expect(r.recusadosLista[0]).toMatchObject({ indice: 1, motivo: "sem trecho", distanciaM: null });
  });

  it("um eixo só: igual ao de hoje, com o eixo no CSV e no resumo", async () => {
    const m = montar();
    expect(await executar(ARGS_GRAVAR, m.deps)).toBe(0);
    expect(m.conferir).toHaveBeenCalledTimes(1);
    expect(m.gravar).toHaveBeenCalledTimes(1);
    expect(m.estado.transacoes).toBe(0);
    expect(m.gravar.mock.calls[0][0].pontos).toHaveLength(12);
    const csv = m.arquivos.get("/tmp/saida-teste/topografia-conferencia.csv")!.split("\n");
    expect(csv[1]).toMatch(new RegExp(`;aceito;${UUID_E}$`));
    const r = lerResumo(m.arquivos);
    expect(r).toMatchObject({ total: 12, recusados: 0, percentual: 0, gravou: true });
    expect(r.eixos).toHaveLength(1);
    expect(r.eixos[0]).toMatchObject({ eixo: UUID_E, pontos: 12 });
  });
});
