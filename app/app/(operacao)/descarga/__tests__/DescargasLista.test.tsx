import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ resolver: vi.fn(), cancelar: vi.fn(), encerrar: vi.fn(), destino: vi.fn(), ligar: vi.fn() }));
vi.mock("@/lib/descarga/actions", () => ({
  ligarCargaAction: h.ligar,
  resolverDescargaAction: h.resolver,
  cancelarDescargaAction: h.cancelar,
  encerrarRecusaAction: h.encerrar,
  destinoRecusadaAction: h.destino,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { DescargasLista } from "../DescargasLista";
import type { DescargaRow } from "@/lib/descarga/schema";

const BASE: DescargaRow = {
  id: "d-1", codigo: "K7M2-Q9T6", status: "registrada", dataHora: "2026-12-01T15:00:00Z", rodovia: "BR-116", km: 410.05,
  faixa: "faixa_a", temperaturaC: 150, localizacao: "conforme", outraObra: false, kmForaTrecho: false, aplicacaoId: "a",
  conferenciaMotivos: [], conferenciaStatus: null, fotosPendentes: false, recusaDestino: null, recusaEncerrada: false,
};

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset().mockResolvedValue({ ok: true });
});

describe("DescargasLista", () => {
  it("pendência com carga retida: o gestor só pode cancelar (sem 'Aceitar')", () => {
    const p = { ...BASE, id: "d-2", conferenciaMotivos: ["carga_retida"], conferenciaStatus: "pendente" as const };
    render(<DescargasLista doDia={[]} pendencias={[p]} podeApontar={false} podeConferir />);
    expect(screen.getByText(/Carga retida na usina/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceitar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancelar a descarga" })).toBeInTheDocument();
  });

  it("aceitar pendência exige justificativa e chama a action com a decisão", async () => {
    const p = { ...BASE, id: "d-3", conferenciaMotivos: ["termometro_invalido"], conferenciaStatus: "pendente" as const };
    render(<DescargasLista doDia={[]} pendencias={[p]} podeApontar={false} podeConferir />);
    fireEvent.change(screen.getByLabelText(/Justificativa/), { target: { value: "Recalibrado" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Aceitar" }));
    });
    const fd = h.resolver.mock.calls[0][1] as FormData;
    expect([fd.get("descarga_id"), fd.get("decisao"), fd.get("justificativa")]).toEqual(["d-3", "aceitar", "Recalibrado"]);
  });

  it("recusada na pista: o apontador informa o retorno com foto; o gestor encerra depois do destino", () => {
    const r = { ...BASE, id: "d-4", status: "recusada_pista" as const, aplicacaoId: null };
    const { rerender } = render(<DescargasLista doDia={[]} pendencias={[r]} podeApontar podeConferir={false} />);
    expect(screen.getByRole("button", { name: "Informar retorno à usina" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Encerrar a recusa" })).toBeNull();
    rerender(<DescargasLista doDia={[]} pendencias={[{ ...r, recusaDestino: "retorno_usina" }]} podeApontar={false} podeConferir />);
    expect(screen.getByRole("button", { name: "Encerrar a recusa" })).toBeInTheDocument();
  });

  it("6d: descarga do dia sem pendência não mostra caixa de motivo; 'Cancelar descarga' abre o diálogo com o motivo", async () => {
    render(<DescargasLista doDia={[BASE]} pendencias={[]} podeApontar={false} podeConferir />);
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar descarga" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByLabelText(/Motivo do cancelamento/), { target: { value: "Lançada na obra errada" } });
    await act(async () => {
      fireEvent.click(within(dialogo).getByRole("button", { name: "Confirmar cancelamento" }));
    });
    const fd = h.cancelar.mock.calls[0][1] as FormData;
    expect([fd.get("descarga_id"), fd.get("motivo")]).toEqual(["d-1", "Lançada na obra errada"]);
  });

  it("6b: cada descarga abre o detalhe", () => {
    render(<DescargasLista doDia={[BASE]} pendencias={[]} podeApontar podeConferir={false} />);
    expect(screen.getByRole("link", { name: /Ver detalhe da descarga K7M2-Q9T6/ })).toHaveAttribute("href", "/descarga/d-1");
  });

  it("6b: carga não encontrada — o gestor liga à carga certa (sem 'Aceitar') ou cancela", async () => {
    const p = { ...BASE, id: "d-5", conferenciaMotivos: ["carga_nao_encontrada"], conferenciaStatus: "pendente" as const };
    render(<DescargasLista doDia={[]} pendencias={[p]} podeApontar={false} podeConferir />);
    expect(screen.queryByRole("button", { name: "Aceitar" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Código da carga certa/), { target: { value: "K7M2-Q9T6" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ligar à carga" }));
    });
    const fd = h.ligar.mock.calls[0][1] as FormData;
    expect([fd.get("descarga_id"), fd.get("codigo")]).toEqual(["d-5", "K7M2-Q9T6"]);
  });

  // T-272 F8 (D7): "Aceitar" sempre falha enquanto o período não está aberto; fica desligado, com o motivo à vista.
  it("D7: pendência por período fechado: 'Aceitar' desligado com o motivo; cancelar segue disponível", () => {
    const p = { ...BASE, id: "d-6", conferenciaMotivos: ["periodo_fechado"], conferenciaStatus: "pendente" as const };
    render(<DescargasLista doDia={[]} pendencias={[p]} podeApontar={false} podeConferir />);
    const aceitar = screen.getByRole("button", { name: "Aceitar" });
    expect(aceitar).toBeDisabled();
    expect(screen.getByText("Reabra o período de medição em Produção, ou cancele a descarga.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar a descarga" })).not.toBeDisabled();
  });

  it("descargas do dia com o selo de localização; sem permissão de conferir não há botões de gestor", () => {
    render(<DescargasLista doDia={[{ ...BASE, localizacao: "fora" }]} pendencias={[]} podeApontar podeConferir={false} />);
    expect(screen.getByText("K7M2-Q9T6")).toBeInTheDocument();
    expect(screen.getByText(/Inconformidade de localização/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar a descarga" })).toBeNull();
  });
});
