import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ definir: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/lib/hooks/usePodeEscrever", () => ({ usePodeEscrever: () => true }));
vi.mock("@/lib/lgpd/guarda_carga_actions", () => ({ definirGuardaCargaAction: h.definir }));

import { GuardaCargaSecao } from "../GuardaCargaSecao";

const DIA = 86_400_000;
const ha = (dias: number) => new Date(Date.now() - dias * DIA).toISOString();

beforeEach(() => {
  h.definir.mockReset().mockResolvedValue({ ok: true });
  h.refresh.mockReset();
});

describe("GuardaCargaSecao", () => {
  it("sem prazo: diz que nada é apagado", () => {
    render(<GuardaCargaSecao guarda={{ anos: null, desde: null }} vencidas={null} />);
    expect(screen.getByTestId("guarda-carga")).toHaveTextContent("Nenhum prazo definido. Nada é apagado");
  });

  it("falha na leitura não vira 'sem prazo' e não oferece mudança", () => {
    render(<GuardaCargaSecao guarda={null} vencidas={null} />);
    expect(screen.getByTestId("guarda-carga")).toHaveTextContent("Não foi possível ler o prazo agora");
    expect(screen.getByTestId("guarda-carga")).not.toHaveTextContent("Nenhum prazo definido");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("na espera: mostra a data em que começa e quantas saídas já passaram", () => {
    render(<GuardaCargaSecao guarda={{ anos: 1, desde: ha(1) }} vencidas={12} />);
    const s = screen.getByTestId("guarda-carga");
    expect(s).toHaveTextContent("Prazo de 1 ano");
    expect(s).toHaveTextContent(/Começa a valer em \d{2}\/\d{2}\/\d{4}/);
    expect(s).toHaveTextContent("12 saídas de carga já passaram do prazo e perdem esses dados nessa data");
  });

  it("em vigor, sem nada vencido", () => {
    render(<GuardaCargaSecao guarda={{ anos: 35, desde: ha(30) }} vencidas={0} />);
    expect(screen.getByTestId("guarda-carga")).toHaveTextContent("Prazo de 35 anos a partir da data da carga. Em vigor desde");
    expect(screen.getByTestId("guarda-carga")).not.toHaveTextContent("já passaram");
  });
});

describe("GuardaCargaPanel", () => {
  it("salva o número digitado e atualiza a tela", async () => {
    render(<GuardaCargaSecao guarda={{ anos: null, desde: null }} vencidas={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Definir prazo/ }));
    expect(screen.queryByRole("button", { name: "Retirar prazo" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Prazo em anos/), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar prazo" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(h.definir).toHaveBeenCalledWith({ anos: 35 });
  });

  it("retira o prazo", async () => {
    render(<GuardaCargaSecao guarda={{ anos: 5, desde: ha(1) }} vencidas={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Mudar prazo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Retirar prazo" }));
    await waitFor(() => expect(h.definir).toHaveBeenCalledWith({ anos: null }));
  });

  it("mostra o erro no campo e continua aberto", async () => {
    h.definir.mockResolvedValue({ ok: false, error: "Confira os campos.", fieldErrors: { anos: "Informe um número inteiro de 1 a 60 anos." } });
    render(<GuardaCargaSecao guarda={{ anos: null, desde: null }} vencidas={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Definir prazo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar prazo" }));
    expect(await screen.findByText("Informe um número inteiro de 1 a 60 anos.")).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
