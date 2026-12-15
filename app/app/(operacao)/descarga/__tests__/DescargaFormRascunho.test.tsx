/** Rascunho automático da descarga: o alvo é a carga (código) lida. Rascunho ≠ fila offline. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { gravarRascunho, lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ consultar: vi.fn(), registrar: vi.fn(), enqueue: vi.fn(), online: true, offline: false }));
vi.mock("@/lib/descarga/actions", () => ({ consultarCargaAction: h.consultar, registrarDescargaAction: h.registrar }));
vi.mock("@/lib/offline/useOnline", () => ({ useOnline: () => h.online }));
vi.mock("@/lib/offline/submit", () => ({
  enqueueOfflineOp: h.enqueue,
  isOffline: () => h.offline,
  isNetworkError: (e: unknown) => e instanceof TypeError,
}));
vi.mock("@/lib/carga/gps", async (orig) => ({
  ...(await orig<typeof import("@/lib/carga/gps")>()),
  lerLocalizacao: async () => ({ ok: true, lat: -12.5, lng: -38.5, precisaoM: 5, lidoEm: Date.now() }),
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

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const OBRA = "22222222-2222-4222-8222-222222222222";
const TERM = "33333333-3333-4333-8333-333333333333";
const TRECHO = "55555555-5555-4555-8555-555555555555";
const COD = "K7M2-Q9T6";
const CARGA = {
  saidaId: "s-1", codigo: COD, status: "emitida", dataHora: "2026-12-01T12:00:00Z", placa: "ABC1D23", pesoT: 18, temperaturaSaidaC: 160,
  lote: "SAI02-20261201-001", usina: "Usina", traco: "DOS-1", obraId: OBRA, obra: "Obra A", rodovia: "BR-116", km: 410.05, sentido: "norte",
  faixa: "faixa_a", outraObra: false, jaDescarregada: false, faixaChegada: { min: 145, max: 165 },
};
const PROPS = {
  obraId: OBRA,
  trechos: [{ id: TRECHO, rotulo: "BR-116 km 400+000 a 420+000", rodovia: "BR-116", kmInicial: 400, kmFinal: 420 }],
  aplicacoes: [],
  termometros: [{ id: TERM, codigo: "EQ-1", descricao: "Termômetro 1", validade: "2027-01-01" }],
  marca: { logo: { tipo: "texto" as const, texto: "Concessão" }, concessao: "Concessão" },
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "f.jpg", { type: "image/jpeg" });

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(AVISO_GPS_CHAVE, "1");
  definirContextoRascunho(CTX);
  for (const f of [h.consultar, h.registrar, h.enqueue]) f.mockReset();
  h.online = true;
  h.offline = false;
  Object.assign(URL, { createObjectURL: () => "blob:previa", revokeObjectURL: () => undefined });
});
afterEach(() => definirContextoRascunho(null));

async function conferir(codigo = COD) {
  h.consultar.mockResolvedValue({ ok: true, carga: { ...CARGA, codigo } });
  fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: codigo } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
  });
}
const rascunho = (codigo = COD) => lerRascunho(CTX, "descarga", codigo);
const esperarGravar = (codigo = COD) => waitFor(() => expect(rascunho(codigo)).not.toBeNull(), { timeout: 3000 });
const digitarTemp = (v: string) => fireEvent.change(screen.getByLabelText(/Temperatura na chegada/), { target: { value: v } });

async function fotografar() {
  fireEvent.change(screen.getByLabelText(/Termômetro/), { target: { value: TERM } });
  fireEvent.change(screen.getByTestId("descarga-foto-termometro"), { target: { files: [jpeg()] } });
  await act(async () => {
    fireEvent.change(screen.getByTestId("camera-caminhao-sistema"), { target: { files: [jpeg()] } });
  });
  fireEvent.change(screen.getByLabelText(/^Aplicação do dia/), { target: { value: "nova" } });
  fireEvent.change(screen.getByLabelText(/Trecho da aplicação/), { target: { value: TRECHO } });
  fireEvent.change(screen.getByLabelText(/Motivo da aplicação/), { target: { value: "manutencao_corretiva" } });
  fireEvent.change(screen.getByLabelText(/Espessura/), { target: { value: "50" } });
}

describe("DescargaForm — rascunho automático", () => {
  it("só ler o código e abrir o formulário não gera rascunho", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await new Promise((r) => setTimeout(r, 900));
    expect(window.localStorage.getItem(AVISO_GPS_CHAVE)).toBe("1");
    expect(rascunho()).toBeNull();
  });

  it("guarda o digitado no alvo da carga e mostra o indicador", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir();
    digitarTemp("152,5");
    await esperarGravar();
    expect(rascunho()?.valores).toMatchObject({ temperatura_c: "152,5", rodovia: "BR-116" });
    expect(await screen.findByTestId("rascunho-indicador")).toHaveTextContent(/Rascunho salvo neste aparelho às \d{2}:\d{2}/);
  });

  it("NUNCA guarda foto, arquivo, localização nem a placa", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await fotografar();
    digitarTemp("152");
    await esperarGravar();
    const bruto = JSON.stringify(rascunho());
    expect(bruto).not.toMatch(/foto|\.jpg|blob|file|gps|lat|lng|precisao|localiza|ABC1D23|senha/i);
    expect(Object.keys(rascunho()!.valores).sort()).toEqual(expect.arrayContaining(["aplicacao_id", "nova", "termometro_id", "temperatura_c"]));
  });

  it("ler a mesma carga de novo com rascunho válido avisa antes de preencher", async () => {
    gravarRascunho(CTX, "descarga", COD, { temperatura_c: "151", termometro_id: TERM }, Date.now() - 3600_000);
    render(<DescargaForm {...PROPS} />);
    await conferir();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(/Você tem um rascunho deste formulário, de \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}\. Continuar de onde parou\?/);
    expect((screen.getByLabelText(/Temperatura na chegada/) as HTMLInputElement).value).toBe("");
  });

  it("rascunho de OUTRA carga não aparece", async () => {
    gravarRascunho(CTX, "descarga", "AAAA-AAAA", { temperatura_c: "151" });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
  });

  it("'Continuar rascunho' preenche; opção que sumiu (termômetro) é ignorada; a validação segue valendo", async () => {
    gravarRascunho(CTX, "descarga", COD, { temperatura_c: "151", termometro_id: "sumiu", km: "412,000", justificativa_km: "motivo", aplicacao_id: "nova", nova: { trecho_id: TRECHO, motivo: "manutencao_corretiva", espessura_mm: "40" } });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    fireEvent.click(await screen.findByRole("button", { name: "Continuar rascunho" }));
    expect((screen.getByLabelText(/Temperatura na chegada/) as HTMLInputElement).value).toBe("151");
    expect((screen.getByLabelText(/^Km/) as HTMLInputElement).value).toBe("412,000");
    expect((screen.getByLabelText(/Termômetro/) as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement).value).toBe("nova");
    expect((screen.getByLabelText(/Espessura/) as HTMLInputElement).value).toBe("40");
    // sem fotos o registro continua barrado, como sempre
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/foto/i);
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("'Descartar rascunho' e esperar o atraso do salvamento: nenhuma chave de rascunho nasce (controle da regra geral)", async () => {
    gravarRascunho(CTX, "descarga", COD, { temperatura_c: "151" });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    fireEvent.click(await screen.findByRole("button", { name: "Descartar rascunho" }));
    await new Promise((r) => setTimeout(r, 1500));
    expect(rascunho()).toBeNull();
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith("estrata.rascunho."))).toEqual([]);
  });

  it("'Descartar rascunho' apaga", async () => {
    gravarRascunho(CTX, "descarga", COD, { temperatura_c: "151" });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    fireEvent.click(await screen.findByRole("button", { name: "Descartar rascunho" }));
    expect(rascunho()).toBeNull();
    expect((screen.getByLabelText(/Temperatura na chegada/) as HTMLInputElement).value).toBe("");
  });

  it("registrar online com sucesso apaga o rascunho", async () => {
    h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: COD, status: "registrada", localizacao: "conforme", conferencia: [] });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await fotografar();
    digitarTemp("152");
    await esperarGravar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await screen.findByTestId("descarga-resultado");
    expect(rascunho()).toBeNull();
  });

  it("recusa do servidor mantém o rascunho", async () => {
    h.registrar.mockResolvedValue({ ok: false, error: "Falhou." });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await fotografar();
    digitarTemp("152");
    await esperarGravar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    expect(rascunho()).not.toBeNull();
  });

  it("enfileirar offline com sucesso apaga o rascunho (a fila guarda a descarga, sem cópia dupla)", async () => {
    h.offline = true;
    h.enqueue.mockResolvedValue(true);
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await fotografar();
    digitarTemp("152");
    await esperarGravar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await screen.findByTestId("descarga-resultado");
    expect(h.enqueue).toHaveBeenCalledTimes(1);
    expect(rascunho()).toBeNull();
  });

  it("falha ao enfileirar (sem espaço) mantém o rascunho", async () => {
    h.offline = true;
    h.enqueue.mockResolvedValue(false);
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await fotografar();
    digitarTemp("152");
    await esperarGravar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await waitFor(() => expect(h.enqueue).toHaveBeenCalled());
    expect(rascunho()).not.toBeNull();
  });

  it("'Cancelar' com algo digitado pergunta; 'Continuar preenchendo' mantém; 'Descartar' apaga e volta à leitura do código", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir();
    digitarTemp("152");
    await esperarGravar();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(await screen.findByText("Descartar o que você digitou?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar preenchendo" }));
    expect((screen.getByLabelText(/Temperatura na chegada/) as HTMLInputElement).value).toBe("152");
    expect(rascunho()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }));
    expect(rascunho()).toBeNull();
    expect(screen.queryByLabelText(/Temperatura na chegada/)).not.toBeInTheDocument();
  });

  it("'Cancelar' sem nada digitado só volta, sem perguntar", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("Descartar o que você digitou?")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Temperatura na chegada/)).not.toBeInTheDocument();
  });

  it("sem contexto: funciona normal, sem rascunho", async () => {
    definirContextoRascunho(null);
    render(<DescargaForm {...PROPS} />);
    await conferir();
    digitarTemp("152");
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByTestId("rascunho-indicador")).not.toBeInTheDocument();
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith("estrata.rascunho."))).toEqual([]);
  });
});
