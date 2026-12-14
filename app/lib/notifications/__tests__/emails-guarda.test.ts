import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Guarda: nenhum e-mail novo sai sem a marca. Todo envio passa pela moldura compartilhada
 * (`renderEmailShell`, que devolve html + text) e todo modelo exportado tem quem o use.
 */
const RAIZ = join(__dirname, "..", "..", "..");
const PASTAS = ["lib", "app", "components"];

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (nome === "node_modules" || nome === "__tests__" || nome === ".next") return [];
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

const FONTES = PASTAS.flatMap((p) => arquivos(join(RAIZ, p))).filter((f) => /\.(ts|tsx)$/.test(f));
const rel = (f: string) => relative(RAIZ, f).split("\\").join("/");
const ler = (f: string) => readFileSync(f, "utf-8");
const contar = (texto: string, re: RegExp) => (texto.match(re) ?? []).length;

describe("todo envio passa pela moldura da marca", () => {
  const remetentes = FONTES.filter((f) => rel(f) !== "lib/notifications/enviar.ts").filter((f) =>
    /\bsendSystemEmail\(/.test(ler(f))
  );

  it("existem remetentes (a guarda enxerga o código)", () => {
    expect(remetentes.map(rel)).toContain("lib/notifications/templates.ts");
    expect(remetentes.map(rel)).toContain("lib/carga/avisos.ts");
  });

  it.each(remetentes.map((f) => [rel(f), f]))("%s: cada sendSystemEmail recebe `...renderEmailShell(` (html e text juntos)", (_n, f) => {
    const src = ler(f);
    expect(contar(src, /\bsendSystemEmail\(/g)).toBeGreaterThan(0);
    expect(contar(src, /\.\.\.renderEmailShell\(/g)).toBe(contar(src, /\bsendSystemEmail\(/g));
  });

  it("nenhum arquivo fora de lib/notifications fala com Resend ou SMTP direto", () => {
    const fora = FONTES.filter((f) => !rel(f).startsWith("lib/notifications/"))
      .filter((f) => /api\.resend\.com|from "nodemailer"|\.sendMail\(/.test(ler(f)))
      .map(rel);
    expect(fora).toEqual([]);
  });
});

describe("todo modelo exportado tem um remetente", () => {
  const templates = ler(join(RAIZ, "lib/notifications/templates.ts"));
  const exportados = [...templates.matchAll(/export async function (notificar\w+)\(/g)].map((m) => m[1]);

  it("há modelos", () => {
    expect(exportados.length).toBeGreaterThanOrEqual(11);
  });

  it.each(exportados)("%s é chamado fora do próprio arquivo de modelos", (nome) => {
    const usos = FONTES.filter((f) => rel(f) !== "lib/notifications/templates.ts").filter((f) =>
      new RegExp(`\\b${nome}\\b`).test(ler(f))
    );
    expect(usos.map(rel), nome).not.toEqual([]);
  });
});
