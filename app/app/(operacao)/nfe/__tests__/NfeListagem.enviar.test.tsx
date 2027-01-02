/** Botão "Enviar arquivos" da listagem (nota por arquivo): só aparece para quem grava. */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NfeListagem } from "../NfeListagem";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/nfe",
  useSearchParams: () => new URLSearchParams(""),
}));

describe("NfeListagem — Enviar arquivos", () => {
  it("quem grava vê o botão, com o caminho da tela de conferência", () => {
    render(<NfeListagem rows={[]} page={1} total={0} filtro="todos" podeEscrever />);
    expect(screen.getByRole("link", { name: "Enviar arquivos" })).toHaveAttribute("href", "/nfe/importar");
  });

  it("quem só consulta não vê o botão", () => {
    render(<NfeListagem rows={[]} page={1} total={0} filtro="todos" podeEscrever={false} />);
    expect(screen.queryByRole("link", { name: "Enviar arquivos" })).toBeNull();
  });

  it("sem a informação de permissão, não mostra o botão", () => {
    render(<NfeListagem rows={[]} page={1} total={0} filtro="todos" />);
    expect(screen.queryByRole("link", { name: "Enviar arquivos" })).toBeNull();
  });
});
