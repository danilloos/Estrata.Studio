import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";

// DECISÃO-230 A: agora o primeiro toque vale, então dois toques rápidos em "Registrar descarga" (com a aplicação
// somada) não podem gravar duas descargas. Estrutura de apoio copiada de DescargaFormSomar.test.tsx.
beforeEach(() => window.localStorage.setItem(AVISO_GPS_CHAVE, "1"));

const h = vi.hoisted(() => ({ consultar: vi.fn(), registrar: vi.fn(), enqueue: vi.fn() }));
vi.mock("@/lib/descarga/actions", () => ({ consultarCargaAction: h.consultar, registrarDescargaAction: h.registrar }));
vi.mock("@/lib/offline/useOnline", () => ({ useOnline: () => true }));
vi.mock("@/lib/offline/submit", () => ({
  enqueueOfflineOp: h.enqueue,
  isOffline: () => false,
  isNetworkError: (e: unknown) => e instanceof TypeError,
}));
vi.mock("@/lib/carga/gps", async (orig) => ({
  ...(await orig<typeof import("@/lib/carga/gps")>()),
  lerLocalizacao: async () => ({ ok: true, lat: -12, lng: -38, precisaoM: 5, lidoEm: Date.now() }),
}));
vi.mock("@/components/carga/estamparFoto", () => ({
  estamparFoto: async () => new File([new Uint8Array([0xff, 0xd8])], "descarga-estampa.jpg", { type: "image/jpeg" }),
}));
vi.mock("@/lib/caminhao/reduzirFoto", async (orig) => ({
  ...(await orig<typeof import("@/lib/caminhao/reduzirFoto")>()),
  reduzirFoto: async (f: File) => f,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { DescargaForm } from "../DescargaForm";

const OBRA = "22222222-2222-4222-8222-222222222222";
const EU = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TRECHO = "55555555-5555-4555-8555-555555555555";
const AP1 = "11111111-1111-4111-8111-111111111111";
const CARGA = {
  saidaId: "s-1", codigo: "K7M2-Q9T6", status: "emitida", dataHora: "2026-12-01T12:00:00Z", placa: "ABC1D23", pesoT: 18,
  temperaturaSaidaC: 160, lote: "SAI02-20261201-001", usina: "Usina", traco: "DOS-1", obraId: OBRA, obra: "Obra A",
  rodovia: "BR-999", km: 10.05, sentido: "norte", faixa: "faixa_a", outraObra: false, jaDescarregada: false,
  faixaChegada: { min: 145, max: 165 },
};
const PROPS = {
  obraId: OBRA,
  usuarioId: EU,
  trechos: [{ id: TRECHO, rotulo: "BR-999 km 0+000 a 20+000", rodovia: "BR-999", kmInicial: 0, kmFinal: 20 }],
  aplicacoes: [{ id: AP1, trechoId: TRECHO, trecho: "BR-999 km 10+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 18, camada: null, criadoPor: EU }],
  termometros: [{ id: "33333333-3333-4333-8333-333333333333", codigo: "EQ-1", descricao: "Termômetro 1", validade: "2027-01-01" }],
  marca: { logo: { tipo: "texto" as const, texto: "Concessão" }, concessao: "Concessão" },
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "f.jpg", { type: "image/jpeg" });

beforeEach(() => {
  h.consultar.mockReset().mockResolvedValue({ ok: true, carga: CARGA });
  h.registrar.mockReset();
  h.enqueue.mockReset();
  Object.assign(URL, { createObjectURL: () => "blob:previa", revokeObjectURL: () => undefined });
});

describe("DescargaForm: dois toques rápidos em 'Registrar descarga' gravam uma descarga", () => {
  it("o segundo toque, enquanto a primeira gravação está em andamento, não manda nada", async () => {
    let solta!: (v: unknown) => void;
    h.registrar.mockImplementation(() => new Promise((r) => { solta = r; }));
    render(<DescargaForm {...PROPS} />);
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Conferir carga" })); });
    fireEvent.click(screen.getByRole("button", { name: /Somar à aplicação aberta/ }));
    fireEvent.change(screen.getByLabelText(/Temperatura na chegada/), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText(/Termômetro/), { target: { value: PROPS.termometros[0].id } });
    fireEvent.change(screen.getByTestId("descarga-foto-termometro"), { target: { files: [jpeg()] } });
    await act(async () => { fireEvent.change(screen.getByTestId("camera-caminhao-sistema"), { target: { files: [jpeg()] } }); });

    const botao = screen.getByRole("button", { name: "Registrar descarga" });
    await act(async () => {
      fireEvent.click(botao);
      fireEvent.click(botao);
    });
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    await act(async () => {
      fireEvent.click(botao);
    });
    expect(h.registrar, "Dois toques seguidos mandaram duas descargas.").toHaveBeenCalledTimes(1);
    await act(async () => { solta({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] }); });
  });
});
