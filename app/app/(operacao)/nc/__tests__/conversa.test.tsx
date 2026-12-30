import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { NcCard } from "@/lib/tarefa/nc/queries";

vi.mock("@/lib/hooks/usePodeEscrever", () => ({ usePodeEscrever: () => true }));
vi.mock("@/lib/tarefa/actions", () => ({
  comentarTarefaAction: vi.fn(),
  anexarArquivoTarefaAction: vi.fn(),
  excluirAnexoTarefaAction: vi.fn(),
}));

import { NcConversa } from "../NcConversa";

const nc = (etapa_nc: NcCard["etapa_nc"]) => ({ id: "n1", etapa_nc }) as NcCard;
const comentario = { id: "c1234567", tarefa_id: "n1", autor_id: "u", autor_nome: "Ana", autor_email: null, conteudo: "Refazer na pista", criado_em: "2026-12-26T12:00:00Z" };
const carregar = vi.fn();

beforeEach(() => {
  carregar.mockReset().mockResolvedValue({ ok: true, comentarios: [comentario], anexos: [], membros: [] });
});

describe("conversa da NC", () => {
  it("carrega ao abrir e deixa comentar enquanto a NC está em tratamento", async () => {
    render(<NcConversa nc={nc("aberta")} carregar={carregar} onMudou={vi.fn()} />);
    expect(await screen.findByText("Refazer na pista")).toBeInTheDocument();
    expect(carregar).toHaveBeenCalledWith("n1");
    expect(screen.getByTestId("chat-textarea")).toBeInTheDocument();
  });

  it.each(["encerrada", "cancelada"] as const)("NC %s mostra a conversa sem campo de escrita", async (etapa) => {
    render(<NcConversa nc={nc(etapa)} carregar={carregar} onMudou={vi.fn()} />);
    expect(await screen.findByText("Refazer na pista")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-textarea")).toBeNull();
    expect(screen.queryByTestId("anexo-input")).toBeNull();
  });

  it("falha de leitura vira aviso, não conversa vazia", async () => {
    carregar.mockResolvedValue({ ok: false });
    render(<NcConversa nc={nc("aberta")} carregar={carregar} onMudou={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar os comentários");
    expect(screen.queryByTestId("chat-vazio")).toBeNull();
  });
});
