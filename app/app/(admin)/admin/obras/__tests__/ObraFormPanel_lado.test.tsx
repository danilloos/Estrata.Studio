import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ObraFormPanel } from "../[id]/ObraFormPanel";
import type { ObraRow } from "@/lib/admin/schema";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const salvarMock = vi.fn();
vi.mock("@/lib/admin/obra/actions", () => ({
  salvarObraAction: (...a: unknown[]) => salvarMock(...a),
  restaurarNomeAutomaticoAction: vi.fn(),
}));
vi.mock("@/components/mapas/MapsLinkInput", () => ({ MapsLinkInput: () => null }));

function obra(over: Partial<ObraRow> = {}): ObraRow {
  return {
    id: "o1",
    nome: "Duplicação km 10–20",
    codigo: null,
    status: "ativo",
    projeto_id: "p1",
    projeto_nome: "Rota",
    criado_em: "2026-11-01",
    latitude: null,
    longitude: null,
    lote_concessao_id: null,
    lote_codigo: null,
    nome_automatico: false,
    tipo_catalogo: "duplicacao",
    lado_pista_nova: null,
    ...over,
  };
}

const renderForm = (o: ObraRow) => render(<ObraFormPanel obra={o} projetos={[{ id: "p1", nome: "Rota" }]} lotes={[]} />);

beforeEach(() => {
  vi.clearAllMocks();
  salvarMock.mockResolvedValue({ ok: true });
});

describe("ObraFormPanel — Lado da pista nova", () => {
  it("duplicação mostra o campo, com as três opções e a dica", () => {
    renderForm(obra());
    const campo = screen.getByLabelText("Lado da pista nova");
    expect([...campo.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Não informado", "Direito", "Esquerdo"]);
    expect(
      screen.getByText("Lado em que fica a pista nova para quem segue no sentido crescente do quilômetro.")
    ).toBeInTheDocument();
  });

  it("obra de outro tipo não mostra o campo", () => {
    renderForm(obra({ tipo_catalogo: "acessos" }));
    expect(screen.queryByLabelText("Lado da pista nova")).not.toBeInTheDocument();
  });

  it("mostra o valor já gravado e envia a escolha ao salvar", () => {
    renderForm(obra({ lado_pista_nova: "direito" }));
    const campo = screen.getByLabelText("Lado da pista nova");
    expect(campo).toHaveValue("direito");
    fireEvent.change(campo, { target: { value: "esquerdo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(salvarMock).toHaveBeenCalledWith("o1", expect.objectContaining({ lado_pista_nova: "esquerdo" }));
  });

  it("obra que não é duplicação não envia o campo", () => {
    renderForm(obra({ tipo_catalogo: "acessos" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(salvarMock.mock.calls[0][1]).not.toHaveProperty("lado_pista_nova");
  });
});

describe("ObraFormPanel — Localização do acesso (T-282)", () => {
  const acesso = () => obra({ tipo_catalogo: "acessos", projeto_id: "p1" });
  const provisoria = { estado: "provisoria", estudo_data: null, estudo_ref: null, confirmada_por_nome: null, confirmada_em: null } as const;

  it("acesso mostra o estado, o link para Trechos homogêneos com a concessão e nenhum segundo formulário", () => {
    render(<ObraFormPanel obra={acesso()} projetos={[{ id: "p1", nome: "Rota" }]} lotes={[]} localizacao={provisoria} />);
    expect(screen.getByText("Localização do acesso:")).toBeInTheDocument();
    expect(screen.getByText("Provisória")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Confirmar em Trechos homogêneos" })).toHaveAttribute(
      "href",
      "/admin/trechos?concessao=p1"
    );
    expect(screen.queryByLabelText("Data do estudo de tráfego")).not.toBeInTheDocument();
  });

  it("acesso confirmado mostra o texto completo", () => {
    render(
      <ObraFormPanel
        obra={acesso()}
        projetos={[{ id: "p1", nome: "Rota" }]}
        lotes={[]}
        localizacao={{ estado: "confirmada", estudo_data: "2027-03-12", estudo_ref: "RT-045", confirmada_por_nome: "Ana Souza", confirmada_em: "2027-03-14T15:00:00Z" }}
      />
    );
    expect(screen.getByText("Confirmada · estudo de 12/03/2027 · RT-045 · por Ana Souza em 14/03/2027")).toBeInTheDocument();
  });

  it("acesso confirmado não oferece mais o link para confirmar (T-282 N5)", () => {
    render(
      <ObraFormPanel
        obra={acesso()}
        projetos={[{ id: "p1", nome: "Rota" }]}
        lotes={[]}
        localizacao={{ estado: "confirmada", estudo_data: "2027-03-12", estudo_ref: "RT-045", confirmada_por_nome: null, confirmada_em: null }}
      />
    );
    expect(screen.queryByRole("link", { name: "Confirmar em Trechos homogêneos" })).not.toBeInTheDocument();
  });

  it("outros tipos não mostram o bloco", () => {
    renderForm(obra());
    expect(screen.queryByText("Localização do acesso:")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Confirmar em Trechos homogêneos" })).not.toBeInTheDocument();
  });
});
