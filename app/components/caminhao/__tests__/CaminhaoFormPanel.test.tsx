/**
 * T-250 fatia 2 — cadastro de caminhão: placa, empreiteira (só as habilitadas
 * e vigentes, DECISÃO-75), capacidade t e m³ e as 3 fotos obrigatórias (câmera por ângulo).
 * Cria o caminhão e envia uma foto por chamada (corpo da Server Action ≤ 10 MB).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CaminhaoFormPanel } from "../CaminhaoFormPanel";

const h = vi.hoisted(() => ({
  criarCaminhaoAction: vi.fn(),
  enviarFotoCaminhaoAction: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  reduzir: vi.fn(),
}));

vi.mock("@/lib/caminhao/actions", () => ({
  criarCaminhaoAction: (p: unknown, fd: FormData) => h.criarCaminhaoAction(p, fd),
  enviarFotoCaminhaoAction: (p: unknown, fd: FormData) => h.enviarFotoCaminhaoAction(p, fd),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: h.refresh }) }));
vi.mock("@/lib/caminhao/reduzirFoto", () => ({ reduzirFoto: (f: File) => h.reduzir(f) }));

const EMP = "11111111-1111-4111-8111-111111111111";
const EMPRESAS = [{ id: EMP, nome: "Empreiteira Alfa" }];
const jpeg = (n: string) => new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], n, { type: "image/jpeg" });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() });
  h.reduzir.mockImplementation(async (f: File) => f);
  h.criarCaminhaoAction.mockResolvedValue({ ok: true, id: "cam-1" });
  h.enviarFotoCaminhaoAction.mockResolvedValue({ ok: true });
});

function preencher() {
  fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "abc-1d23" } });
  fireEvent.change(screen.getByLabelText(/empreiteira \*/i), { target: { value: EMP } });
  fireEvent.change(screen.getByLabelText(/capacidade.*\(t\)/i), { target: { value: "20" } });
  fireEvent.change(screen.getByLabelText(/capacidade.*\(m³\)/i), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText(/^motorista \*/i), { target: { value: "José" } });
  fireEvent.change(screen.getByLabelText(/whatsapp do motorista/i), { target: { value: "(71) 99999-8888" } });
}
const foto = (angulo: string) => screen.getByTestId(`caminhao-foto-${angulo}`) as HTMLInputElement;
function anexarTodas() {
  for (const a of ["frontal", "traseira", "lateral"]) fireEvent.change(foto(a), { target: { files: [jpeg(`${a}.jpg`)] } });
}

describe("CaminhaoFormPanel", () => {
  it("cada ângulo tem entrada de câmera (accept image/*, capture=environment)", () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    for (const a of ["frontal", "traseira", "lateral"]) {
      expect(foto(a)).toHaveAttribute("accept", "image/*");
      expect(foto(a)).toHaveAttribute("capture", "environment");
    }
  });

  it("placa digitada na saída chega preenchida (placaInicial)", () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} placaInicial="ABC1D23" />);
    expect(screen.getByLabelText(/placa/i)).toHaveValue("ABC1D23");
  });

  it("mostra prévia da foto escolhida", () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    fireEvent.change(foto("frontal"), { target: { files: [jpeg("f.jpg")] } });
    expect(screen.getByAltText(/prévia.*frontal/i)).toHaveAttribute("src", "blob:preview");
  });

  it("sem as 3 fotos não grava nada e diz o que falta", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    fireEvent.change(foto("frontal"), { target: { files: [jpeg("f.jpg")] } });
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/faltam as fotos.*traseira.*lateral/i)).toBeInTheDocument();
    expect(h.criarCaminhaoAction).not.toHaveBeenCalled();
  });

  it("F10: enviado vazio, cada campo obrigatório vazio mostra a própria mensagem, além do aviso das fotos", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/faltam as fotos/i)).toBeInTheDocument();
    expect(screen.getAllByText("Preencha este campo.")).toHaveLength(5); // placa, motorista, whatsapp, 2 capacidades
    expect(screen.getByText("Escolha uma das opções.")).toBeInTheDocument(); // empreiteira
    expect(h.criarCaminhaoAction).not.toHaveBeenCalled();
  });

  it("F10: campos preenchidos não mostram mensagem de campo", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/faltam as fotos/i)).toBeInTheDocument();
    expect(screen.queryByText("Preencha este campo.")).not.toBeInTheDocument();
  });

  it("cria o caminhão, envia as 3 fotos (uma por chamada) e fecha o cadastro", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/caminhoes"));

    const fd = h.criarCaminhaoAction.mock.calls[0][1] as FormData;
    expect(fd.get("placa")).toBe("abc-1d23");
    expect(fd.get("empreiteira_id")).toBe(EMP);
    expect(fd.get("capacidade_t")).toBe("20");
    expect(fd.get("capacidade_m3")).toBe("12");
    expect(fd.get("motorista_nome")).toBe("José");
    expect(fd.get("motorista_whatsapp")).toBe("(71) 99999-8888");

    expect(h.enviarFotoCaminhaoAction).toHaveBeenCalledTimes(3);
    const angulos = h.enviarFotoCaminhaoAction.mock.calls.map((c) => (c[1] as FormData).get("angulo"));
    expect(angulos).toEqual(["frontal", "traseira", "lateral"]);
    const f0 = h.enviarFotoCaminhaoAction.mock.calls[0][1] as FormData;
    expect(f0.get("caminhao_id")).toBe("cam-1");
    expect(f0.get("foto")).toBeInstanceOf(File);
  });

  it("onSaved substitui o redirecionamento (a saída da fatia 4 abre o mesmo cadastro)", async () => {
    const onSaved = vi.fn();
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} onSaved={onSaved} />);
    preencher();
    anexarTodas();
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("cam-1"));
    expect(h.push).not.toHaveBeenCalled();
  });

  it("erro de campo do servidor aparece no campo e nada de foto sobe", async () => {
    h.criarCaminhaoAction.mockResolvedValue({ ok: false, error: "Verifique os campos.", fieldErrors: { placa: "Placa inválida (ex.: ABC1234 ou ABC1D23)" } });
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/placa inválida/i)).toBeInTheDocument();
    expect(h.enviarFotoCaminhaoAction).not.toHaveBeenCalled();
  });

  it("falha numa foto: mostra o erro e, ao tentar de novo, não recria o caminhão nem reenvia a que já subiu", async () => {
    h.enviarFotoCaminhaoAction
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "Falha no upload." })
      .mockResolvedValue({ ok: true });
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/traseira.*falha no upload/i)).toBeInTheDocument();
    expect(h.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /enviar fotos|salvar caminhão/i }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/caminhoes"));
    expect(h.criarCaminhaoAction).toHaveBeenCalledTimes(1);
    const angulos = h.enviarFotoCaminhaoAction.mock.calls.map((c) => (c[1] as FormData).get("angulo"));
    expect(angulos).toEqual(["frontal", "traseira", "traseira", "lateral"]);
  });

  it("o fiscal não cadastra empreiteira: só escolhe entre as habilitadas (sem 'Nova empreiteira')", () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    expect(screen.queryByRole("button", { name: /nova empreiteira/i })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Empreiteira Alfa" })).toBeInTheDocument();
  });

  it("sem nenhuma empreiteira habilitada: avisa e não deixa salvar", () => {
    render(<CaminhaoFormPanel empreiteiras={[]} />);
    expect(
      screen.getByText("Nenhuma empreiteira habilitada nesta obra. Peça ao administrador do cliente para habilitar.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /salvar caminhão/i })).toBeDisabled();
  });

  it("foto acima de 8 MB: avisa ANTES de criar o caminhão", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    const grande = new File([new Uint8Array(8 * 1024 * 1024 + 1)], "g.jpg", { type: "image/jpeg" });
    fireEvent.change(foto("traseira"), { target: { files: [grande] } });
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/traseira.*acima de 8 MB — tire de novo com resolução menor/i)).toBeInTheDocument();
    expect(h.criarCaminhaoAction).not.toHaveBeenCalled();
    expect(h.enviarFotoCaminhaoAction).not.toHaveBeenCalled();
  });

  it("arquivo que não é imagem: avisa ANTES de criar o caminhão", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    fireEvent.change(foto("lateral"), { target: { files: [new File(["x"], "doc.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    expect(await screen.findByText(/lateral.*não é uma imagem/i)).toBeInTheDocument();
    expect(h.criarCaminhaoAction).not.toHaveBeenCalled();
  });

  it("reduz a foto no navegador antes de enviar; sobe a versão reduzida", async () => {
    const pequena = new File([new Uint8Array([0xff, 0xd8, 0xff, 9])], "reduzida.jpg", { type: "image/jpeg" });
    h.reduzir.mockImplementation(async (f: File) => (f.name === "frontal.jpg" ? pequena : f));
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    // a original passa de 8 MB, a reduzida não: o limite vale para o que sobe
    const enorme = new File([new Uint8Array(9 * 1024 * 1024)], "frontal.jpg", { type: "image/jpeg" });
    fireEvent.change(foto("frontal"), { target: { files: [enorme] } });
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/caminhoes"));
    const enviado = (h.enviarFotoCaminhaoAction.mock.calls[0][1] as FormData).get("foto") as File;
    expect(enviado.name).toBe("reduzida.jpg");
  });

  it("foto sem tipo declarado (type vazio) vai ao servidor decidir", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} />);
    preencher();
    anexarTodas();
    const semTipo = new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], "IMG_1", { type: "" });
    fireEvent.change(foto("lateral"), { target: { files: [semTipo] } });
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/caminhoes"));
    expect(h.enviarFotoCaminhaoAction).toHaveBeenCalledTimes(3);
  });

  it("modo completar fotos: só os ângulos que faltam, sem campos de cadastro", async () => {
    render(<CaminhaoFormPanel empreiteiras={EMPRESAS} caminhao={{ id: "cam-9", placa: "ABC1D23", angulosFaltando: ["traseira"] }} />);
    expect(screen.queryByLabelText(/placa/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("caminhao-foto-frontal")).not.toBeInTheDocument();
    fireEvent.change(foto("traseira"), { target: { files: [jpeg("t.jpg")] } });
    fireEvent.click(screen.getByRole("button", { name: /enviar fotos/i }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/caminhoes"));
    expect(h.criarCaminhaoAction).not.toHaveBeenCalled();
    expect((h.enviarFotoCaminhaoAction.mock.calls[0][1] as FormData).get("caminhao_id")).toBe("cam-9");
  });
});
