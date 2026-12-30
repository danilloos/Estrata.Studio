import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { postgres } = vi.hoisted(() => ({ postgres: vi.fn((..._a: unknown[]) => ({})) }));
vi.mock("postgres", () => ({ default: postgres }));

type Tipo = { from?: number[]; parse?: (v: string) => unknown; serialize?: unknown };

describe("conexão do dono", () => {
  beforeEach(() => {
    vi.resetModules();
    postgres.mockClear();
    vi.stubEnv("DATABASE_URL_ADMIN", "postgres://teste");
  });

  it("coluna `date` chega como texto AAAA-MM-DD, igual à API de dados; hora e gravação seguem o padrão", async () => {
    const { createAdminClient } = await import("../supabase-admin");
    createAdminClient();
    const { types } = postgres.mock.calls[0][1] as { types?: Record<string, Tipo> };
    const lidos = Object.values(types ?? {});
    const data = lidos.find((t) => t.from?.includes(1082));
    expect(data?.parse?.("2026-12-27")).toBe("2026-12-27");
    expect(data?.serialize).toBeUndefined();
    expect(lidos.some((t) => t.from?.includes(1114) || t.from?.includes(1184))).toBe(false);
  });
});

function arquivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "__tests__" || e.name === "node_modules") return [];
    const caminho = join(dir, e.name);
    if (e.isDirectory()) return arquivos(caminho);
    return /\.tsx?$/.test(e.name) ? [caminho] : [];
  });
}

describe("leitura pela conexão do dono", () => {
  it("não pede coluna de tabela ligada: o construtor de SQL recusa e o aviso morre no log", () => {
    const raiz = join(__dirname, "..", "..");
    const achados = [join(raiz, "lib"), join(raiz, "app")].flatMap(arquivos).flatMap((arquivo) => {
      const texto = readFileSync(arquivo, "utf8");
      if (!texto.includes("createAdminClient")) return [];
      return [...texto.matchAll(/(?:\badmin|createAdminClient\(\))\s*\.from\([^)]*\)\s*\.select\(\s*(["'`])([\s\S]*?)\1/g)]
        .filter((m) => /[(:!]/.test(m[2]))
        .map((m) => `${relative(raiz, arquivo)}: ${m[2].slice(0, 60)}`);
    });
    expect(achados).toEqual([]);
  });
});
