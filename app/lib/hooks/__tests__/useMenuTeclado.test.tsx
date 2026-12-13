import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useRef, useState } from "react";

import { useMenuTeclado } from "../useMenuTeclado";

/** T-282: teclado dos menus da barra superior (Esc, setas, Home/End, foco no 1º item ao abrir). */
function Menu({ fechar, desabilitarSegundo = false }: { fechar?: () => void; desabilitarSegundo?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  useMenuTeclado({
    aberto,
    fechar: () => {
      fechar?.();
      setAberto(false);
    },
    menuRef,
    botaoRef,
  });
  return (
    <div>
      <button ref={botaoRef} onClick={() => setAberto((v) => !v)}>
        abrir
      </button>
      {aberto && (
        <div ref={menuRef} role="menu">
          <button role="menuitem">um</button>
          <button role="menuitem" disabled={desabilitarSegundo}>
            dois
          </button>
          <button role="menuitem">tres</button>
          <a href="/x">fora do menu</a>
        </div>
      )}
    </div>
  );
}

const abrir = () => fireEvent.click(screen.getByRole("button", { name: "abrir" }));
const item = (nome: string) => screen.getByRole("menuitem", { name: nome });

describe("useMenuTeclado", () => {
  it("ao abrir, o foco vai para o primeiro item", () => {
    render(<Menu />);
    abrir();
    expect(item("um")).toHaveFocus();
  });

  it("Esc fecha o menu e devolve o foco ao botão", () => {
    const fechar = vi.fn();
    render(<Menu fechar={fechar} />);
    abrir();
    fireEvent.keyDown(item("um"), { key: "Escape" });
    expect(fechar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "abrir" })).toHaveFocus();
  });

  it("setas movem entre os itens, com volta ao início e ao fim", () => {
    render(<Menu />);
    abrir();
    fireEvent.keyDown(item("um"), { key: "ArrowDown" });
    expect(item("dois")).toHaveFocus();
    fireEvent.keyDown(item("dois"), { key: "ArrowDown" });
    expect(item("tres")).toHaveFocus();
    fireEvent.keyDown(item("tres"), { key: "ArrowDown" });
    expect(item("um")).toHaveFocus();
    fireEvent.keyDown(item("um"), { key: "ArrowUp" });
    expect(item("tres")).toHaveFocus();
  });

  it("Home e End vão ao primeiro e ao último item", () => {
    render(<Menu />);
    abrir();
    fireEvent.keyDown(item("um"), { key: "End" });
    expect(item("tres")).toHaveFocus();
    fireEvent.keyDown(item("tres"), { key: "Home" });
    expect(item("um")).toHaveFocus();
  });

  it("pula item desabilitado", () => {
    render(<Menu desabilitarSegundo />);
    abrir();
    fireEvent.keyDown(item("um"), { key: "ArrowDown" });
    expect(item("tres")).toHaveFocus();
  });

  it("seta para baixo no botão aberto leva ao primeiro item; Tab não é interceptado", () => {
    render(<Menu />);
    abrir();
    const botao = screen.getByRole("button", { name: "abrir" });
    botao.focus();
    fireEvent.keyDown(botao, { key: "ArrowDown" });
    expect(item("um")).toHaveFocus();
    const ev = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    item("um").dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("fechado, as teclas não fazem nada", () => {
    const fechar = vi.fn();
    render(<Menu fechar={fechar} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(fechar).not.toHaveBeenCalled();
  });
});
