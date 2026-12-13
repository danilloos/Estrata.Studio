import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BalaoFixo } from "../BalaoFixo";

describe("BalaoFixo", () => {
  it("é uma região com nome acessível e mostra o conteúdo", () => {
    render(
      <BalaoFixo rotulo="Furo selecionado" onFechar={vi.fn()}>
        <p>conteúdo</p>
      </BalaoFixo>
    );
    const regiao = screen.getByRole("region", { name: "Furo selecionado" });
    expect(regiao).toHaveTextContent("conteúdo");
  });

  it("usa a entrada animada existente e respeita movimento reduzido", () => {
    render(<BalaoFixo rotulo="x" onFechar={vi.fn()}>a</BalaoFixo>);
    const cls = screen.getByRole("region").className;
    expect(cls).toContain("animate-page-enter");
    expect(cls).toContain("motion-reduce:animate-none");
  });

  it("no celular ocupa a largura embaixo; no desktop fica no canto superior esquerdo", () => {
    render(<BalaoFixo rotulo="x" onFechar={vi.fn()}>a</BalaoFixo>);
    const cls = screen.getByRole("region").className;
    expect(cls).toContain("absolute");
    expect(cls).toContain("bottom-2");
    expect(cls).toContain("sm:top-3");
    expect(cls).toContain("sm:left-3");
    expect(cls).toContain("sm:w-72");
  });

  it("no celular fica acima dos controles do mapa e não passa de 60 % do mapa (rola por dentro); no desktop segue igual", () => {
    render(<BalaoFixo rotulo="x" onFechar={vi.fn()}>a</BalaoFixo>);
    const cls = screen.getByRole("region").className;
    expect(cls).toContain("z-30");
    expect(cls).toContain("max-h-[60%]");
    expect(cls).toContain("sm:max-h-[calc(100%-1rem)]");
    expect(cls).toContain("overflow-y-auto");
  });

  it("Escape fecha e devolve o foco a quem o tinha", () => {
    const onFechar = vi.fn();
    const origem = document.createElement("button");
    document.body.appendChild(origem);
    origem.focus();
    render(<BalaoFixo rotulo="x" onFechar={onFechar}><button type="button">dentro</button></BalaoFixo>);
    screen.getByRole("button", { name: "dentro" }).focus();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(origem).toHaveFocus();
    origem.remove();
  });

  it("outras teclas não fecham", () => {
    const onFechar = vi.fn();
    render(<BalaoFixo rotulo="x" onFechar={onFechar}>a</BalaoFixo>);
    fireEvent.keyDown(document, { key: "Enter" });
    expect(onFechar).not.toHaveBeenCalled();
  });

  it("depois de desmontar, Escape não chama mais onFechar", () => {
    const onFechar = vi.fn();
    const { unmount } = render(<BalaoFixo rotulo="x" onFechar={onFechar}>a</BalaoFixo>);
    unmount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onFechar).not.toHaveBeenCalled();
  });
});
