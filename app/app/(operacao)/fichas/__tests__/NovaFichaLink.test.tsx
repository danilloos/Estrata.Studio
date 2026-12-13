/**
 * DECISÃO-115: o "Nova ficha" da lista é um link para o assistente
 * `/fichas/nova` (um caminho só), com o mesmo gate de escrita do FormPanel.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { NovaFichaLink } from "../NovaFichaLink";

describe("NovaFichaLink", () => {
  it("é um link real para /fichas/nova com o rótulo '+ Nova ficha'", () => {
    render(
      <PodeEscreverProvider podeEscrever={true}>
        <NovaFichaLink />
      </PodeEscreverProvider>
    );
    const a = screen.getByRole("link", { name: "+ Nova ficha" });
    expect(a).toHaveAttribute("href", "/fichas/nova");
  });

  it("leitor (sem permissão de escrita) não vê o link", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <NovaFichaLink />
      </PodeEscreverProvider>
    );
    expect(screen.queryByRole("link", { name: /Nova ficha/ })).toBeNull();
  });
});
