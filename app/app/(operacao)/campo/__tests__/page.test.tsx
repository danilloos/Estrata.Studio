import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/** /campo: a página decide, com a mesma regra da guarda de /lotes, se o botão "Ver lote" aparece. */
const h = vi.hoisted(() => ({
  podeVerLotes: vi.fn<(obra?: string | null) => Promise<boolean>>(),
}));

vi.mock("@/lib/auth", () => ({
  podeVerLotes: (obra?: string | null) => h.podeVerLotes(obra),
}));
vi.mock("../CampoConsulta", () => ({ CampoConsulta: () => null }));
vi.mock("@/lib/hooks/usePodeEscrever", () => ({ SoEscrita: ({ children }: { children: unknown }) => children }));

import CampoPage from "../page";

/** Acha o elemento `CampoConsulta` na árvore devolvida e lê a prop. */
function propDaConsulta(el: ReactElement): unknown {
  const visitados: unknown[] = [el];
  while (visitados.length) {
    const n = visitados.pop() as { type?: { name?: string }; props?: { children?: unknown; podeVerLote?: unknown } } | null;
    if (!n || typeof n !== "object") continue;
    if (n.type && n.type.name === "CampoConsulta") return n.props?.podeVerLote;
    const filhos = n.props?.children;
    if (Array.isArray(filhos)) visitados.push(...filhos);
    else if (filhos) visitados.push(filhos);
  }
  return "nao-achou";
}

beforeEach(() => {
  h.podeVerLotes.mockReset().mockResolvedValue(false);
});

describe("/campo — botão 'Ver lote'", () => {
  it("apontador: a consulta recebe podeVerLote=false", async () => {
    expect(propDaConsulta(await CampoPage())).toBe(false);
    expect(h.podeVerLotes).toHaveBeenCalledTimes(1);
  });

  it("quem abre /lotes: a consulta recebe podeVerLote=true", async () => {
    h.podeVerLotes.mockResolvedValue(true);
    expect(propDaConsulta(await CampoPage())).toBe(true);
  });
});
