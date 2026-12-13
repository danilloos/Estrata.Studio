import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NcPanel } from "../NcPanel";
import type { NcCard } from "@/lib/tarefa/nc/queries";

vi.mock("@/components/ui/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const NC: NcCard = {
  id: "11111111-1111-4111-8111-111111111111", obra_id: "o1", obra_nome: "Obra", numero: "NC-2026-0011",
  titulo: "Lote SAI02-20261201-001: ticket emitido fora do local da usina", descricao: "1ª ocorrência: carga GPSA-AA4N",
  prioridade: "alta", etapa_nc: "aberta", prazo: null, posicao: 1, criado_em: "2026-12-01", criado_por: null,
  origem_href: "/lotes/l1", origem_nc: "usina", referencia: "SAI02-20261201-001", disposicao: null,
  disposicao_justificativa: null, causa_raiz: null, acao_corretiva: null, evidencia_eficacia: null,
  motivo_cancelamento: null, migrada: false, responsaveis: [],
};

const base = { nc: NC, alvoInicial: null, focoInicial: null, podeMover: false, podeGerir: false, onFechar: vi.fn(), mover: vi.fn(), salvar: vi.fn() };

describe("NcPanel — ocorrências (DECISÃO-82)", () => {
  it("lista as ocorrências com o código da carga e o link do ticket", async () => {
    const carregar = vi.fn().mockResolvedValue({ ok: true, itens: [
      { id: "saida:s1", quando: "2026-12-01T10:00:00Z", texto: "Carga GPSA-AA4N: 1ª carga inconforme (abriu a NC).", codigo: "GPSA-AA4N", href: "/saidas?ticket=s1", abertura: true },
      { id: "c1", quando: "2026-12-01T11:00:00Z", texto: "Ocorrência de localização: carga GPSA-AA5K emitida sem a localização.", codigo: "GPSA-AA5K", href: "/c/GPSA-AA5K", abertura: false },
    ] });
    render(<NcPanel {...base} carregarOcorrencias={carregar} />);
    expect(carregar).toHaveBeenCalledWith(NC.id);
    const lista = await screen.findByTestId("nc-ocorrencias");
    expect(lista).toHaveTextContent("Ocorrência de localização: carga GPSA-AA5K");
    expect(screen.getByRole("link", { name: "GPSA-AA4N" })).toHaveAttribute("href", "/saidas?ticket=s1");
    expect(screen.getByRole("link", { name: "GPSA-AA5K" })).toHaveAttribute("href", "/c/GPSA-AA5K");
  });

  it("sem ocorrências não mostra a seção", async () => {
    const carregar = vi.fn().mockResolvedValue({ ok: true, itens: [] });
    render(<NcPanel {...base} carregarOcorrencias={carregar} />);
    await Promise.resolve();
    expect(screen.queryByTestId("nc-ocorrencias")).toBeNull();
    expect(screen.queryByText(/não foi possível carregar as ocorrências/i)).toBeNull();
  });

  it("4b-c: erro ao carregar avisa (não vira lista vazia em silêncio)", async () => {
    render(<NcPanel {...base} carregarOcorrencias={vi.fn().mockResolvedValue({ ok: false })} />);
    expect(await screen.findByText("Não foi possível carregar as ocorrências.")).toBeInTheDocument();
  });

  it("4b-c: falha de rede também avisa", async () => {
    render(<NcPanel {...base} carregarOcorrencias={vi.fn().mockRejectedValue(new Error("rede"))} />);
    expect(await screen.findByText("Não foi possível carregar as ocorrências.")).toBeInTheDocument();
  });
});
