import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { hojeLocal } from "@/lib/domain/format";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";

// T-259: o aparelho já viu o aviso de localização (senão a janela espera o "Entendi" antes do GPS).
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
const CARGA = {
  saidaId: "s-1", codigo: "K7M2-Q9T6", status: "emitida", dataHora: "2026-12-01T12:00:00Z", placa: "ABC1D23", pesoT: 18,
  temperaturaSaidaC: 160, lote: "SAI02-20261201-001", usina: "Usina", traco: "DOS-1", obraId: OBRA, obra: "Obra A",
  rodovia: "BR-116", km: 410.05, sentido: "norte", faixa: "faixa_a", outraObra: false, jaDescarregada: false,
  faixaChegada: { min: 145, max: 165 },
};
const PROPS = {
  obraId: OBRA,
  trechos: [{ id: "55555555-5555-4555-8555-555555555555", rotulo: "BR-116 km 400+000 a 420+000", rodovia: "BR-116", kmInicial: 400, kmFinal: 420 }],
  aplicacoes: [],
  termometros: [{ id: "33333333-3333-4333-8333-333333333333", codigo: "EQ-1", descricao: "Termômetro 1", validade: "2027-01-01" }],
  marca: { logo: { tipo: "texto" as const, texto: "Concessão" }, concessao: "Concessão" },
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "f.jpg", { type: "image/jpeg" });

async function conferir(carga: unknown = CARGA) {
  h.consultar.mockResolvedValue({ ok: true, carga });
  fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
  });
}

async function preencherEFotografar() {
  fireEvent.change(screen.getByLabelText(/Temperatura na chegada/), { target: { value: "150" } });
  fireEvent.change(screen.getByLabelText(/Termômetro/), { target: { value: PROPS.termometros[0].id } });
  fireEvent.change(screen.getByTestId("descarga-foto-termometro"), { target: { files: [jpeg()] } });
  await act(async () => {
    fireEvent.change(screen.getByTestId("camera-caminhao-sistema"), { target: { files: [jpeg()] } });
  });
  fireEvent.change(screen.getByLabelText(/^Aplicação do dia/), { target: { value: "nova" } });
  fireEvent.change(screen.getByLabelText(/Trecho da aplicação/), { target: { value: PROPS.trechos[0].id } });
  fireEvent.change(screen.getByLabelText(/Motivo da aplicação/), { target: { value: "manutencao_corretiva" } });
  fireEvent.change(screen.getByLabelText(/Espessura/), { target: { value: "50" } });
}

beforeEach(() => {
  for (const f of [h.consultar, h.registrar, h.enqueue]) f.mockReset();
  h.online = true;
  h.offline = false;
  // jsdom não tem URL.createObjectURL (prévia da foto).
  Object.assign(URL, { createObjectURL: () => "blob:previa", revokeObjectURL: () => undefined });
});

describe("DescargaForm", () => {
  it("carga retida: mostra o motivo e não deixa registrar", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir({ ...CARGA, status: "retida" });
    expect(screen.getByRole("alert")).toHaveTextContent(/retida/i);
    expect(screen.queryByRole("button", { name: "Registrar descarga" })).toBeNull();
  });

  it("carga já descarregada também bloqueia", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir({ ...CARGA, jaDescarregada: true });
    expect(screen.getByRole("alert")).toHaveTextContent(/já descarregada/i);
    expect(screen.queryByRole("button", { name: "Registrar descarga" })).toBeNull();
  });

  it("carga de outra obra: aviso + justificativa; km sugerido do ticket", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir({ ...CARGA, outraObra: true, obra: "Obra B" });
    expect(screen.getByLabelText(/Justificativa \(carga de outra obra\)/)).toBeInTheDocument();
    expect((screen.getByLabelText(/^Km/) as HTMLInputElement).value).toBe("410,050");
  });

  it("temperatura fora da faixa da chegada avisa 'recusada na pista'", async () => {
    render(<DescargaForm {...PROPS} />);
    await conferir();
    fireEvent.change(screen.getByLabelText(/Temperatura na chegada/), { target: { value: "120" } });
    expect(screen.getByTestId("descarga-aviso-temperatura")).toHaveTextContent(/recusada na pista/i);
  });

  it("online: manda os dados em JSON (aplicação nova com id do celular), as 2 fotos e o GPS", async () => {
    h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await preencherEFotografar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    const fd = h.registrar.mock.calls[0][1] as FormData;
    const dados = JSON.parse(String(fd.get("dados")));
    expect(dados).toMatchObject({
      obra_id: OBRA, codigo: "K7M2-Q9T6", rodovia: "BR-116", faixa: "faixa_a", temperatura_c: "150",
      aplicacao_nova: { trecho_id: PROPS.trechos[0].id, motivo: "manutencao_corretiva", espessura_mm: "50" },
    });
    expect(dados.aplicacao_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(fd.get("foto_termometro")).toBeInstanceOf(File);
    expect(fd.get("foto_descarga")).toBeInstanceOf(File);
    expect(JSON.parse(String(fd.get("gps")))).toMatchObject({ lat: -12, lng: -38, precisaoM: 5 });
    expect(await screen.findByTestId("descarga-resultado")).toHaveTextContent(/registrada/i);
  });

  describe("T-272 F8: período de medição da aplicação nova", () => {
    // Mês de Brasília, como no formulário: em UTC o teste falha na última noite do mês.
    const mes = hojeLocal().slice(0, 7);
    const P1 = { id: "66666666-6666-4666-8666-666666666661", mes_referencia: `${mes}-01`, numero: 1, status: "aberto" };
    const P2 = { id: "66666666-6666-4666-8666-666666666662", mes_referencia: `${mes}-01`, numero: 2, status: "aberto" };
    const OUTRO = { id: "66666666-6666-4666-8666-666666666663", mes_referencia: "2000-01-01", numero: 1, status: "aberto" };

    it("mês com 2+ candidatos: seletor obrigatório só quando a aplicação é nova", async () => {
      // Fatia 2: sem aplicação aberta dele o formulário já nasce em "nova"; para provar "só quando nova", ele tem uma aberta.
      const aberta = { id: "44444444-4444-4444-8444-444444444444", trechoId: PROPS.trechos[0].id, trecho: "BR-116 km 410+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 18, criadoPor: "u-1" };
      render(<DescargaForm {...PROPS} aplicacoes={[aberta]} usuarioId="u-1" periodos={[P1, P2, OUTRO]} />);
      await conferir();
      expect(screen.queryByLabelText(/^Período/)).toBeNull();
      fireEvent.change(screen.getByLabelText(/^Aplicação do dia/), { target: { value: "nova" } });
      const sel = screen.getByLabelText(/^Período/) as HTMLSelectElement;
      expect([...sel.options].filter((o) => o.value).map((o) => o.value)).toEqual([P1.id, P2.id]);
    });

    it("sem escolher o período não registra; escolhido vai em aplicacao_nova.periodo_medicao_id", async () => {
      h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
      render(<DescargaForm {...PROPS} periodos={[P1, P2]} />);
      await conferir();
      await preencherEFotografar();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      expect(screen.getByRole("alert")).toHaveTextContent(/escolha o período/i);
      expect(h.registrar).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText(/^Período/), { target: { value: P2.id } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      await waitFor(() => expect(h.registrar).toHaveBeenCalled());
      const dados = JSON.parse(String((h.registrar.mock.calls[0][1] as FormData).get("dados")));
      expect(dados.aplicacao_nova).toMatchObject({ periodo_medicao_id: P2.id });
    });

    it("mês com 1 período (ou nenhum): sem seletor e registra sem exigir escolha", async () => {
      h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
      render(<DescargaForm {...PROPS} periodos={[P1]} />);
      await conferir();
      await preencherEFotografar();
      expect(screen.queryByLabelText(/^Período/)).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    });
  });

  it("sem internet: não consulta; registra na fila do celular", async () => {
    h.online = false;
    h.offline = true;
    h.enqueue.mockResolvedValue(true);
    render(<DescargaForm {...PROPS} />);
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
    });
    expect(h.consultar).not.toHaveBeenCalled();
    expect(screen.getByText(/sem internet/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Rodovia/), { target: { value: "BR-116" } });
    fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
    await preencherEFotografar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await waitFor(() => expect(h.enqueue).toHaveBeenCalled());
    const op = h.enqueue.mock.calls[0][0];
    expect(op.kind).toBe("descarga_create");
    expect(op.payload.dados).toMatchObject({ codigo: "K7M2-Q9T6", gps: { lat: -12 } });
    expect(h.registrar).not.toHaveBeenCalled();
    expect(await screen.findByTestId("descarga-resultado")).toHaveTextContent(/guardada no celular/i);
  });

  it("6c: depois de gravar com 'Nova aplicação', a próxima descarga já vem na aplicação criada (uma opção só)", async () => {
    h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
    render(<DescargaForm {...PROPS} />);
    await conferir();
    await preencherEFotografar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    const criada = JSON.parse(String((h.registrar.mock.calls[0][1] as FormData).get("dados"))).aplicacao_id;
    fireEvent.click(await screen.findByRole("button", { name: "Nova descarga" }));
    await conferir();
    const sel = screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement;
    expect(sel.value).toBe(criada);
    expect([...sel.options].filter((o) => o.value === criada)).toHaveLength(1);
  });

  it("6c: a fila do celular falhou (sem espaço): não lembra a aplicação nova", async () => {
    h.online = false;
    h.offline = true;
    h.enqueue.mockResolvedValue(false);
    render(<DescargaForm {...PROPS} />);
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
    });
    fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
    await preencherEFotografar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    expect(await screen.findByText(/sem espaço no celular/i)).toBeInTheDocument();
    const sel = screen.getByLabelText(/^Aplicação do dia/) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).not.toContainEqual(expect.stringMatching(/Nova de hoje/));
  });

  it("6c (DECISÃO-92): online com carga ainda não sincronizada → registra como pendente (fila), não limpa o código", async () => {
    h.enqueue.mockResolvedValue(true);
    render(<DescargaForm {...PROPS} />);
    h.consultar.mockResolvedValue({ ok: false, naoEncontrada: true, error: "A carga ainda não chegou ao servidor." });
    fireEvent.change(screen.getByLabelText(/Código da carga/), { target: { value: "K7M2-Q9T6" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Conferir carga" }));
    });
    expect(screen.getByText(/ainda não chegou ao servidor/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
    await preencherEFotografar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
    });
    await waitFor(() => expect(h.enqueue).toHaveBeenCalled());
    expect(h.enqueue.mock.calls[0][0].payload.dados.codigo).toBe("K7M2-Q9T6");
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("6c: data e hora do mesmo instante — hora não editada = instante de gravar; 23:58 digitado às 00:02 = ontem", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T03:02:00Z"));
    try {
      h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
      render(<DescargaForm {...PROPS} />);
      await conferir();
      expect((screen.getByLabelText(/Hora da descarga/) as HTMLInputElement).value).toBe("00:02");
      await preencherEFotografar();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
      expect(JSON.parse(String((h.registrar.mock.calls[0][1] as FormData).get("dados"))).data_hora).toBe("2026-12-02T03:02:00.000Z");
      fireEvent.click(await screen.findByRole("button", { name: "Nova descarga" }));
      await conferir();
      fireEvent.change(screen.getByLabelText(/Hora da descarga/), { target: { value: "23:58" } });
      await preencherEFotografar();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(2));
      expect(JSON.parse(String((h.registrar.mock.calls[1][1] as FormData).get("dados"))).data_hora).toBe("2026-12-01T23:58:00-03:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hora à frente do relógio: recusa, mostra a mensagem no campo, foca a hora e não grava", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T16:00:00Z")); // 13:00 em Brasília
    try {
      h.registrar.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "registrada", localizacao: "conforme", conferencia: [] });
      render(<DescargaForm {...PROPS} />);
      await conferir();
      fireEvent.change(screen.getByLabelText(/Hora da descarga/), { target: { value: "14:30" } });
      await preencherEFotografar();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByText("A hora da descarga está no futuro. Corrija a hora.")).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByLabelText(/Hora da descarga/));
      expect(h.registrar).not.toHaveBeenCalled();
      // hora corrigida: a mensagem some e grava
      fireEvent.change(screen.getByLabelText(/Hora da descarga/), { target: { value: "12:30" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      expect(screen.queryByText("A hora da descarga está no futuro. Corrija a hora.")).toBeNull();
      await waitFor(() => expect(h.registrar).toHaveBeenCalledTimes(1));
    } finally {
      vi.useRealTimers();
    }
  });

  it("sem internet, hora no futuro também é recusada no aparelho e nada entra na fila", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T16:00:00Z"));
    h.online = false;
    h.offline = true;
    h.enqueue.mockResolvedValue(true);
    try {
      render(<DescargaForm {...PROPS} />);
      await conferir();
      fireEvent.change(screen.getByLabelText(/^Rodovia/), { target: { value: "BR-116" } });
      fireEvent.change(screen.getByLabelText(/^Km/), { target: { value: "410,05" } });
      fireEvent.change(screen.getByLabelText(/Hora da descarga/), { target: { value: "14:30" } });
      await preencherEFotografar();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Registrar descarga" }));
      });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByText("A hora da descarga está no futuro. Corrija a hora.")).toBeTruthy();
      expect(h.enqueue).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("nenhum <form> dentro de <form> e alvos ≥ 44 px no botão de registrar", async () => {
    const { container } = render(<DescargaForm {...PROPS} />);
    await conferir();
    expect(container.querySelectorAll("form form")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Registrar descarga" }).className).toMatch(/min-h-\[(44|48|56)px\]/);
  });
});
