/**
 * T-254 (D-195 do Faundr) — nenhum controle apaga o anel de foco sem pôr outro.
 *
 * O anel do DS (`:focus-visible` no `globals.css`, acento 2px, offset 2px) perde
 * para `focus:outline-hidden`: no Tailwind 3 o `@layer` não é camada nativa e
 * `.focus\:outline-none:focus` tem especificidade maior. Quem usa teclado fica
 * sem saber onde está. Esta guarda varre os `.tsx` e `.ts` e reprova cada classe com
 * `focus:outline-hidden` sem substituto visível (ring, borda, sombra, outline
 * ou fundo no foco). Exceções = contêineres que recebem foco por programa.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const APP_ROOT = path.resolve(__dirname, "../..");
const PASTAS = ["app", "components"];

/** Arquivo :: trecho da classe — foco sem anel por desenho, com o motivo. */
const EXCECOES: Record<string, string> = {
  "components/ui/Modal.tsx :: fixed left-1/2 top-1/2":
    "contêiner do diálogo; recebe foco por programa ao abrir, o anel cercaria o modal inteiro",
  "components/ui/CommandPalette.tsx :: flex-1 bg-transparent":
    "campo sempre focado dentro da caixa da paleta, que já marca o foco",
  "app/(admin)/admin/superficies/MedirArquivo.tsx :: font-display text-app-h2 text-forest-ink":
    "título do resultado; não é controle, recebe foco por programa ao terminar a medição (tabIndex -1) e o anel cercaria a largura inteira do cartão",
  "app/(admin)/admin/superficies/MedirArquivo.tsx :: text-status-block-text":
    "alerta de recusa; não é controle, recebe foco por programa (tabIndex -1) e o anel cercaria o cartão inteiro",
};

const SUBSTITUTO = /focus(?:-visible|-within)?:(?:ring|border|shadow|outline-(?!none|hidden)|bg)/;

function tsxDe(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== "__tests__") tsxDe(p, acc);
    } else if (/\.tsx?$/.test(e.name)) acc.push(p);
  }
  return acc;
}

function violacoes(): string[] {
  const achados: string[] = [];
  for (const pasta of PASTAS) {
    for (const abs of tsxDe(path.join(APP_ROOT, pasta))) {
      const rel = path.relative(APP_ROOT, abs).split(path.sep).join("/");
      const texto = fs.readFileSync(abs, "utf8");
      for (const m of texto.matchAll(/["`][^"`]*\bfocus:outline-hidden\b[^"`]*["`]/g)) {
        const classe = m[0];
        if (SUBSTITUTO.test(classe)) continue;
        const excecao = Object.keys(EXCECOES).some((k) => {
          const [arq, trecho] = k.split(" :: ");
          return arq === rel && classe.includes(trecho);
        });
        if (excecao) continue;
        const linha = texto.slice(0, m.index).split("\n").length;
        achados.push(`${rel}:${linha}`);
      }
    }
  }
  return achados;
}

describe("foco visível (T-254)", () => {
  it("nenhum focus:outline-hidden sem substituto fora das exceções", () => {
    expect(violacoes()).toEqual([]);
  });

  it("cada exceção ainda existe no código (lista não apodrece)", () => {
    for (const k of Object.keys(EXCECOES)) {
      const [arq, trecho] = k.split(" :: ");
      const texto = fs.readFileSync(path.join(APP_ROOT, arq), "utf8");
      expect(texto.includes(trecho), k).toBe(true);
    }
  });
});
