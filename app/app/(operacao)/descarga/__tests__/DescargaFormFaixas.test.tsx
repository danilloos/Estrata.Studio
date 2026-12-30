import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";

// Fatia 3 de "a aplicação nasce da descarga": faixas da aplicação, candidata por faixa e aviso de sobreposição.
beforeEach(() => window.localStorage.setItem(AVISO_GPS_CHAVE, "1"));

const h = vi.hoisted(() => ({
  consultar: vi.fn(),
  registrar: vi.fn(),
  enqueue: vi.fn(),
  online: true,
  offline: false,
}));
vi.mock("@/lib/descarga/actions", () => ({ consultarCargaAction: h.consultar, registrarDescargaAction: h.registrar }));
vi.mock("@/lib/offline/useOnline", () => ({ useOnline: () => h.online }));
vi.mock("@/lib/offline/submit", () => ({
  enqueueOfflineOp: h.enqueue,
  isOffline: () => h.offline,
  isNetworkError: (e: unknown) => e instanceof TypeError,
}));
vi.mock("@/lib/carga/gps", async (orig) => ({
  ...(await orig<typeof import("@/lib/carga/gps")>()),
  lerLocalizacao: async () => ({ ok: true, lat: -12, lng: -38, precisaoM: 5, lidoEm: Date.now() }),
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

const OBRA = "22222222-2222-4222-8222-222222222222";
const EU = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OUTRO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TRECHO = "55555555-5555-4555-8555-555555555555";
const AP_F1 = "11111111-1111-4111-8111-111111111111";
const AP_F2 = "11111111-1111-4111-8111-111111111112";
const AP_OUTRO = "11111111-1111-4111-8111-111111111113";
const carga = (faixa: string) => ({
  saidaId: "s-1", codigo: "K7M2-Q9T6", status: "emitida", dataHora: "2026-12-01T12:00:00Z", placa: "ABC1D23", pesoT: 18,
  temperaturaSaidaC: 160, lote: "SAI02-20261201-001", usina: "Usina", traco: "DOS-1", obraId: OBRA, obra: "Obra A",
  rodovia: "BR-999", km: 410.05, sentido: "norte", faixa, outraObra: false, jaDescarregada: false,
  faixaChegada: { min: 145, max: 165 },
});
const aberta = (id: string, criadoPor: string, faixas: string[]) => ({
  id, trechoId: TRECHO, trecho: "BR-999 km 410+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 18,
  camada: null, criadoPor, faixas,
});
const PROPS = {
  obraId: OBRA,
  usuarioId: EU,
  trechos: [{ id: TRECHO, rotulo: "BR-999 km 400+000 a 420+000", rodovia: "BR-999", kmInicial: 400, kmFinal: 420 }],
  aplicacoes: [] as ReturnType<typeof aberta>[],
  termometros: [{ id: "33333333-3333-4333-8333-333333333333", codigo: "EQ-1", descricao: "Termômetro 1", validade: "2027-01-01" }],
  marca: { logo: { tipo: "texto" as const, texto: "Concessão" }, concessao: "Concessão" },
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "f.jpg", { type: "image/jpeg" });

async function conferir(faixa = "faixa_1") {
  h.consultar.mockResolvedValue({ ok: true, carga: carga(faixa) });
  fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
  });
}
async function camposDaDescarga() {
  fireEvent.change(screen.getByLabelText(/Temperatura na chegada/), { target: { value: "150" } });
  fireEvent.change(screen.getByLabelText(/Termômetro/), { target: { value: PROPS.termometros[0].id } });
  fireEvent.change(screen.getByTestId("descarga-foto-termometro"), { target: { files: [jpeg()] } });
  await act(async () => {
    fireEvent.change(screen.getByTestId("camera-caminhao-sistema"), { target: { files: [jpeg()] } });
  });
}
const registrar = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" })); });
const dadosEnviados = () => JSON.parse(String((h.registrar.mock.calls[0][1] as FormData).get("dados")));
const somar = (nome: RegExp) => screen.getByRole("button", { name: nome });

beforeEach(() => {
  for (const f of [h.consultar, h.registrar, h.enqueue]) f.mockReset();
  h.online = true;
  h.offline = false;
  h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
  Object.assign(URL, { createObjectURL: () => "blob:previa", revokeObjectURL: () => undefined });
});

describe("DescargaForm: faixas da aplicação (fatia 3)", () => {
  it("duas faixas em paralelo: a descarga da Faixa 2 só vê a aplicação da Faixa 2", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_F1, EU, ["faixa_1"]), aberta(AP_F2, EU, ["faixa_2"])]} />);
    await conferir("faixa_2");
    const botao = somar(/Somar à aplicação aberta/);
    expect(botao).toHaveTextContent(/Faixa 2/);
    expect(screen.queryByRole("list", { name: /Outras aplicações abertas/ })).toBeNull();
    fireEvent.click(botao);
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    expect(dadosEnviados()).toMatchObject({ aplicacao_id: AP_F2, aplicacao_nova: null });
  });

  it("passada larga: a aplicação com 2 faixas recebe a descarga de qualquer uma delas", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_F1, EU, ["faixa_1", "faixa_2"])]} />);
    await conferir("faixa_2");
    fireEvent.click(somar(/Somar à aplicação aberta/));
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    expect(dadosEnviados().aplicacao_id).toBe(AP_F1);
  });

  it("sem candidata na faixa da descarga: não há botão de somar e a aplicação nova já vem aberta", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_F1, EU, ["faixa_1"])]} />);
    await conferir("faixa_3");
    expect(screen.queryByRole("button", { name: /Somar à aplicação aberta/ })).toBeNull();
    expect(screen.getByText(/Nenhuma aplicação sua aberta na Faixa 3/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Trecho da aplicação/)).toBeInTheDocument();
  });

  it("várias candidatas na mesma faixa: a primeira no botão grande, as outras na lista curta", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_F1, EU, ["faixa_1"]), aberta(AP_F2, EU, ["faixa_1", "faixa_2"])]} />);
    await conferir("faixa_1");
    expect(screen.getAllByRole("button", { name: /Somar à aplicação aberta/ })).toHaveLength(2);
    expect(within(screen.getByRole("list", { name: /Outras aplicações abertas/ })).getAllByRole("button")).toHaveLength(1);
  });

  it("aplicação nova: a faixa da descarga vem marcada e travada; marcar outra envia as duas em aplicacao_nova.faixas", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir("faixa_1");
    const grupo = within(screen.getByTestId("descarga-ap-faixas"));
    await waitFor(() => expect(grupo.getByRole("checkbox", { name: "Faixa 2" })).not.toBeDisabled());
    expect(grupo.getByRole("checkbox", { name: "Faixa 1" })).toBeChecked();
    expect(grupo.getByRole("checkbox", { name: "Faixa 1" })).toBeDisabled();
    fireEvent.click(grupo.getByRole("checkbox", { name: "Faixa 2" }));
    expect(grupo.getByRole("checkbox", { name: "Faixa 2" })).toBeChecked();
    fireEvent.change(screen.getByLabelText(/Trecho da aplicação/), { target: { value: TRECHO } });
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    expect(dadosEnviados().aplicacao_nova.faixas).toEqual(["faixa_1", "faixa_2"]);
  });

  it("aplicação nova sem marcar outra faixa: envia só a faixa da descarga", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir("faixa_3");
    fireEvent.change(screen.getByLabelText(/Trecho da aplicação/), { target: { value: TRECHO } });
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    expect(dadosEnviados().aplicacao_nova.faixas).toEqual(["faixa_3"]);
  });

  it("caixas de faixa têm alvo de toque de 44 px e esperam a hidratação (useHidratado)", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir("faixa_1");
    const caixa = within(screen.getByTestId("descarga-ap-faixas")).getByRole("checkbox", { name: "Faixa 2" });
    const rotulo = caixa.closest("label")!;
    expect(rotulo.className).toMatch(/min-h-\[44px\]/);
    expect(rotulo.className).toMatch(/min-w-\[44px\]/);
    await waitFor(() => expect(caixa).not.toBeDisabled());
  });

  describe("aviso de sobreposição", () => {
    it("outro apontador com aberta no mesmo trecho e faixa em comum: avisa, mas deixa registrar", async () => {
      render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_OUTRO, OUTRO, ["faixa_1"])]} />);
      await conferir("faixa_1");
      fireEvent.change(screen.getByLabelText(/Trecho da aplicação/), { target: { value: TRECHO } });
      expect(screen.getByTestId("descarga-aviso-sobreposicao")).toHaveTextContent(/outro apontador.*Faixa 1/);
      await camposDaDescarga();
      await registrar();
      await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    });

    it("faixas diferentes: sem aviso", async () => {
      render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_OUTRO, OUTRO, ["faixa_2"])]} />);
      await conferir("faixa_1");
      fireEvent.change(screen.getByLabelText(/Trecho da aplicação/), { target: { value: TRECHO } });
      expect(screen.queryByTestId("descarga-aviso-sobreposicao")).toBeNull();
    });
  });

  it("sem internet: a aplicação nova entra na fila com as faixas", async () => {
    h.online = false;
    h.offline = true;
    h.enqueue.mockResolvedValue(true);
    render(<DescargaForm {...PROPS} ultimoUso={{ trechoId: TRECHO, motivo: "ampliacao_capacidade", espessuraMm: 45 }} />);
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
    });
    fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.enqueue).toHaveBeenCalledTimes(1));
    expect(h.enqueue.mock.calls[0][0].payload.dados.aplicacao_nova.faixas).toEqual(["faixa_1"]);
  });
});
