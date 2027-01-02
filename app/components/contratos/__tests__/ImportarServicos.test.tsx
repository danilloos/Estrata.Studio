import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * Importação de serviços em duas etapas: conferir (nada é gravado) e gravar. Gravar fica desligado enquanto houver problema.
 * A data-base é obrigatória e vai junto com o arquivo nas duas etapas.
 */
const h = vi.hoisted(() => ({ analisar: vi.fn(), gravar: vi.fn(), refresh: vi.fn() }));

vi.mock("@/lib/contratos/actions", () => ({
  analisarServicosAction: (fd: FormData) => h.analisar(fd),
  importarServicosAction: (fd: FormData) => h.gravar(fd),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

import { ImportarServicos } from "../ImportarServicos";

const ID = "00000000-0000-0000-0000-0000000000c1";

async function abrirEEnviar(data = "2027-01-01") {
  render(<ImportarServicos contratoId={ID} />);
  fireEvent.click(screen.getByRole("button", { name: /importar planilha/i }));
  fireEvent.change(await screen.findByLabelText(/data-base/i), { target: { value: data } });
  const input = document.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "servicos.xlsx")] } });
}

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.analisar.mockResolvedValue({ ok: true, novos: 3, precos: 5, problemas: [] });
  h.gravar.mockResolvedValue({ ok: true, criados: 3, precos: 5 });
});

describe("ImportarServicos", () => {
  it("confere o arquivo com a data-base e mostra quantos serviços e preços novos entram", async () => {
    await abrirEEnviar();
    await screen.findByText(/conferência do arquivo/i);
    const fd = h.analisar.mock.calls[0][0] as FormData;
    expect(fd.get("contratoId")).toBe(ID);
    expect(fd.get("dataBase")).toBe("2027-01-01");
    expect((fd.get("arquivo") as File).name).toBe("servicos.xlsx");
    expect(screen.getByText("3 serviços novos")).toBeInTheDocument();
    expect(screen.getByText("5 preços novos")).toBeInTheDocument();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("sem data-base o arquivo não é enviado", async () => {
    await abrirEEnviar("");
    expect(await screen.findByRole("alert")).toHaveTextContent(/data-base/i);
    expect(h.analisar).not.toHaveBeenCalled();
  });

  it("grava reenviando o mesmo arquivo e a mesma data-base, e atualiza a tela", async () => {
    await abrirEEnviar();
    await screen.findByText(/conferência do arquivo/i);
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("contratoId")).toBe(ID);
    expect(fd.get("dataBase")).toBe("2027-01-01");
    expect((fd.get("arquivo") as File).name).toBe("servicos.xlsx");
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(await screen.findByText(/importação concluída/i)).toBeInTheDocument();
  });

  it("problemas aparecem com o número da linha e desligam o Gravar", async () => {
    h.analisar.mockResolvedValue({
      ok: true,
      novos: 0,
      precos: 0,
      problemas: [{ linha: 4, mensagem: "Unidade fora da lista." }],
    });
    await abrirEEnviar();
    await screen.findByText(/conferência do arquivo/i);
    expect(screen.getByRole("cell", { name: "4" })).toBeInTheDocument();
    expect(screen.getByText("Unidade fora da lista.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gravar" })).toBeDisabled();
  });

  it("erro do arquivo volta para a escolha do arquivo, com a frase do servidor", async () => {
    h.analisar.mockResolvedValue({ ok: false, error: "O arquivo não é uma planilha .xlsx." });
    await abrirEEnviar();
    expect(await screen.findByRole("alert")).toHaveTextContent("O arquivo não é uma planilha .xlsx.");
  });

  it("recusa do banco na gravação fica na tela, sem concluir", async () => {
    h.gravar.mockResolvedValue({ ok: false, error: "Já existe preço com esta data-base para o serviço S-01." });
    await abrirEEnviar();
    await screen.findByText(/conferência do arquivo/i);
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(await screen.findByText("Já existe preço com esta data-base para o serviço S-01.")).toBeInTheDocument();
    expect(screen.queryByText(/importação concluída/i)).toBeNull();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
