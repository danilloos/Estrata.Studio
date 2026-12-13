import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ acao: vi.fn() }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: (...a: unknown[]) => h.acao(...a) }));

import { AcessosDaObra, AvisoAcesso, AvisoPacote } from "../AcessosDaObra";

beforeEach(() => h.acao.mockReset().mockResolvedValue({ ok: true }));

describe("AcessosDaObra (T-281 G)", () => {
  const acessos = [
    { id: "a1", nome: "Acesso Norte", km: "BA-001 km 1,00–1,20" },
    { id: "a2", nome: "Acesso Sul", km: null },
  ];

  it("lista os acessos com nome e km sob o título 'Acessos desta obra'", () => {
    render(<AcessosDaObra acessos={acessos} />);
    expect(screen.getByRole("heading", { name: "Acessos desta obra" })).toBeInTheDocument();
    expect(screen.getByText("Acesso Norte")).toBeInTheDocument();
    expect(screen.getByText("BA-001 km 1,00–1,20")).toBeInTheDocument();
    expect(screen.getByText("Acesso Sul")).toBeInTheDocument();
  });

  it("'Abrir' troca a obra ativa para o acesso e cai na home", async () => {
    render(<AcessosDaObra acessos={acessos} />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir Acesso Sul" }));
    await waitFor(() => expect(h.acao).toHaveBeenCalledWith("a2", "/home"));
  });

  it("sem acessos: nada é renderizado", () => {
    const { container } = render(<AcessosDaObra acessos={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("falha da action mostra a mensagem", async () => {
    h.acao.mockResolvedValue({ ok: false, error: "Você não tem acesso a esta obra." });
    render(<AcessosDaObra acessos={acessos} />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir Acesso Norte" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Você não tem acesso a esta obra.");
  });
});

describe("AcessosDaObra — T-282", () => {
  it("título configurável ('Outros acessos do TH20') e etiqueta 'Localização provisória' só nas linhas provisórias", () => {
    render(
      <AcessosDaObra
        titulo="Outros acessos do TH20"
        acessos={[
          { id: "a1", nome: "Acesso Norte", km: null, provisoria: true },
          { id: "a2", nome: "Acesso Sul", km: null, provisoria: false },
          { id: "a3", nome: "Acesso Leste", km: null },
        ]}
      />
    );
    expect(screen.getByRole("heading", { name: "Outros acessos do TH20" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Acessos desta obra" })).toBeNull();
    expect(screen.getAllByText("Localização provisória")).toHaveLength(1);
    expect(screen.getByText("Acesso Norte").closest("li")).toHaveTextContent("Localização provisória");
    expect(screen.getByText("Acesso Sul").closest("li")).not.toHaveTextContent("Localização provisória");
  });
});

describe("AvisoPacote (T-282)", () => {
  it("acesso do pacote: texto fixo; sem a linha de provisória quando confirmada", () => {
    render(<AvisoPacote rotulo="Acessos do TH20" provisoria={false} />);
    expect(screen.getByText("Este acesso faz parte dos Acessos do TH20. Os lançamentos ficam em cada acesso.")).toBeInTheDocument();
    expect(screen.queryByText(/Localização provisória/)).toBeNull();
  });

  it("provisória: segunda linha explica que pode mudar depois do estudo de tráfego", () => {
    render(<AvisoPacote rotulo="Acessos do TH20" provisoria />);
    expect(screen.getByText("Localização provisória: pode mudar depois do estudo de tráfego.")).toBeInTheDocument();
  });
});

describe("AvisoAcesso — localização provisória (T-282)", () => {
  it("com principal e provisória: linha extra; sem provisória: só o texto de antes", () => {
    const { rerender } = render(<AvisoAcesso principal={{ id: "o9", nome: "Obra Principal" }} provisoria />);
    expect(screen.getByText("Este acesso faz parte da obra Obra Principal.")).toBeInTheDocument();
    expect(screen.getByText("Localização provisória: pode mudar depois do estudo de tráfego.")).toBeInTheDocument();
    rerender(<AvisoAcesso principal={{ id: "o9", nome: "Obra Principal" }} />);
    expect(screen.queryByText(/Localização provisória/)).toBeNull();
  });
});

describe("AvisoAcesso (T-281 G)", () => {
  it("avisa a obra principal e o botão volta para ela", async () => {
    render(<AvisoAcesso principal={{ id: "o9", nome: "Obra Principal" }} />);
    expect(screen.getByText("Este acesso faz parte da obra Obra Principal.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar para a obra principal" }));
    await waitFor(() => expect(h.acao).toHaveBeenCalledWith("o9", "/home"));
  });
});
