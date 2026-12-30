import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../actions", () => ({ abrirFichaLaboratorioAction: vi.fn() }));

import { NovaFichaLaboratorio } from "../NovaFichaLaboratorio";
import { abrirFichaLaboratorioAction } from "../actions";

/**
 * DECISÃO-374: a lista de ensaios segue a obra escolhida (só os habilitados para ela). Trocar a obra troca a lista;
 * se o ensaio escolhido saiu da lista, a escolha é limpa. A ação continua recusando ensaio desabilitado (segunda camada).
 */
const OBRAS = [
  { id: "o1", nome: "Obra Um" },
  { id: "o2", nome: "Obra Dois" },
];
const FES = [
  { code: "FE07", label: "Concreto" },
  { code: "FE17", label: "CAP" },
  { code: "FE20", label: "Marshall" },
];
const TRACOS = { o1: [{ id: "t1", rotulo: "PD-1, faixa C" }], o2: [{ id: "t2", rotulo: "PD-2, faixa B" }] };
const HABILITADAS = { o1: ["FE07", "FE20"], o2: ["FE17", "FE20"] };

function montar() {
  render(<NovaFichaLaboratorio obras={OBRAS} feCodes={FES} equipamentos={[]} feHabilitadasPorObra={HABILITADAS} tracosPorObra={TRACOS} />);
  return {
    obra: screen.getByTestId("nova-ficha-obra") as HTMLSelectElement,
    fe: screen.getByTestId("nova-ficha-fe") as HTMLSelectElement,
  };
}
const codigos = (fe: HTMLSelectElement) => [...fe.options].map((o) => o.value).filter(Boolean);

describe("NovaFichaLaboratorio — ensaios da obra", () => {
  it("sem obra escolhida: nenhum ensaio na lista", () => {
    const { fe } = montar();
    expect(codigos(fe)).toEqual([]);
  });

  it("com obra: só os ensaios habilitados nela", () => {
    const { obra, fe } = montar();
    fireEvent.change(obra, { target: { value: "o1" } });
    expect(codigos(fe)).toEqual(["FE07", "FE20"]);
  });

  it("trocar a obra troca a lista", () => {
    const { obra, fe } = montar();
    fireEvent.change(obra, { target: { value: "o1" } });
    fireEvent.change(obra, { target: { value: "o2" } });
    expect(codigos(fe)).toEqual(["FE17", "FE20"]);
  });

  it("ensaio escolhido que saiu da lista: a escolha é limpa; o que continua, fica", () => {
    const { obra, fe } = montar();
    fireEvent.change(obra, { target: { value: "o1" } });
    fireEvent.change(fe, { target: { value: "FE07" } });
    fireEvent.change(obra, { target: { value: "o2" } });
    expect(fe.value).toBe("");

    fireEvent.change(fe, { target: { value: "FE20" } });
    fireEvent.change(obra, { target: { value: "o1" } });
    expect(fe.value).toBe("FE20");
  });

  // DECISÃO-474 itens 4 e 5: mistura opcional, só nos ensaios de mistura asfáltica.
  it("mistura: aparece só no ensaio de mistura asfáltica, com as da obra, e segue para a ação", async () => {
    vi.mocked(abrirFichaLaboratorioAction).mockResolvedValue({ ok: true, fichaId: "f1", uniqueId: null });
    const { obra, fe } = montar();
    fireEvent.change(obra, { target: { value: "o1" } });
    fireEvent.change(fe, { target: { value: "FE07" } });
    expect(screen.queryByTestId("nova-ficha-traco")).toBeNull();
    fireEvent.change(fe, { target: { value: "FE20" } });
    const traco = () => screen.getByTestId("nova-ficha-traco") as HTMLSelectElement;
    expect([...traco().options].map((o) => o.textContent)).toEqual(["Não informar agora", "PD-1, faixa C"]);
    fireEvent.change(traco(), { target: { value: "t1" } });
    fireEvent.change(obra, { target: { value: "o2" } });
    expect(traco().value).toBe("");
    fireEvent.change(traco(), { target: { value: "t2" } });
    fireEvent.click(screen.getByTestId("nova-ficha-abrir"));
    await waitFor(() => expect(abrirFichaLaboratorioAction).toHaveBeenCalledWith({ obraId: "o2", feCode: "FE20", equipamentoId: undefined, tracoId: "t2" }));
  });

  it("obra única já vem escolhida e a lista já vem filtrada", () => {
    render(<NovaFichaLaboratorio obras={[OBRAS[0]]} feCodes={FES} equipamentos={[]} feHabilitadasPorObra={HABILITADAS} tracosPorObra={TRACOS} />);
    expect(codigos(screen.getByTestId("nova-ficha-fe") as HTMLSelectElement)).toEqual(["FE07", "FE20"]);
  });
});
