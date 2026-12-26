import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CilindroAcoes } from "../[id]/CilindroAcoes";

const ligarMock = vi.fn();
const soltarMock = vi.fn();
const abrirMock = vi.fn();
vi.mock("@/lib/concreto/actions", () => ({
  ligarCilindroAction: (p: unknown, fd: FormData) => ligarMock(p, fd),
  soltarCilindroAction: (p: unknown, fd: FormData) => soltarMock(p, fd),
  abrirFichaDoCilindroAction: (p: unknown, fd: FormData) => abrirMock(p, fd),
}));

const pushMock = vi.fn();
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock, refresh: refreshMock }) }));

const CIL = { id: "c-1", codigo: "CPC-0001-1" };
const FICHAS = [
  { id: "f-1", rotulo: "FE07-0001", feCode: "FE07", posicoesLivres: ["cp1", "cp2"] as ("cp1" | "cp2")[] },
  { id: "f-2", rotulo: "FE07-0002", feCode: "FE07", posicoesLivres: ["cp2"] as ("cp1" | "cp2")[] },
];

describe("CilindroAcoes", () => {
  beforeEach(() => {
    [ligarMock, soltarMock, abrirMock, pushMock, refreshMock].forEach((m) => m.mockReset());
  });

  it("cilindro solto sem permissão mostra só 'sem ficha'", () => {
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={FICHAS} erroFichas={null} podeLigar={false} />);
    expect(screen.getByText("sem ficha")).toBeTruthy();
    expect(screen.queryByTestId("cilindro-ligar")).toBeNull();
    expect(screen.queryByTestId("cilindro-abrir-ficha")).toBeNull();
  });

  it("cilindro ligado mostra a ficha com link e a posição, e solta pelo botão", async () => {
    soltarMock.mockResolvedValue({ ok: true });
    render(
      <CilindroAcoes
        cilindro={CIL}
        ligacao={{ fichaId: "f-1", rotulo: "FE07-0001", feCode: "FE07", posicao: "cp2" }}
        fichasLivres={[]}
        erroFichas={null}
        podeLigar
      />
    );
    const link = screen.getByRole("link", { name: /FE07-0001/ });
    expect(link.getAttribute("href")).toBe("/fichas/f-1");
    expect(screen.getByText(/CP 2/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("cilindro-soltar"));
    await waitFor(() => expect(soltarMock).toHaveBeenCalledTimes(1));
    expect((soltarMock.mock.calls[0][1] as FormData).get("cilindroId")).toBe("c-1");
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("oferece só as posições livres da ficha escolhida, com nome CP 1 e CP 2", () => {
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={FICHAS} erroFichas={null} podeLigar />);
    const posicao = screen.getByTestId("cilindro-posicao") as HTMLSelectElement;
    expect(Array.from(posicao.options).map((o) => o.text)).toEqual(["CP 1", "CP 2"]);
    fireEvent.change(screen.getByTestId("cilindro-ficha"), { target: { value: "f-2" } });
    expect(Array.from((screen.getByTestId("cilindro-posicao") as HTMLSelectElement).options).map((o) => o.text)).toEqual(["CP 2"]);
  });

  it("liga o cilindro à ficha e à posição escolhidas", async () => {
    ligarMock.mockResolvedValue({ ok: true });
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={FICHAS} erroFichas={null} podeLigar />);
    fireEvent.change(screen.getByTestId("cilindro-ficha"), { target: { value: "f-2" } });
    fireEvent.submit(screen.getByTestId("cilindro-ligar"));
    await waitFor(() => expect(ligarMock).toHaveBeenCalledTimes(1));
    const fd = ligarMock.mock.calls[0][1] as FormData;
    expect(fd.get("cilindroId")).toBe("c-1");
    expect(fd.get("fichaId")).toBe("f-2");
    expect(fd.get("posicao")).toBe("cp2");
  });

  it("sem ficha aberta que caiba, diz isso e ainda deixa abrir ficha nova", () => {
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={[]} erroFichas={null} podeLigar />);
    expect(screen.getByText(/Nenhuma ficha de rompimento aberta/)).toBeTruthy();
    expect(screen.queryByTestId("cilindro-ligar")).toBeNull();
    expect(screen.getByTestId("cilindro-abrir-ficha")).toBeTruthy();
  });

  it("erro ao ler as fichas aparece, não vira 'nenhuma ficha'", () => {
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={[]} erroFichas="Não foi possível carregar as fichas." podeLigar />);
    expect(screen.getByText("Não foi possível carregar as fichas.")).toBeTruthy();
    expect(screen.queryByText(/Nenhuma ficha de rompimento aberta/)).toBeNull();
  });

  it("abrir ficha nova leva à ficha criada", async () => {
    abrirMock.mockResolvedValue({ ok: true, fichaId: "f-9" });
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={[]} erroFichas={null} podeLigar />);
    fireEvent.change(screen.getByTestId("cilindro-fe"), { target: { value: "FE08" } });
    fireEvent.submit(screen.getByTestId("cilindro-abrir-ficha"));
    await waitFor(() => expect(abrirMock).toHaveBeenCalledTimes(1));
    const fd = abrirMock.mock.calls[0][1] as FormData;
    expect(fd.get("cilindroId")).toBe("c-1");
    expect(fd.get("feCode")).toBe("FE08");
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/fichas/f-9"));
  });

  it("ficha criada mas ligação falhou: diz com clareza e leva à ficha, sem redirecionar", async () => {
    abrirMock.mockResolvedValue({ ok: false, fichaId: "f-9", error: "A ficha foi criada, mas o cilindro não ficou ligado a ela: motivo." });
    render(<CilindroAcoes cilindro={CIL} ligacao={null} fichasLivres={[]} erroFichas={null} podeLigar />);
    fireEvent.submit(screen.getByTestId("cilindro-abrir-ficha"));
    expect(await screen.findByText(/A ficha foi criada, mas o cilindro não ficou ligado/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Abrir a ficha criada/ }).getAttribute("href")).toBe("/fichas/f-9");
    expect(pushMock).not.toHaveBeenCalled();
  });
});
