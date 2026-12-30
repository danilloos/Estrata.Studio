import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CenaDoTestemunho } from "../CenaDoTestemunho";

const matchMediaOriginal = window.matchMedia;

function aparelho({ larga, menosMovimento }: { larga: boolean; menosMovimento: boolean }) {
  window.matchMedia = ((query: string) => ({
    matches: larga && !(menosMovimento && query.includes("no-preference")),
    media: query,
  })) as unknown as typeof window.matchMedia;
}

/** O jsdom não anima: cada peça é uma animação de mentira que só guarda o estado. */
let pecas: { animationName: string; playState: string; currentTime: number; play: () => void; pause: () => void }[];

beforeEach(() => {
  sessionStorage.clear();
  pecas = ["tt-camera", "tt-coroa"].map((animationName) => ({
    animationName,
    playState: "running",
    currentTime: 0,
    play() {
      this.playState = "running";
    },
    pause() {
      this.playState = "paused";
    },
  }));
  Element.prototype.getAnimations = vi.fn(() => pecas as unknown as Animation[]);
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

async function abrir() {
  const r = render(
    <>
      <input aria-label="E-mail" />
      <CenaDoTestemunho />
    </>,
  );
  await act(async () => {
    await import("../cena_testemunho");
  });
  return r;
}
const cena = (c: HTMLElement) => c.querySelector("[data-cena-testemunho]");
const estados = () => pecas.map((p) => p.playState);

describe("cena do testemunho na tela de entrada", () => {
  it("passa uma vez por visita, sobre o corte parado e fora da leitura de tela", async () => {
    aparelho({ larga: true, menosMovimento: false });
    const primeira = await abrir();
    expect(cena(primeira.container)?.querySelector("svg.tt")).toHaveAttribute("aria-hidden", "true");
    expect(primeira.container.querySelector("[data-corte-pavimento]")).not.toBeNull();
    primeira.unmount();

    const segunda = await abrir();
    expect(cena(segunda.container)).toBeNull();
    expect(segunda.container.querySelector("[data-corte-pavimento]")).not.toBeNull();
  });

  it("não passa em tela estreita nem para quem pede menos movimento", async () => {
    aparelho({ larga: false, menosMovimento: false });
    const estreita = await abrir();
    expect(cena(estreita.container)).toBeNull();
    estreita.unmount();
    aparelho({ larga: true, menosMovimento: true });
    expect(cena((await abrir()).container)).toBeNull();
  });

  it("o botão pausa, continua e, no fim, mostra de novo desde o começo", async () => {
    aparelho({ larga: true, menosMovimento: false });
    const { container } = await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    expect(estados()).toEqual(["paused", "paused"]);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(estados()).toEqual(["running", "running"]);

    pecas.forEach((p) => (p.currentTime = 9700));
    // O jsdom não tem AnimationEvent: nele o React escuta o nome com prefixo.
    for (const nome of ["animationend", "webkitAnimationEnd"]) {
      const fim = Object.assign(new Event(nome, { bubbles: true }), { animationName: "tt-camera" });
      fireEvent(container.querySelector(".tt-camera")!, fim);
    }
    expect(estados()).toEqual(["paused", "paused"]);
    fireEvent.click(screen.getByRole("button", { name: "Ver de novo" }));
    expect(estados()).toEqual(["running", "running"]);
    expect(pecas.map((p) => p.currentTime)).toEqual([0, 0]);
  });

  it("para quando a pessoa começa a digitar", async () => {
    aparelho({ larga: true, menosMovimento: false });
    await abrir();
    fireEvent(screen.getByLabelText("E-mail"), new Event("beforeinput", { bubbles: true }));
    expect(estados()).toEqual(["paused", "paused"]);
    expect(screen.getByRole("button", { name: "Continuar" })).toBeInTheDocument();
  });

  it("nem começa se a pessoa já estava digitando quando o desenho chegou", async () => {
    aparelho({ larga: true, menosMovimento: false });
    const { container } = render(
      <>
        <input aria-label="Senha" />
        <CenaDoTestemunho />
      </>,
    );
    fireEvent(screen.getByLabelText("Senha"), new Event("beforeinput", { bubbles: true }));
    await act(async () => {
      await import("../cena_testemunho");
    });
    expect(cena(container)).toBeNull();
  });
});
