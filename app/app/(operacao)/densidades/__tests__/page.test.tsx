import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DensidadeMedida, MaterialComDensidade } from "@/lib/densidade/schema";

const h = vi.hoisted(() => ({ pode: vi.fn(), lista: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn(),
  requireActiveObra: vi.fn().mockResolvedValue("obra-1"),
  podeConfirmarDensidade: h.pode,
  quemCancela: vi.fn().mockResolvedValue((autor: string | null) => autor === "eu"),
}));
vi.mock("@/lib/densidade/queries", () => ({ listDensidades: h.lista }));
vi.mock("@/lib/densidade/actions", () => ({ confirmarDensidadeAction: vi.fn() }));
vi.mock("@/lib/cancelamento/actions", () => ({ cancelarRegistroAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/ui/CadastroFlutuante", () => ({ CadastroFlutuante: ({ ctaLabel }: { ctaLabel: string }) => <button>{ctaLabel}</button> }));

import DensidadesPage from "../page";

const medida = (over: Partial<DensidadeMedida>): DensidadeMedida => ({ id: "d1", estado: "solto", valor: 1.62, data: "2026-12-30", metodo: "balança", observacao: null, criado_por: "eu", cancelado_em: null, cancelamento_motivo: null, ...over });
const rap = (medidas: DensidadeMedida[]): MaterialComDensidade => ({
  id: "m1",
  codigo: "RECICLADO-RAP",
  nome: "Fresado",
  categoria: "reciclado_rap",
  referencias: [
    { estado: "solto", valor: 1.5, minimo: 1.445, maximo: 1.5, fonte: "SICRO", fonte_url: "https://www.gov.br/dnit", observacao: null },
    { estado: "graos", valor: 2.474, minimo: null, maximo: null, fonte: null, fonte_url: null, observacao: null },
  ],
  medidas,
});
const abrir = async () => render(await DensidadesPage());

beforeEach(() => {
  h.pode.mockReset().mockResolvedValue(true);
  h.lista.mockReset().mockResolvedValue([rap([])]);
});

describe("/densidades", () => {
  it("sem medição: valor da literatura, fonte com link e aviso do saldo", async () => {
    await abrir();
    expect(screen.getByTestId("densidade-RECICLADO-RAP-solto")).toHaveTextContent("1,500Literatura");
    expect(screen.getByRole("link", { name: "SICRO" })).toHaveAttribute("href", "https://www.gov.br/dnit");
    expect(screen.getByText(/Sem fonte conferida/)).toBeInTheDocument();
    expect(screen.getByTestId("densidades-aviso-rap")).toHaveTextContent("solto e natural");
  });

  it("medição em vigor toma o lugar da literatura; a cancelada fica com o motivo e sem botão", async () => {
    h.lista.mockResolvedValue([rap([medida({}), medida({ id: "d0", valor: 1.9, cancelado_em: "2026-12-31T00:00:00Z", cancelamento_motivo: "digitei errado" }), medida({ id: "d2", criado_por: "outro" })])]);
    await abrir();
    expect(screen.getByTestId("densidade-RECICLADO-RAP-solto")).toHaveTextContent("1,620Medida na obra");
    expect(screen.getByTestId("densidades-aviso-rap")).not.toHaveTextContent("solto");
    expect(within(screen.getByTestId("medida-d0")).getByText(/digitei errado/)).toBeInTheDocument();
    expect(screen.getByTestId("cancelar-d1")).toBeInTheDocument();
    expect(screen.queryByTestId("cancelar-d0")).not.toBeInTheDocument();
    expect(screen.queryByTestId("cancelar-d2")).not.toBeInTheDocument();
  });

  it("quem não confirma não vê o botão", async () => {
    h.pode.mockResolvedValue(false);
    await abrir();
    expect(screen.queryByText("+ Confirmar densidade")).not.toBeInTheDocument();
  });
});
