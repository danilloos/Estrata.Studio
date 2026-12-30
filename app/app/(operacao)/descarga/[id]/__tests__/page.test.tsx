import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ getDescarga: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u" }) }));
vi.mock("@/lib/descarga/queries", () => ({ getDescarga: h.getDescarga }));

import DescargaDetalhePage from "../page";

const D = {
  id: "d-1", codigo: "K7M2-Q9T6", status: "recusada_pista", dataHora: "2026-12-01T15:00:00Z", rodovia: "BR-116", km: 410.05,
  faixa: "faixa_a", temperaturaC: 120, localizacao: "fora", outraObra: false, kmForaTrecho: false, aplicacaoId: null,
  conferenciaMotivos: [], conferenciaStatus: null, fotosPendentes: false, recusaDestino: "retorno_usina", recusaEncerrada: false,
  obraId: "o-1", faixaChegada: { min: 145, max: 165 }, localizacaoImprecisa: false, justificativaObra: null, justificativaKm: null,
  gps: { lat: -12.02, lng: -38, precisaoM: 5, distanciaM: 2162.7 }, conferenciaJustificativa: null, recusaObservacao: "Voltou",
  anonimizadaEm: null, motivoCancelamento: null, ncId: "nc-1", ncLocalizacaoId: "nc-2",
  fotos: { termometro: "https://r2/t.jpg?sig", descarga: "https://r2/d.jpg?sig", retorno: "https://r2/r.jpg?sig" },
};

beforeEach(() => h.getDescarga.mockReset());

describe("/descarga/[id]", () => {
  it("descarga invisível: mensagem, sem dados", async () => {
    h.getDescarga.mockResolvedValue(null);
    render(await DescargaDetalhePage({ params: Promise.resolve({ id: "d-1" }) }));
    expect(screen.getByText(/Descarga não encontrada/)).toBeInTheDocument();
  });

  it("mostra os dados, a faixa, a localização e as 3 fotos pelas URLs assinadas", async () => {
    h.getDescarga.mockResolvedValue(D);
    render(await DescargaDetalhePage({ params: Promise.resolve({ id: "d-1" }) }));
    expect(screen.getByText("K7M2-Q9T6")).toBeInTheDocument();
    expect(screen.getByText(/Recusada na pista/)).toBeInTheDocument();
    expect(screen.getByText(/145,0–165,0 °C/)).toBeInTheDocument();
    expect(screen.getByText(/Inconformidade de localização/)).toBeInTheDocument();
    for (const alt of [/leitura do termômetro/i, /descarga \(com estampa\)/i, /retorno à usina/i]) {
      expect(screen.getByAltText(alt)).toHaveAttribute("src", expect.stringMatching(/^https:\/\/r2\//));
    }
    expect(screen.getByRole("link", { name: /Voltar/ })).toHaveAttribute("href", "/descarga");
  });

  it("localização apagada pelo prazo de guarda: mostra quando, no lugar do GPS", async () => {
    h.getDescarga.mockResolvedValue({ ...D, gps: null, anonimizadaEm: "2026-12-30T12:00:00Z" });
    render(await DescargaDetalhePage({ params: Promise.resolve({ id: "d-1" }) }));
    expect(screen.getByText("Apagado em 30/12/2026 pelo prazo de guarda")).toBeInTheDocument();
  });

  it("descarga feita sem internet com fotos ainda no celular: avisa", async () => {
    h.getDescarga.mockResolvedValue({ ...D, fotosPendentes: true, fotos: { termometro: null, descarga: null, retorno: null } });
    render(await DescargaDetalhePage({ params: Promise.resolve({ id: "d-1" }) }));
    expect(screen.getByText(/Foto pendente de envio/)).toBeInTheDocument();
  });
});
