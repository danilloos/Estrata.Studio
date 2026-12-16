import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";
import { formatDate, hojeLocal } from "@/lib/domain/format";

// Fatia 2 de "a aplicação nasce da descarga": somar a descarga à aplicação aberta com UM toque.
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
const AP1 = "11111111-1111-4111-8111-111111111111";
const AP2 = "11111111-1111-4111-8111-111111111112";
const AP_OUTRO = "11111111-1111-4111-8111-111111111113";
const CARGA = {
  saidaId: "s-1", codigo: "K7M2-Q9T6", status: "emitida", dataHora: "2026-12-01T12:00:00Z", placa: "ABC1D23", pesoT: 18,
  temperaturaSaidaC: 160, lote: "SAI02-20261201-001", usina: "Usina", traco: "DOS-1", obraId: OBRA, obra: "Obra A",
  rodovia: "BR-116", km: 410.05, sentido: "norte", faixa: "faixa_a", outraObra: false, jaDescarregada: false,
  faixaChegada: { min: 145, max: 165 },
};
const aberta = (id: string, criadoPor: string, trecho: string, camada: string | null = null) => ({
  id, trechoId: TRECHO, trecho, motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 18, camada, criadoPor,
});
const PROPS = {
  obraId: OBRA,
  usuarioId: EU,
  trechos: [{ id: TRECHO, rotulo: "BR-116 km 400+000 a 420+000", rodovia: "BR-116", kmInicial: 400, kmFinal: 420 }],
  aplicacoes: [] as ReturnType<typeof aberta>[],
  termometros: [{ id: "33333333-3333-4333-8333-333333333333", codigo: "EQ-1", descricao: "Termômetro 1", validade: "2027-01-01" }],
  marca: { logo: { tipo: "texto" as const, texto: "Concessão" }, concessao: "Concessão" },
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "f.jpg", { type: "image/jpeg" });

async function conferir() {
  h.consultar.mockResolvedValue({ ok: true, carga: CARGA });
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
const dadosEnviados = (i = 0) => JSON.parse(String((h.registrar.mock.calls[i][1] as FormData).get("dados")));
const somar = (nome: RegExp) => screen.getByRole("button", { name: nome });

beforeEach(() => {
  for (const f of [h.consultar, h.registrar, h.enqueue]) f.mockReset();
  h.online = true;
  h.offline = false;
  h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
  Object.assign(URL, { createObjectURL: () => "blob:previa", revokeObjectURL: () => undefined });
});

describe("DescargaForm: somar à aplicação aberta", () => {
  it("sem aplicação aberta: avisa e já oferece abrir uma, com motivo, espessura e trecho do último uso", async () => {
    render(<DescargaForm {...PROPS} ultimoUso={{ trechoId: TRECHO, motivo: "ampliacao_capacidade", espessuraMm: 45 }} />);
    await conferir();
    expect(screen.getByText(/Nenhuma aplicação aberta/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Somar à aplicação aberta/ })).toBeNull();
    expect((screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement).value).toBe("nova");
    expect((screen.getByLabelText(/Trecho da aplicação/) as HTMLSelectElement).value).toBe(TRECHO);
    expect((screen.getByLabelText(/Motivo da aplicação/) as HTMLSelectElement).value).toBe("ampliacao_capacidade");
    expect((screen.getByLabelText(/Espessura/) as HTMLInputElement).value).toBe("45");
  });

  it("com aberta dele: botão grande com trecho e camada; um toque liga a descarga à aplicação", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 410+000", "Binder")]} />);
    await conferir();
    const botao = somar(/Somar à aplicação aberta \(trecho BR-116 km 410\+000, camada Binder\)/);
    expect(botao.className).toMatch(/min-h-\[(56|64)px\]/);
    expect(botao).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/Nenhuma aplicação aberta/)).toBeNull();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-pressed", "true");
    expect(botao).toHaveTextContent(/Somando/);
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    expect(dadosEnviados()).toMatchObject({ aplicacao_id: AP1, aplicacao_nova: null });
  });

  it("sem camada informada, o botão cita só o trecho", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 410+000")]} />);
    await conferir();
    expect(somar(/^Somar à aplicação aberta \(trecho BR-116 km 410\+000\)/)).toBeInTheDocument();
  });

  it("não escolheu a aplicação: não registra e diz o que fazer", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 410+000")]} />);
    await conferir();
    await camposDaDescarga();
    await registrar();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Somar à aplicação aberta|Outra aplicação/);
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("aberta de outro apontador não vira botão; continua na lista de 'Outra aplicação'", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP_OUTRO, OUTRO, "BR-116 km 430+000")]} />);
    await conferir();
    expect(screen.queryByRole("button", { name: /Somar à aplicação aberta/ })).toBeNull();
    expect(screen.getByText(/Nenhuma aplicação aberta/)).toBeInTheDocument();
    const sel = screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toContain(AP_OUTRO);
  });

  it("duas abertas dele: a mais recente no botão grande; a outra numa lista curta abaixo", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 405+000"), aberta(AP2, EU, "BR-116 km 415+000")]} />);
    await conferir();
    expect(somar(/Somar à aplicação aberta \(trecho BR-116 km 415\+000\)/)).toBeInTheDocument();
    const lista = screen.getByRole("list", { name: /Outras aplicações abertas/ });
    fireEvent.click(within(lista).getByRole("button", { name: /Somar à aplicação aberta \(trecho BR-116 km 405\+000\)/ }));
    await camposDaDescarga();
    await registrar();
    await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    expect(dadosEnviados().aplicacao_id).toBe(AP1);
  });

  it("'Outra aplicação' leva ao caminho de abrir (campos da aplicação nova)", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 410+000")]} />);
    await conferir();
    expect(screen.queryByLabelText(/Trecho da aplicação/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Outra aplicação" }));
    expect(screen.getByLabelText(/Trecho da aplicação/)).toBeInTheDocument();
    expect((screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement).value).toBe("nova");
  });

  it("depois de gravar, a próxima descarga já vem somada à mesma aplicação (botão marcado)", async () => {
    render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 410+000")]} />);
    await conferir();
    fireEvent.click(somar(/Somar à aplicação aberta/));
    await camposDaDescarga();
    await registrar();
    fireEvent.click(await screen.findByRole("button", { name: "Nova descarga" }));
    await conferir();
    expect(somar(/aplicação aberta/)).toHaveAttribute("aria-pressed", "true");
  });

  // Fatia 4 (DECISÃO-223): a aplicação aberta de ontem (mesmo mês) também aparece como botão e recebe a descarga de hoje.
  describe("aplicação aberta em outro dia", () => {
    const ontem = hojeLocal(new Date(Date.now() - 24 * 3600 * 1000));
    const deOntem = (id: string, criadoPor: string, trecho: string) => ({ ...aberta(id, criadoPor, trecho), data: ontem, abertaEm: `${ontem}T22:00:00-03:00` });

    it("a de ontem dele vira botão com a data da abertura; um toque soma nela (a data da aplicação não muda)", async () => {
      render(<DescargaForm {...PROPS} aplicacoes={[deOntem(AP1, EU, "BR-116 km 410+000")]} />);
      await conferir();
      const botao = somar(/Somar à aplicação aberta \(trecho BR-116 km 410\+000\)/);
      expect(botao).toHaveTextContent(`Aberta em ${formatDate(ontem)}`);
      fireEvent.click(botao);
      await camposDaDescarga();
      await registrar();
      await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
      expect(dadosEnviados()).toMatchObject({ aplicacao_id: AP1, aplicacao_nova: null });
    });

    it("a de hoje não repete a data no botão", async () => {
      render(<DescargaForm {...PROPS} aplicacoes={[{ ...aberta(AP1, EU, "BR-116 km 410+000"), data: hojeLocal() }]} />);
      await conferir();
      expect(somar(/Somar à aplicação aberta/)).not.toHaveTextContent(/Aberta em/);
    });

    it("a de ontem aparece na lista de escolha com a data (o apontador sabe de que dia é)", async () => {
      render(<DescargaForm {...PROPS} aplicacoes={[deOntem(AP_OUTRO, OUTRO, "BR-116 km 430+000")]} />);
      await conferir();
      const opcao = [...(screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement).options].find((o) => o.value === AP_OUTRO);
      expect(opcao?.textContent).toContain(formatDate(ontem));
    });
  });

  describe("sem internet", () => {
    beforeEach(() => {
      h.online = false;
      h.offline = true;
      h.enqueue.mockResolvedValue(true);
    });

    it("fatia 4, sem internet: somar na aplicação de ontem que o aparelho já conhece enfileira só o id; o servidor decide o dia pela hora da descarga", async () => {
      const ontem = hojeLocal(new Date(Date.now() - 24 * 3600 * 1000));
      render(<DescargaForm {...PROPS} aplicacoes={[{ ...aberta(AP1, EU, "BR-116 km 410+000"), data: ontem, abertaEm: `${ontem}T22:00:00-03:00` }]} />);
      fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
      });
      fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
      fireEvent.click(somar(/Somar à aplicação aberta/));
      await camposDaDescarga();
      await registrar();
      await waitFor(() => expect(h.enqueue).toHaveBeenCalledTimes(1));
      const dados = h.enqueue.mock.calls[0][0].payload.dados;
      expect(dados).toMatchObject({ aplicacao_id: AP1, aplicacao_nova: null });
      expect(Number.isNaN(Date.parse(dados.data_hora))).toBe(false);
      expect(h.registrar).not.toHaveBeenCalled();
    });
    const lerSemRede = async () => {
      fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
      });
      fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
    };

    it("com a lista que o aparelho já conhece: um toque soma e a fila leva só o id (sem dados de criação)", async () => {
      render(<DescargaForm {...PROPS} aplicacoes={[aberta(AP1, EU, "BR-116 km 410+000")]} />);
      await lerSemRede();
      fireEvent.click(somar(/Somar à aplicação aberta/));
      await camposDaDescarga();
      await registrar();
      await waitFor(() => expect(h.enqueue).toHaveBeenCalledTimes(1));
      const dados = h.enqueue.mock.calls[0][0].payload.dados;
      expect(h.enqueue.mock.calls[0][0].kind).toBe("descarga_create");
      expect(dados).toMatchObject({ aplicacao_id: AP1, aplicacao_nova: null });
      expect(h.registrar).not.toHaveBeenCalled();
    });

    it("aplicação aberta neste mesmo celular, sem internet: a próxima descarga soma com um toque e leva os dados de criação", async () => {
      render(<DescargaForm {...PROPS} ultimoUso={{ trechoId: TRECHO, motivo: "ampliacao_capacidade", espessuraMm: 45 }} />);
      await lerSemRede();
      await camposDaDescarga();
      await registrar();
      await waitFor(() => expect(h.enqueue).toHaveBeenCalledTimes(1));
      const primeira = h.enqueue.mock.calls[0][0].payload.dados;
      expect(primeira.aplicacao_nova).toMatchObject({ trecho_id: TRECHO, motivo: "ampliacao_capacidade", espessura_mm: "45" });

      fireEvent.click(await screen.findByRole("button", { name: "Nova descarga" }));
      await lerSemRede();
      const botao = somar(/Somar à aplicação aberta \(trecho BR-116 km 400\+000 a 420\+000\)/);
      fireEvent.click(botao);
      await camposDaDescarga();
      await registrar();
      await waitFor(() => expect(h.enqueue).toHaveBeenCalledTimes(2));
      const segunda = h.enqueue.mock.calls[1][0].payload.dados;
      expect(segunda.aplicacao_id).toBe(primeira.aplicacao_id);
      expect(segunda.aplicacao_nova).toMatchObject({ trecho_id: TRECHO, motivo: "ampliacao_capacidade" });
    });
  });
});
