import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

const pushMock = vi.fn();
let searchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn() }),
  usePathname: () => "/usinas",
  useSearchParams: () => searchParams,
}));

function renderizar(chave?: string) {
  return render(
    <CadastroFlutuante title="Nova usina" ctaLabel="+ Nova usina" chave={chave}>
      <p>formulário da usina</p>
    </CadastroFlutuante>
  );
}

describe("T-165 f3 CadastroFlutuante", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchParams = new URLSearchParams();
  });

  it("fechado quando a URL não pede cadastro", () => {
    renderizar();
    expect(screen.queryByText("formulário da usina")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ Nova usina" })).toBeInTheDocument();
  });

  it("abre sozinho com ?novo=1 — é o que mantém funcionando links antigos para /usinas/novo", () => {
    searchParams = new URLSearchParams("novo=1");
    renderizar();
    expect(screen.getByText("formulário da usina")).toBeInTheDocument();
  });

  it("a pílula grava ?novo=1 na URL sem rolar a página", () => {
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: "+ Nova usina" }));
    expect(pushMock).toHaveBeenCalledWith("/usinas?novo=1", { scroll: false });
  });

  it("fechar remove só o ?novo e preserva os filtros da listagem", () => {
    searchParams = new URLSearchParams("novo=1&page=3&status=ativo");
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(pushMock).toHaveBeenCalledWith("/usinas?page=3&status=ativo", { scroll: false });
  });

  it("com chave, só abre quando ?novo tem aquela chave (várias entidades na mesma tela)", () => {
    // /estudos hospeda solo, concreto e dosagem: ?novo=solo não pode abrir os três.
    searchParams = new URLSearchParams("novo=solo");
    renderizar("concreto");
    expect(screen.queryByText("formulário da usina")).not.toBeInTheDocument();
  });

  it("somenteEscrita={false}: papel sem podeEscrever (fiscal da usina) ainda vê a pílula", () => {
    const { unmount } = render(
      <PodeEscreverProvider podeEscrever={false}>
        <CadastroFlutuante title="Novo caminhão" ctaLabel="+ Novo caminhão">
          <p>x</p>
        </CadastroFlutuante>
      </PodeEscreverProvider>
    );
    expect(screen.queryByRole("button", { name: "+ Novo caminhão" })).not.toBeInTheDocument();
    unmount();
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <CadastroFlutuante title="Novo caminhão" ctaLabel="+ Novo caminhão" somenteEscrita={false}>
          <p>x</p>
        </CadastroFlutuante>
      </PodeEscreverProvider>
    );
    expect(screen.getByRole("button", { name: "+ Novo caminhão" })).toBeInTheDocument();
  });

  it("com chave, a pílula grava a própria chave", () => {
    renderizar("concreto");
    fireEvent.click(screen.getByRole("button", { name: "+ Nova usina" }));
    expect(pushMock).toHaveBeenCalledWith("/usinas?novo=concreto", { scroll: false });
  });
});
