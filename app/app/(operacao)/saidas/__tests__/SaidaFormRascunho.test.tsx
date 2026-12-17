/** Rascunho automático da saída de carga: digita, remonta, avisa, continua, descarta, envia. Nunca guarda foto, GPS nem chave. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ registrar: vi.fn(), push: vi.fn(), gps: vi.fn(), estampar: vi.fn() }));
vi.mock("@/lib/carga/gps", async (orig) => ({ ...(await orig<typeof import("@/lib/carga/gps")>()), lerLocalizacao: h.gps }));
vi.mock("@/components/carga/estamparFoto", () => ({ estamparFoto: h.estampar }));
vi.mock("@/components/carga/TicketOffline", () => ({ TicketOffline: () => <div /> }));
vi.mock("@/components/carga/CameraCaminhao", () => ({
  CameraCaminhao: (p: { onCapturada: (f: { file: File; capturadaEm: Date }) => void }) => (
    <button type="button" onClick={() => p.onCapturada({ file: new File([new Uint8Array([0xff, 0xd8, 0xff])], "c.jpg", { type: "image/jpeg" }), capturadaEm: new Date("2026-12-01T18:24:00Z") })}>Capturar caminhão</button>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: vi.fn() }) }));
vi.mock("@/lib/carga/actions", () => ({ registrarSaidaAction: h.registrar }));
vi.mock("@/lib/caminhao/actions", () => ({ trocarMotoristaAction: vi.fn(), criarCaminhaoAction: vi.fn(), enviarFotoCaminhaoAction: vi.fn() }));
vi.mock("@/lib/caminhao/reduzirFoto", () => ({ reduzirFoto: async (f: File) => f }));
vi.mock("@/components/caminhao/CaminhaoFormPanel", () => ({ CaminhaoFormPanel: () => <div /> }));
vi.mock("@/components/ui/FormPanel", () => ({ FormPanel: (p: { children: React.ReactNode }) => <div>{p.children}</div> }));

import { SaidaForm, type SaidaFormProps } from "../SaidaForm";

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o1" };
const CAM = {
  id: "c1", placa: "ABC1D23", capacidade_t: 20, capacidade_m3: 12, ativo: true, empreiteira_id: "e1",
  empreiteira_nome: "Alfa", angulos: ["frontal", "traseira", "lateral"], motorista: { nome: "Zé", whatsapp: "5571999998888" },
};
const props: SaidaFormProps = {
  usinaId: "u1", loteId: "l1", usinaNome: "Usina Teste", traco: "DOS-12",
  obras: [{ id: "o1", nome: "Obra 1", trechos: [{ rodovia: "BR-999", kmInicial: 400, kmFinal: 420 }], logo: { tipo: "texto", texto: "X" }, concessao: "Concessão Exemplo" }],
  termometros: [{ id: "t1", codigo: "EQ-1", descricao: "Termômetro", validade: "2027-01-01" }],
  caminhoes: [CAM], habilitacoes: ["o1:e1"], ultima: null,
  podeCadastrarCaminhao: true, verMotorista: true, empreiteiras: [],
  loteCodigo: "USI01-20261201-001", faixas: [{ obraId: "o1", minC: 155, maxC: 165 }], geradoEm: new Date().toISOString(),
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "t.jpg", { type: "image/jpeg" });

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(AVISO_GPS_CHAVE, "1");
  vi.clearAllMocks();
  h.registrar.mockResolvedValue({ ok: true, id: "s1", codigo: "2345-678X", status: "emitida" });
  h.gps.mockResolvedValue({ ok: true, lat: -12.97, lng: -38.5, precisaoM: 8 });
  h.estampar.mockResolvedValue(new File([new Uint8Array([0xff, 0xd8, 0xff, 9])], "e.jpg", { type: "image/jpeg" }));
  definirContextoRascunho(CTX);
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
});
afterEach(() => definirContextoRascunho(null));

const esperar = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const digitar = async () => {
  fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
  fireEvent.change(screen.getByLabelText(/peso/i), { target: { value: "18,5" } });
  fireEvent.change(screen.getByLabelText(/ticket da balança/i), { target: { value: "TB-77" } });
  await esperar(800);
};

describe("SaidaForm — rascunho automático", () => {
  it("guarda só texto, número e escolha: nunca foto, localização, chave de envio nem código", async () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByTestId("saida-foto"), { target: { files: [jpeg()] } });
    await digitar();
    const v = lerRascunho(CTX, "saida", null)?.valores ?? {};
    expect(v).toMatchObject({ placa: "ABC1D23", peso_t: "18,5", ticket_balanca: "TB-77" });
    expect(Object.keys(v).join(",")).not.toMatch(/foto|gps|saida_id|codigo|lat|lng|motorista/i);
    expect(window.localStorage.getItem(`estrata.rascunho.${CTX.userId}.${CTX.clienteId}.${CTX.obraId}.saida.novo`)).not.toMatch(/caminhao-original|t\.jpg/);
  });

  it("formulário intacto não gera rascunho", async () => {
    render(<SaidaForm {...props} />);
    await esperar(900);
    expect(lerRascunho(CTX, "saida", null)).toBeNull();
  });

  it("remonta: avisa sem preencher; 'Continuar' preenche (inclusive campo não controlado); 'Descartar' apaga", async () => {
    let r = render(<SaidaForm {...props} />);
    await digitar();
    r.unmount();
    r = render(<SaidaForm {...props} />);
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect((screen.getByLabelText(/peso/i) as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByTestId("rascunho-continuar"));
    await waitFor(() => expect((screen.getByLabelText(/peso/i) as HTMLInputElement).value).toBe("18,5"));
    expect((screen.getByLabelText(/placa/i) as HTMLInputElement).value).toBe("ABC1D23");
    expect((screen.getByLabelText(/ticket da balança/i) as HTMLInputElement).value).toBe("TB-77");
    r.unmount();
    render(<SaidaForm {...props} />);
    fireEvent.click(await screen.findByTestId("rascunho-descartar"));
    await waitFor(() => expect(lerRascunho(CTX, "saida", null)).toBeNull());
    expect((screen.getByLabelText(/peso/i) as HTMLInputElement).value).toBe("");
  });

  it("registro gravado com sucesso apaga o rascunho", async () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
    fireEvent.change(screen.getByTestId("saida-foto"), { target: { files: [jpeg()] } });
    fireEvent.change(screen.getByLabelText(/peso/i), { target: { value: "18,5" } });
    fireEvent.change(screen.getByLabelText(/rodovia/i), { target: { value: "BR-999" } });
    fireEvent.change(screen.getByLabelText(/km de destino/i), { target: { value: "412,3" } });
    fireEvent.change(screen.getByLabelText(/sentido/i), { target: { value: "norte" } });
    fireEvent.change(screen.getByLabelText(/faixa/i), { target: { value: "faixa_a" } });
    fireEvent.click(screen.getByRole("button", { name: /capturar caminhão/i }));
    await esperar(800);
    expect(lerRascunho(CTX, "saida", null)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    await waitFor(() => expect(lerRascunho(CTX, "saida", null)).toBeNull());
  });
});
