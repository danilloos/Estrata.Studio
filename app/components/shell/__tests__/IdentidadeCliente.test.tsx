import { describe, expect, it, vi } from "vitest";
import { render, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/home",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AcentoDoCliente } from "../AcentoDoCliente";
import { AdminShell } from "../AdminShell";
import { Sidebar } from "../Sidebar";

const base = { tarefasCount: 0, papel: "gestor" };

/** O cliente se reconhece no alto da barra; o produto assina no pé (DECISÃO-390). */
describe("identidade do cliente na barra esquerda", () => {
  it("logo branca do cliente direto sobre a barra escura", () => {
    const cliente = { nome: "Concessionária Exemplo", logoUrl: "https://x.test/logo.png", logoBrancaUrl: "https://x.test/branca.png" };
    const { container } = render(<Sidebar context={{ ...base, cliente }} />);
    const alto = container.querySelector<HTMLElement>("[data-cliente-marca]")!;
    expect(within(alto).getByRole("img", { name: "Concessionária Exemplo" })).toHaveAttribute("src", "https://x.test/branca.png");
    expect(alto.className).not.toContain("bg-paper");
    expect(alto.innerHTML).not.toContain("logo-negativo");
  });

  it("só com a logo padrão, ela aparece em negativo sobre o fundo escuro, e a marca do produto no pé", () => {
    const { container } = render(
      <Sidebar context={{ ...base, cliente: { nome: "Concessionária Exemplo", logoUrl: "https://x.test/logo.png" } }} />,
    );
    const alto = container.querySelector<HTMLElement>("[data-cliente-marca]")!;
    const logo = within(alto).getByRole("img", { name: "Concessionária Exemplo" });
    expect(logo).toHaveAttribute("src", "https://x.test/logo.png");
    expect(alto.className).not.toContain("bg-paper");
    expect(logo.className).toContain("[filter:url(#logo-negativo)]");
    expect(alto.querySelector("filter#logo-negativo")).not.toBeNull();
    expect(alto.querySelector("[data-brand-wordmark]")).toBeNull();
    const pe = container.querySelector<HTMLElement>("[data-sidebar-pe]")!;
    expect(within(pe).getByRole("img", { name: "PaviTrack.Studio" })).toBeInTheDocument();
    expect(alto.compareDocumentPosition(pe) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("cliente sem logo mostra o nome, claro sobre a barra escura", () => {
    const { container } = render(<Sidebar context={{ ...base, cliente: { nome: "Concessionária Exemplo", logoUrl: null } }} />);
    const alto = container.querySelector("[data-cliente-marca]")!;
    expect(alto).toHaveTextContent("Concessionária Exemplo");
    expect(alto.className).not.toContain("bg-paper");
    expect(alto.querySelector("span")!.className).toContain("text-paper");
  });

  it("no celular a administração assina no fim da página", () => {
    const { container } = render(<AdminShell sidebar={base}>conteúdo</AdminShell>);
    const rodape = container.querySelector("footer[data-rodape-estrata]")!;
    expect(within(rodape as HTMLElement).getByRole("img", { name: "PaviTrack.Studio" })).toBeInTheDocument();
    expect(rodape.className).toContain("lg:hidden");
  });
});

describe("cor do cliente", () => {
  it("vira variável na raiz da página, para valer também nas janelas", () => {
    const { container } = render(<AcentoDoCliente cor="#064B63" />);
    expect(container.querySelector("style")!.textContent).toContain("--accent-700:6 75 99;");
  });

  it("sem cor própria não escreve nada", () => {
    expect(render(<AcentoDoCliente cor="#0B4F86" />).container.querySelector("style")).toBeNull();
    expect(render(<AcentoDoCliente cor={null} />).container.querySelector("style")).toBeNull();
  });
});
