import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NovaObraPanel } from "../NovaObraPanel";
import type { TipoObraCliente } from "@/lib/malha/queries";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const tiposCliente: TipoObraCliente[] = [
  { id: "77777777-7777-7777-7777-777777777777", codigo: "viaduto_urbano", nome: "Viaduto urbano", familia: "melhorias" },
];

describe("T-169 f6 NovaObraPanel — select de tipo (§6.1/§3.3)", () => {
  it("renderiza os tipos do catálogo agrupados por família + tipos do cliente (optgroups planos)", () => {
    render(
      <NovaObraPanel
        projetoId="33333333-3333-3333-3333-333333333333"
        lotes={[{ id: "44444444-4444-4444-4444-444444444444", codigo: "LT02" }]}
        tiposCliente={tiposCliente}
        rodovias={["BR-116/BA"]}
      />
    );
    // O painel é flutuante e nasce fechado — abrir para o form existir.
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
    // Se os optgroups estiverem aninhados (HTML inválido), o browser descarta
    // as opções — este teste pega a regressão.
    for (const rotulo of [
      "Duplicação",
      "Restauração de pavimento",
      "Praça de pedágio",
      "Viaduto urbano",
    ]) {
      expect(screen.getByRole("option", { name: rotulo })).toBeInTheDocument();
    }
  });
});
