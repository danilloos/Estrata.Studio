import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { HistoricoVersoes } from "../HistoricoVersoes";
import type { AuditoriaRow } from "@/lib/admin/schema";

const restaurarVersaoActionMock = vi.fn();
vi.mock("@/lib/auditoria/actions", () => ({
  restaurarVersaoAction: (...args: unknown[]) => restaurarVersaoActionMock(...args),
}));

const capturarGeoMock = vi.fn();
vi.mock("@/lib/hooks/useGeoCaptura", () => ({
  useGeoCaptura: () => capturarGeoMock,
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

function buildVersao(overrides: Partial<AuditoriaRow> = {}): AuditoriaRow {
  return {
    id: "aud-1",
    ts: "2026-08-21T10:00:00Z",
    acao: "UPDATE",
    entidade_tipo: "fresagem_registro",
    entidade_id: "f-1",
    user_id: "user-1",
    autor_nome: "Maria",
    antes: { volume_m3: 40 },
    depois: { volume_m3: 50 },
    capturado_lat: null,
    capturado_lng: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  capturarGeoMock.mockResolvedValue({ lat: null, lng: null });
});

describe("HistoricoVersoes", () => {
  it("mostra empty state quando não há versões", () => {
    render(
      <HistoricoVersoes entidadeTipo="fresagem_registro" entidadeId="f-1" versoes={[]} podeRestaurar={false} path="/fresagem/f-1" />
    );
    expect(screen.getByTestId("historico-versoes-empty")).toBeInTheDocument();
  });

  it("lista versões com autor e data", () => {
    render(
      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId="f-1"
        versoes={[buildVersao()]}
        podeRestaurar={false}
        path="/fresagem/f-1"
      />
    );
    expect(screen.getByText("Maria")).toBeInTheDocument();
  });

  it("não mostra botão Restaurar quando podeRestaurar=false", () => {
    render(
      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId="f-1"
        versoes={[buildVersao()]}
        podeRestaurar={false}
        path="/fresagem/f-1"
      />
    );
    expect(screen.queryByTestId("historico-versoes-restaurar")).not.toBeInTheDocument();
  });

  it("mostra botão Restaurar quando podeRestaurar=true", () => {
    render(
      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId="f-1"
        versoes={[buildVersao()]}
        podeRestaurar={true}
        path="/fresagem/f-1"
      />
    );
    expect(screen.getByTestId("historico-versoes-restaurar")).toBeInTheDocument();
  });

  it("expande o diff ao clicar em Ver alterações", () => {
    render(
      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId="f-1"
        versoes={[buildVersao()]}
        podeRestaurar={false}
        path="/fresagem/f-1"
      />
    );
    fireEvent.click(screen.getByTestId("historico-versoes-toggle"));
    expect(screen.getByTestId("historico-versoes-diff")).toBeInTheDocument();
    expect(screen.getByText("volume_m3")).toBeInTheDocument();
  });

  it("clique em Restaurar chama a action com geo e revalida", async () => {
    restaurarVersaoActionMock.mockResolvedValue({ ok: true });
    capturarGeoMock.mockResolvedValue({ lat: -23.5, lng: -46.6 });
    render(
      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId="f-1"
        versoes={[buildVersao()]}
        podeRestaurar={true}
        path="/fresagem/f-1"
      />
    );
    fireEvent.click(screen.getByTestId("historico-versoes-restaurar"));
    await waitFor(() =>
      expect(restaurarVersaoActionMock).toHaveBeenCalledWith(
        "fresagem_registro",
        "f-1",
        "aud-1",
        "/fresagem/f-1",
        { lat: -23.5, lng: -46.6 }
      )
    );
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("erro no restauro mostra mensagem sem revalidar", async () => {
    restaurarVersaoActionMock.mockResolvedValue({ ok: false, error: "Sem permissão." });
    render(
      <HistoricoVersoes
        entidadeTipo="fresagem_registro"
        entidadeId="f-1"
        versoes={[buildVersao()]}
        podeRestaurar={true}
        path="/fresagem/f-1"
      />
    );
    fireEvent.click(screen.getByTestId("historico-versoes-restaurar"));
    expect(await screen.findByTestId("historico-versoes-erro")).toHaveTextContent("Sem permissão.");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
