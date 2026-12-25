import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { MIGRATIONS_DIR } from "../../../__tests__/base_sql";
import { SUPERFICIE_FASES, SUPERFICIE_TIPOS, SUPERFICIE_ESTADOS } from "@/lib/cadastro/superficie/schema";
import {
  ROTULO_FASE,
  ROTULO_TIPO,
  ROTULO_ESTADO,
  LIMITE_PADRAO,
  rotuloEstado,
  fusoDoSrid,
  usoDoTeto,
  bytesPtBr,
} from "../schema";

describe("rótulos da superfície", () => {
  it("cada fase, tipo e estado do banco tem rótulo, e só eles", () => {
    expect(Object.keys(ROTULO_FASE).sort()).toEqual([...SUPERFICIE_FASES].sort());
    expect(Object.keys(ROTULO_TIPO).sort()).toEqual([...SUPERFICIE_TIPOS].sort());
    expect(Object.keys(ROTULO_ESTADO).sort()).toEqual([...SUPERFICIE_ESTADOS].sort());
  });

  it("fase em linguagem simples", () => {
    expect(ROTULO_FASE.blocos).toBe("Enviando pontos");
    expect(ROTULO_FASE.ladrilhos).toBe("Pontos gravados, falta o relevo");
    expect(ROTULO_FASE.completo).toBe("Completo");
  });

  it("tipo em linguagem simples", () => {
    expect(ROTULO_TIPO).toEqual({ primitivo: "Terreno primitivo", projeto: "Projeto", executado: "Executado" });
  });

  it("anulada vence o estado", () => {
    expect(rotuloEstado("publicada", false)).toBe("Publicada");
    expect(rotuloEstado("em_carga", false)).toBe("Em carga");
    expect(rotuloEstado("publicada", true)).toBe("Anulada");
  });
});

describe("fusoDoSrid", () => {
  it("sul e norte, SIRGAS 2000 UTM", () => {
    expect(fusoDoSrid(31984)).toBe("24 S");
    expect(fusoDoSrid(31978)).toBe("18 S");
    expect(fusoDoSrid(31972)).toBe("18 N");
    expect(fusoDoSrid(31976)).toBe("22 N");
  });
  it("valor fora das faixas vira nulo", () => {
    expect(fusoDoSrid(4326)).toBeNull();
  });
});

describe("usoDoTeto", () => {
  it("percentual dos pontos sobre o teto", () => {
    expect(usoDoTeto(15_000_000, 150_000_000)).toBe(10);
    expect(usoDoTeto(0, 150_000_000)).toBe(0);
  });
  it("teto zero ou inválido não divide", () => {
    expect(usoDoTeto(10, 0)).toBeNull();
  });
});

describe("bytesPtBr", () => {
  it("usa vírgula decimal e a unidade certa", () => {
    expect(bytesPtBr(0)).toBe("0 B");
    expect(bytesPtBr(512)).toBe("512 B");
    expect(bytesPtBr(1536)).toBe("1,50 KB");
    expect(bytesPtBr(2.5 * 1024 * 1024)).toBe("2,50 MB");
    expect(bytesPtBr(3 * 1024 ** 3)).toBe("3,00 GB");
  });
});

describe("paridade com o banco", () => {
  it("o teto padrão é o da migration 0216", () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, "0216_superficie_teto.sql"), "utf8");
    expect(sql).toContain(`select ${LIMITE_PADRAO.pontosArquivo}::bigint, ${LIMITE_PADRAO.pontosCliente}::bigint`);
  });
});
