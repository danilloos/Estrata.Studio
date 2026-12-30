/**
 * Paridade TypeScript × banco das listas do Cadastro Rodoviário (SEC-5 item 5).
 * As tabelas nascem na migration 0203; o teste lê o arquivo dela.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CENARIOS,
  CENARIOS_GREIDE,
  CURVAS_VERTICAIS,
  FONTES_PERFIL,
  LADOS_EIXO,
  SENTIDOS_EIXO,
  TIPOS_DISPOSITIVO,
  TIPOS_EIXO,
  VERSAO_SNV,
} from "@/lib/cadastro/status";
import { DIST_MAX_PERFIL_KM, curvaDoPiv, greideDaCelula, perfilDeMarcos } from "@/lib/domain/cadastro/greide";
import {
  CASOS_CELULA,
  CASOS_PIV,
  MARCOS,
  PERFIL_DE_MARCOS,
  linhaCelula,
  linhaPiv,
  textoPerfil,
} from "@/lib/domain/cadastro/__tests__/greide_casos";
import { MIGRATIONS_DIR, literais } from "./base_sql";

const arquivo = readdirSync(MIGRATIONS_DIR).find((f) => /^0203_cadastro_eixo\.sql$/.test(f));
const sql = (): string => {
  if (!arquivo) throw new Error("0203_cadastro_eixo.sql não existe");
  return readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
};

/** Os literais da restrição `constraint <nome> check (...)`, escrita numa linha só na migration. */
function restricao(nome: string): string[] {
  const linha = sql()
    .split("\n")
    .find((l) => l.includes(`constraint ${nome} check`));
  if (!linha) throw new Error(`Restrição ${nome} não encontrada na 0203`);
  return literais(linha);
}

const CASOS: [string, readonly string[], () => string[]][] = [
  ["eixo.tipo", TIPOS_EIXO, () => restricao("eixo_tipo_check")],
  ["eixo.cenario", CENARIOS, () => restricao("eixo_cenario_check")],
  ["eixo.sentido", SENTIDOS_EIXO, () => restricao("eixo_sentido_check")],
  ["eixo.lado", LADOS_EIXO, () => restricao("eixo_lado_check")],
  ["dispositivo.tipo", TIPOS_DISPOSITIVO, () => restricao("dispositivo_tipo_check")],
  ["eixo_snv.versao_snv", [VERSAO_SNV], () => restricao("eixo_snv_versao_check")],
];

describe("cadastro: lista TypeScript × banco", () => {
  it.each(CASOS)("%s", (_nome, ts, doBanco) => {
    expect([...ts].sort()).toEqual(doBanco().sort());
  });

  it("a migration 0203 existe", () => {
    expect(arquivo).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Greide (migration 0205)
// ---------------------------------------------------------------------------

const arquivoGreide = readdirSync(MIGRATIONS_DIR).find((f) => /^0205_cadastro_greide\.sql$/.test(f));
const sqlGreide = (): string => {
  if (!arquivoGreide) throw new Error("0205_cadastro_greide.sql não existe");
  return readFileSync(join(MIGRATIONS_DIR, arquivoGreide), "utf8");
};
const restricaoGreide = (nome: string): string[] => {
  const linha = sqlGreide()
    .split("\n")
    .find((l) => l.includes(`constraint ${nome} check`));
  if (!linha) throw new Error(`Restrição ${nome} não encontrada na 0205`);
  return literais(linha);
};

describe("cadastro, greide: lista TypeScript × banco", () => {
  it("eixo_greide_piv.tipo_curva", () => {
    expect([...CURVAS_VERTICAIS].sort()).toEqual(restricaoGreide("eixo_greide_piv_tipo_curva_check").sort());
  });

  it("eixo_perfil.fonte", () => {
    expect([...FONTES_PERFIL].sort()).toEqual(restricaoGreide("eixo_perfil_fonte_check").sort());
  });

  it("a migration 0205 existe", () => {
    expect(arquivoGreide).toBeDefined();
  });

  /** A 0213 troca a restrição do cenário do greide (sem "Existente"), escrita numa linha só. */
  it("eixo_greide_piv.cenario (0213): só Planejado e Executado, como CENARIOS_GREIDE", () => {
    const linha = readFileSync(join(MIGRATIONS_DIR, "0213_eixo_encerrado_km_snv.sql"), "utf8")
      .split("\n")
      .find((l) => !l.trimStart().startsWith("--") && l.includes("constraint eixo_greide_piv_cenario_check check"));
    if (!linha) throw new Error("Restrição eixo_greide_piv_cenario_check não encontrada na 0213");
    expect([...CENARIOS_GREIDE].sort()).toEqual(literais(linha).sort());
    expect(CENARIOS_GREIDE).not.toContain("EXISTENTE");
  });

  it("o cenário do greide é um subconjunto do cenário do eixo, que não muda", () => {
    for (const c of CENARIOS_GREIDE) expect(CENARIOS).toContain(c);
  });
});

/**
 * A regra do greide existe em dois lugares: o banco (gatilho dos PIVs e função da célula, fonte da regra) e
 * `lib/domain/cadastro/greide.ts` (espelho para a tela). Os mesmos casos rodam nos dois: o TypeScript é conferido
 * em `greide.test.ts`; aqui conferimos que a suíte de acesso (que roda no banco) espera exatamente o mesmo texto.
 */
describe("cadastro, greide: os casos de referência do TypeScript são os da suíte do banco", () => {
  const suite = readFileSync(join(__dirname, "../../../db/tests/rls_isolation_test.sql"), "utf8");
  const bloco = suite.slice(suite.indexOf("-- INICIO-CAD-F2"), suite.indexOf("-- FIM-CAD-F2"));

  it("o bloco do greide existe na suíte", () => {
    expect(bloco.length).toBeGreaterThan(100);
  });

  it.each(CASOS_PIV)("PIV: $nome", ({ piv, esperado }) => {
    expect(curvaDoPiv(piv)).toEqual(esperado);
    expect(bloco).toContain(`'${linhaPiv(esperado)}'`);
  });

  it.each(CASOS_CELULA)("célula: $nome", ({ trecho, kmIni, kmFim, compRealM, esperado }) => {
    expect(greideDaCelula(PERFIL_DE_MARCOS, [CASOS_PIV[4].piv], trecho, kmIni, kmFim, compRealM)).toEqual(esperado);
    expect(bloco).toContain(`'${linhaCelula(esperado)}'`);
  });

  it("o perfil carregado dos marcos (trecho SNV e km SNV) é o mesmo nos dois", () => {
    expect(perfilDeMarcos(MARCOS)).toEqual(PERFIL_DE_MARCOS);
    expect(bloco).toContain(`'${textoPerfil(PERFIL_DE_MARCOS)}'`);
  });

  it("a distância máxima entre dois pontos do perfil (200 m) é a mesma nos dois", () => {
    expect(sqlGreide()).toContain(`<= ${DIST_MAX_PERFIL_KM}`);
  });
});

/**
 * Desde a 0206 a rampa do PIV sai das cotas dos pontos vizinhos (`fn_greide_recalcular`); `rampasDosPontos` é o espelho.
 * Aqui conferimos a conta no texto da migration (km em metros, × 100, 4 casas) e que o app não manda rampa ao banco.
 */
describe("cadastro, greide: a rampa calculada pelo banco (0206)", () => {
  const arquivo0206 = readdirSync(MIGRATIONS_DIR).find((f) => /^0206_perfil_rodovia_greide_calculado\.sql$/.test(f));
  const sql0206 = (): string => readFileSync(join(MIGRATIONS_DIR, arquivo0206 as string), "utf8");

  it("a migration 0206 existe e arredonda a rampa a 4 casas, em metros e em %", () => {
    expect(arquivo0206).toBeDefined();
    expect(sql0206()).toContain("* 1000) * 100, 4)");
  });

  it("a ação de gravar manda ao banco só km, cota e comprimento da curva, nunca rampa", () => {
    const acoes = readFileSync(join(__dirname, "../cadastro/greide/actions.ts"), "utf8");
    expect(acoes).toContain("cadastro_greide_gravar");
    expect(acoes).not.toMatch(/rampa_(entrada|saida)_pct\s*:/);
  });
});
