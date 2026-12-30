/**
 * Paridade TypeScript × banco da janela de pavimento e do testemunho (migrations 0224 e 0225): cada lista
 * de valores do código é a da restrição CHECK mais recente (`literaisMaisRecentesDaRestricao`). Restrição
 * nova que troque a lista passa a ser a lida aqui sem mudar o teste.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TRECHO_FAIXAS, TRECHO_PISTAS } from "@/lib/trecho/status";
import { SEGMENTO_TIPOS_PISTA } from "@/lib/segmento/schema";
import {
  DEFEITOS_CODIGOS,
  ESTADOS_CAMADA_CODIGOS,
  ESTADOS_VISUAIS,
  FUNCOES_PAVIMENTO,
  MATERIAIS_PAVIMENTO,
  SENTIDOS_PAV,
  TIPOS_CAMADA,
} from "@/lib/domain/sondagem/janela_pavimento";
import { TIPOS_SONDAGEM } from "@/lib/domain/sondagem/nbr6484";
import { PAV_FAIXAS, PAV_PISTAS, PAV_TIPOS_PISTA, TIPOS_ANEXO_BANCO } from "@/lib/sondagem/schema";
import { MIGRATIONS_DIR } from "./base_sql";
import { linhaMaisRecenteDaRestricao, literaisMaisRecentesDaRestricao } from "./restricao_recente";

const banco = (nome: string) => literaisMaisRecentesDaRestricao(nome).sort();

describe("localização da janela e do testemunho: TypeScript × banco", () => {
  it("via (pista principal, marginal, alça) = lista do trecho", () => {
    expect([...PAV_PISTAS].sort()).toEqual(banco("sondagem_pav_pista_check"));
    expect([...PAV_PISTAS].sort()).toEqual([...TRECHO_PISTAS].sort());
  });

  it("tipo de pista (simples, dupla) = lista do segmento", () => {
    expect([...PAV_TIPOS_PISTA].sort()).toEqual(banco("sondagem_pav_tipo_pista_check"));
    expect([...PAV_TIPOS_PISTA].sort()).toEqual([...SEGMENTO_TIPOS_PISTA].sort());
  });

  it("faixa = lista de faixas do trecho sem o canteiro central", () => {
    expect([...PAV_FAIXAS].sort()).toEqual(banco("sondagem_pav_faixa_check"));
    expect([...PAV_FAIXAS].sort()).toEqual(TRECHO_FAIXAS.filter((f) => f !== "central").sort());
  });

  it("sentido: só crescente e decrescente", () => {
    expect([...SENTIDOS_PAV].sort()).toEqual(banco("sondagem_pav_sentido_check"));
  });
});

describe("janela de pavimento: TypeScript × banco", () => {
  it("defeitos de superfície (21 códigos da norma + sem_defeito) = janela_defeitos", () => {
    expect([...DEFEITOS_CODIGOS].sort()).toEqual(banco("sondagem_janela_defeitos_check"));
    expect(DEFEITOS_CODIGOS).toHaveLength(22);
  });

  it("função da camada de pavimento = restrição da camada", () => {
    expect([...FUNCOES_PAVIMENTO].sort()).toEqual(banco("sondagem_camada_funcao_pavimento_check"));
  });

  it("material da camada = material_pavimento_cod", () => {
    expect(MATERIAIS_PAVIMENTO.map((m) => m.codigo).sort()).toEqual(banco("sondagem_camada_material_cod_check"));
  });

  it("tipo da camada escolhido quando o material é Outro = tipo_camada_outro", () => {
    expect([...TIPOS_CAMADA].sort()).toEqual(banco("sondagem_camada_tipo_outro_check"));
  });

  it("estados da camada (11 + outro) = estados_pavimento", () => {
    expect([...ESTADOS_CAMADA_CODIGOS].sort()).toEqual(banco("sondagem_camada_estados_check"));
    expect(ESTADOS_CAMADA_CODIGOS).toHaveLength(12);
  });

  it("estados que podem ser marcados a olho = estados_visuais", () => {
    expect([...ESTADOS_VISUAIS].sort()).toEqual(banco("sondagem_camada_estados_visuais_check"));
  });

  it("sufixo da camada do testemunho: uma letra maiúscula", () => {
    expect(linhaMaisRecenteDaRestricao("sondagem_camada_sufixo_check").linha).toContain("^[A-Z]$");
  });
});

describe("testemunho: TypeScript × banco", () => {
  it("tipo de sondagem inclui testemunho e é a lista do banco", () => {
    expect(TIPOS_SONDAGEM).toContain("testemunho");
    expect([...TIPOS_SONDAGEM].sort()).toEqual(banco("sondagem_tipo_check"));
  });

  it("tipo de anexo (os que o banco aceita, com as duas fotos do testemunho) = sondagem_anexo_tipo_check", () => {
    expect([...TIPOS_ANEXO_BANCO].sort()).toEqual(banco("sondagem_anexo_tipo_check"));
  });
});

describe("migrations 0224 e 0225: numeração e cuidados", () => {
  const arquivos = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

  it("as duas existem, em sequência", () => {
    const i = arquivos.findIndex((f) => f.startsWith("0224_"));
    expect(i).toBeGreaterThan(0);
    expect(arquivos[i + 1]).toMatch(/^0225_/);
  });

  it("as colunas novas nascem anuláveis (nenhuma `not null`), para não bloquear janela antiga", () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, arquivos.find((f) => f.startsWith("0224_"))!), "utf8");
    const adds = sql.split("\n").filter((l) => /add column/i.test(l));
    expect(adds.length).toBeGreaterThan(10);
    for (const l of adds) expect(l).not.toMatch(/not null/i);
  });
});
