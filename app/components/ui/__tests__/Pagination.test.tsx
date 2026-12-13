import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Pagination } from "../Pagination";

describe("Pagination", () => {
  it("mostra o range correto (1-50 de 312)", () => {
    render(
      <Pagination pagina={1} porPagina={50} total={312} onPaginaChange={() => {}} />
    );
    expect(screen.getByText("1–50 de 312")).toBeInTheDocument();
  });

  it("range da última página trunca em total (não passa do fim)", () => {
    render(
      <Pagination pagina={7} porPagina={50} total={312} onPaginaChange={() => {}} />
    );
    // página 7 de 50 = 301-350, mas total é 312 → trunca em 312.
    expect(screen.getByText("301–312 de 312")).toBeInTheDocument();
  });

  it("total zero mostra 0-0 de 0, sem erro", () => {
    render(<Pagination pagina={1} porPagina={50} total={0} onPaginaChange={() => {}} />);
    expect(screen.getByText("0–0 de 0")).toBeInTheDocument();
  });

  it("botão anterior desabilitado na primeira página", () => {
    render(
      <Pagination pagina={1} porPagina={50} total={312} onPaginaChange={() => {}} />
    );
    expect(screen.getByText("‹ anterior")).toBeDisabled();
  });

  it("botão próxima desabilitado na última página", () => {
    render(
      <Pagination pagina={7} porPagina={50} total={312} onPaginaChange={() => {}} />
    );
    expect(screen.getByText("próxima ›")).toBeDisabled();
  });

  it("clique em próxima avança 1 página", () => {
    const onPaginaChange = vi.fn();
    render(
      <Pagination
        pagina={2}
        porPagina={50}
        total={312}
        onPaginaChange={onPaginaChange}
      />
    );
    fireEvent.click(screen.getByText("próxima ›"));
    expect(onPaginaChange).toHaveBeenCalledWith(3);
  });

  it("clique em anterior nunca vai abaixo de 1", () => {
    const onPaginaChange = vi.fn();
    render(
      <Pagination
        pagina={1}
        porPagina={50}
        total={312}
        onPaginaChange={onPaginaChange}
      />
    );
    // botão está disabled — o handler nem dispara, mas a função-clamp
    // também não deixaria passar de 1 se disparasse.
    fireEvent.click(screen.getByText("‹ anterior"));
    expect(onPaginaChange).not.toHaveBeenCalled();
  });
});
