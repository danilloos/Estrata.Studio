import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NcPanel } from "../NcPanel";
import type { NcCard } from "@/lib/tarefa/nc/queries";

vi.mock("@/components/ui/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const NC: NcCard = {
  id: "11111111-1111-4111-8111-111111111111", obra_id: "o1", obra_nome: "Obra", numero: "NC-2026-0011",
  titulo: "GC abaixo do limite", descricao: null,
  prioridade: "alta", etapa_nc: "aberta", prazo: null, posicao: 1, criado_em: "2026-12-01", criado_por: null,
  origem_href: "/fichas/f1", origem_nc: "ficha_reprovada", referencia: null, disposicao: null,
  disposicao_justificativa: null, causa_raiz: null, acao_corretiva: null, evidencia_eficacia: null,
  motivo_cancelamento: null, migrada: false, responsaveis: [],
};
const base = { nc: NC, alvoInicial: null, focoInicial: null, podeMover: false, podeGerir: false, onFechar: vi.fn(), mover: vi.fn(), salvar: vi.fn() };

describe("NcPanel — quem cancelou ou encerrou, e NC ligada", () => {
  it("cancelada: mostra quem cancelou e quando, em horário de Brasília", () => {
    const nc: NcCard = {
      ...NC, etapa_nc: "cancelada", motivo_cancelamento: "Duplicada.",
      cancelado_por_nome: "Gestora Exemplo", cancelado_em: "2026-12-10T02:30:00Z",
    };
    render(<NcPanel {...base} nc={nc} />);
    const t = screen.getByTestId("nc-quem-terminou");
    expect(t).toHaveTextContent("Cancelada por Gestora Exemplo");
    expect(t).toHaveTextContent("09/12/2026");
    expect(t).toHaveTextContent("23:30");
  });

  it("encerrada: mostra quem encerrou e quando", () => {
    const nc: NcCard = {
      ...NC, etapa_nc: "encerrada",
      encerrado_por_nome: "Gestor Exemplo", encerrado_em: "2026-12-10T15:00:00Z",
    };
    render(<NcPanel {...base} nc={nc} />);
    const t = screen.getByTestId("nc-quem-terminou");
    expect(t).toHaveTextContent("Encerrada por Gestor Exemplo");
    expect(t).toHaveTextContent("10/12/2026");
    expect(t).toHaveTextContent("12:00");
  });

  it("cancelada antiga, sem quem nem quando guardados: não inventa", () => {
    render(<NcPanel {...base} nc={{ ...NC, etapa_nc: "cancelada" }} />);
    expect(screen.getByTestId("nc-quem-terminou")).toHaveTextContent("Cancelada");
    expect(screen.getByTestId("nc-quem-terminou")).not.toHaveTextContent(" por ");
  });

  it("NC aberta não mostra a linha de quem terminou", () => {
    render(<NcPanel {...base} />);
    expect(screen.queryByTestId("nc-quem-terminou")).toBeNull();
  });

  it("mostra o link da NC anterior e da NC seguinte, com número", () => {
    const nc: NcCard = {
      ...NC,
      anterior: { id: "22222222-2222-4222-8222-222222222222", numero: "NC-2026-0003", etapa: "cancelada" },
      proxima: { id: "33333333-3333-4333-8333-333333333333", numero: "NC-2026-0015", etapa: "aberta" },
    };
    render(<NcPanel {...base} nc={nc} />);
    expect(screen.getByRole("link", { name: "NC-2026-0003" })).toHaveAttribute("href", "/nc?nc=22222222-2222-4222-8222-222222222222&canceladas=1");
    expect(screen.getByRole("link", { name: "NC-2026-0015" })).toHaveAttribute("href", "/nc?nc=33333333-3333-4333-8333-333333333333");
  });

  it("sem NC ligada: não mostra o bloco", () => {
    render(<NcPanel {...base} />);
    expect(screen.queryByTestId("nc-ligadas")).toBeNull();
  });
});
