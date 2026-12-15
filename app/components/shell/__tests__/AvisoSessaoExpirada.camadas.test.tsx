import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { FormPanel } from "@/components/ui/FormPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { AvisoSessaoExpirada } from "../AvisoSessaoExpirada";

/**
 * F1: o aviso tem de ficar acima de qualquer painel/diálogo e funcionar dentro de um
 * diálogo modal do Radix (armadilha de foco, `pointer-events: none` no body, fechar ao clicar fora).
 * A prova final de camada visual (quem está no ponto central do botão) é o navegador:
 * jsdom não calcula layout nem `elementFromPoint`.
 */
const RAIZ = join(__dirname, "..", "..", "..");

function fontes(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (["node_modules", ".next", "__tests__"].includes(n)) return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? fontes(p) : /\.tsx$/.test(n) ? [p] : [];
  });
}

describe("escala de camadas (z-index)", () => {
  it("o aviso declara a própria camada em globals.css e ela fica acima de todo `z-NN` usado nos componentes", () => {
    const css = readFileSync(join(RAIZ, "app", "globals.css"), "utf8");
    const declarada = /--z-aviso-sessao:\s*(\d+)/.exec(css);
    expect(declarada, "falta `--z-aviso-sessao` em globals.css").not.toBeNull();
    const camadaAviso = Number(declarada![1]);
    let maior = 0;
    for (const arq of [...fontes(join(RAIZ, "components")), ...fontes(join(RAIZ, "app"))]) {
      for (const m of readFileSync(arq, "utf8").matchAll(/\bz-\[?(\d+)\]?/g)) maior = Math.max(maior, Number(m[1]));
    }
    expect(maior).toBeGreaterThan(0);
    expect(camadaAviso).toBeGreaterThan(maior);
  });

  it("o componente usa a camada declarada, não um número solto", () => {
    const src = readFileSync(join(__dirname, "..", "AvisoSessaoExpirada.tsx"), "utf8");
    expect(src).toMatch(/camada-aviso-sessao/);
    expect(src).not.toMatch(/\bz-\[?\d+\]?/);
  });
});

describe("aviso junto de um FormPanel aberto", () => {
  const montar = () =>
    render(
      <PodeEscreverProvider podeEscrever>
        <FormPanel title="Nova usina" defaultOpen>
          <input aria-label="Nome" defaultValue="digitado" />
          <button type="button">Salvar</button>
        </FormPanel>
      </PodeEscreverProvider>,
    );

  it("o foco vai para o aviso e NÃO é puxado de volta pela armadilha de foco do painel", async () => {
    montar();
    screen.getByRole("button", { name: "Salvar" }).focus();
    await act(async () => {
      render(<AvisoSessaoExpirada />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(screen.getByRole("link", { name: "Entrar de novo" })).toHaveFocus();
  });

  it("clicar no botão do aviso não fecha o painel (o digitado fica) e o botão tem pointer-events ativo", async () => {
    montar();
    render(<AvisoSessaoExpirada />);
    const aviso = screen.getByTestId("aviso-sessao-expirada");
    expect(aviso.style.pointerEvents).toBe("auto");
    const botao = screen.getByRole("link", { name: "Entrar de novo" });
    fireEvent.pointerDown(botao);
    fireEvent.mouseDown(botao);
    fireEvent.focusIn(botao);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(screen.getByLabelText("Nome")).toHaveValue("digitado");
    expect(document.querySelector("[data-form-panel-body]")).not.toBeNull();
  });
});
