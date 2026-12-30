import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({ descartar: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("@/lib/admin/superficie/actions", () => ({ descartarArquivoAction: (...a: unknown[]) => m.descartar(...a) }));

import { DescartarArquivo } from "../DescartarArquivo";
import { AvisoDescarteProvider } from "../AvisoDescarte";

const ARQ = { id: "a1", nome: "levantamento.xml" };

beforeEach(() => {
  vi.clearAllMocks();
  m.descartar.mockResolvedValue({ ok: true, pontosRemovidos: 10 });
});

async function abrir() {
  render(<DescartarArquivo arquivoId={ARQ.id} nome={ARQ.nome} />);
  fireEvent.click(screen.getByTestId("descartar-a1"));
  await screen.findByRole("dialog");
}

const escrever = (texto: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value: texto } });
const confirmar = () => fireEvent.click(screen.getByRole("button", { name: "Descartar arquivo" }));

describe("DescartarArquivo", () => {
  it("o diálogo diz o efeito: pontos saem do banco e do teto, reenvio, original guardado, auditoria", async () => {
    await abrir();
    const d = screen.getByRole("dialog");
    expect(d).toHaveTextContent(/levantamento\.xml/);
    expect(d).toHaveTextContent(/pontos gravados deste arquivo saem do banco e deixam de contar no teto/i);
    expect(d).toHaveTextContent(/pode ser enviado de novo/i);
    expect(d).toHaveTextContent(/original guardado no armazenamento não é apagado/i);
    expect(d).toHaveTextContent(/registrado na auditoria/i);
    expect(d).toHaveTextContent(/mínimo de 5 caracteres/i);
    expect(d).toHaveTextContent("0/500");
  });

  it("o campo da justificativa tem o limite de 500 caracteres", async () => {
    await abrir();
    expect(screen.getByRole("textbox")).toHaveAttribute("maxlength", "500");
  });

  it("justificativa curta: o cliente recusa e a action não é chamada", async () => {
    await abrir();
    escrever("abc");
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/pelo menos 5 caracteres/i);
    expect(m.descartar).not.toHaveBeenCalled();
  });

  it("justificativa válida: chama a action com o id e o texto, atualiza a lista e fecha o diálogo", async () => {
    await abrir();
    escrever("Carga parada, arquivo trocado");
    confirmar();
    await waitFor(() => expect(m.descartar).toHaveBeenCalledWith("a1", "Carga parada, arquivo trocado"));
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sucesso com o aviso da tela: mostra \"Arquivo descartado\" em role=status, fora do botão, e some sozinho", async () => {
    render(
      <AvisoDescarteProvider duracaoMs={60}>
        <DescartarArquivo arquivoId={ARQ.id} nome={ARQ.nome} />
      </AvisoDescarteProvider>,
    );
    // A região viva já existe (vazia) antes do descarte: leitor de tela só anuncia texto que entra numa região presente.
    const aviso = screen.getByRole("status");
    expect(aviso).toBeEmptyDOMElement();
    fireEvent.click(screen.getByTestId("descartar-a1"));
    await screen.findByRole("dialog");
    escrever("Carga parada, arquivo trocado");
    confirmar();
    await waitFor(() => expect(aviso).toHaveTextContent("Arquivo descartado"));
    expect(aviso.contains(screen.getByTestId("descartar-a1"))).toBe(false);
    await waitFor(() => expect(aviso).toBeEmptyDOMElement());
  });

  it("o aviso vem antes da lista (não fica abaixo dela, fora da tela)", () => {
    render(
      <AvisoDescarteProvider>
        <ul data-testid="lista" />
      </AvisoDescarteProvider>,
    );
    const aviso = screen.getByRole("status");
    const lista = screen.getByTestId("lista");
    expect(aviso.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("recusa do servidor não mostra o aviso de sucesso", async () => {
    m.descartar.mockResolvedValue({ ok: false, error: "Recusado." });
    render(
      <AvisoDescarteProvider duracaoMs={60}>
        <DescartarArquivo arquivoId={ARQ.id} nome={ARQ.nome} />
      </AvisoDescarteProvider>,
    );
    fireEvent.click(screen.getByTestId("descartar-a1"));
    await screen.findByRole("dialog");
    escrever("Carga parada, arquivo trocado");
    confirmar();
    await screen.findByRole("alert");
    // Com o diálogo aberto o resto da página fica oculto para o leitor de tela: por isso `hidden`.
    expect(screen.getByRole("status", { hidden: true })).toBeEmptyDOMElement();
  });

  it("recusa do servidor: a frase aparece no diálogo, o texto fica e a lista não atualiza", async () => {
    m.descartar.mockResolvedValue({ ok: false, error: "Só quem o abriu descarta antes de 15 minutos. Outro administrador pode a partir de 25/12/2026 10:15." });
    await abrir();
    escrever("Carga parada, arquivo trocado");
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/a partir de 25\/12\/2026 10:15/);
    expect(screen.getByRole("textbox")).toHaveValue("Carga parada, arquivo trocado");
    expect(m.refresh).not.toHaveBeenCalled();
  });

  it("recusa sem frase usa a frase padrão", async () => {
    m.descartar.mockResolvedValue({ ok: false });
    await abrir();
    escrever("Carga parada, arquivo trocado");
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível descartar/i);
  });

  it("Cancelar fecha sem chamar nada", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(m.descartar).not.toHaveBeenCalled();
  });
});
