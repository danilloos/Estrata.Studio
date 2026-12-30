import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";

// T-259: o aparelho já viu o aviso de localização (senão a janela espera o "Entendi" antes do GPS).
beforeEach(() => window.localStorage.setItem(AVISO_GPS_CHAVE, "1"));

const h = vi.hoisted(() => ({ registrar: vi.fn(), push: vi.fn(), refresh: vi.fn(), gps: vi.fn(), estampar: vi.fn(), enfileirar: vi.fn() }));
vi.mock("@/lib/offline/submit", async (orig) => ({ ...(await orig<typeof import("@/lib/offline/submit")>()), enqueueOfflineOp: h.enfileirar }));
vi.mock("@/components/carga/TicketOffline", () => ({
  TicketOffline: (p: { payload: { ticket: { codigo: string } } }) => <div data-testid="ticket-offline">{p.payload.ticket.codigo}</div>,
}));
vi.mock("@/lib/carga/gps", async (orig) => ({ ...(await orig<typeof import("@/lib/carga/gps")>()), lerLocalizacao: h.gps }));
vi.mock("@/components/carga/estamparFoto", () => ({ estamparFoto: h.estampar }));
vi.mock("@/components/carga/CameraCaminhao", () => ({
  CameraCaminhao: (p: { onCapturada: (f: { file: File; capturadaEm: Date }) => void; erro?: string }) => (
    <div>
      <button type="button" onClick={() => p.onCapturada({
        file: new File([new Uint8Array([0xff, 0xd8, 0xff])], "caminhao-original.jpg", { type: "image/jpeg" }),
        capturadaEm: new Date("2026-12-01T18:24:00Z"),
      })}>Capturar caminhão</button>
      {p.erro && <p>{p.erro}</p>}
    </div>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: h.refresh }) }));
vi.mock("@/lib/carga/actions", () => ({ registrarSaidaAction: h.registrar }));
vi.mock("@/lib/caminhao/actions", () => ({ trocarMotoristaAction: vi.fn(), criarCaminhaoAction: vi.fn(), enviarFotoCaminhaoAction: vi.fn() }));
vi.mock("@/lib/caminhao/reduzirFoto", () => ({ reduzirFoto: async (f: File) => f }));
vi.mock("@/components/caminhao/CaminhaoFormPanel", () => ({
  CaminhaoFormPanel: (p: { placaInicial?: string }) => (
    <form data-testid="cadastro-caminhao" onSubmit={(e) => e.preventDefault()}>
      {p.placaInicial}
      <button type="submit">Salvar caminhão</button>
    </form>
  ),
}));
vi.mock("@/components/ui/FormPanel", () => ({
  FormPanel: (p: { ctaLabel: string; children: React.ReactNode }) => (
    <div><button type="button">{p.ctaLabel}</button>{p.children}</div>
  ),
}));

import { SaidaForm, type SaidaFormProps } from "../SaidaForm";

const Form = SaidaForm;

const CAM = {
  id: "c1", placa: "ABC1D23", capacidade_t: 20, capacidade_m3: 12, ativo: true, empreiteira_id: "e1",
  empreiteira_nome: "Alfa", angulos: ["frontal", "traseira", "lateral"], motorista: { nome: "Zé", whatsapp: "5571999998888" },
};
const props: SaidaFormProps = {
  usinaId: "u1", loteId: "l1", usinaNome: "Usina Feira", traco: "DOS-12 · CAP 50/70",
  obras: [{
    id: "o1", nome: "Obra 1", trechos: [{ rodovia: "BR-116", kmInicial: 400, kmFinal: 420 }],
    logo: { tipo: "imagem", url: "/api/arquivos/publico/tenant-logos/p.png" }, concessao: "Concessão Exemplo",
  }],
  termometros: [{ id: "t1", codigo: "EQ-1", descricao: "Termômetro", validade: "2027-01-01" }],
  caminhoes: [CAM], habilitacoes: ["o1:e1"], ultima: null,
  podeCadastrarCaminhao: true, verMotorista: true, empreiteiras: [],
  loteCodigo: "USI01-20261201-001", faixas: [{ obraId: "o1", minC: 155, maxC: 165 }], geradoEm: new Date().toISOString(),
};
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "t.jpg", { type: "image/jpeg" });

const ESTAMPADA = new File([new Uint8Array([0xff, 0xd8, 0xff, 9])], "caminhao-estampa.jpg", { type: "image/jpeg" });

function setOnline(v: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => v });
}
afterEach(() => setOnline(true));

beforeEach(() => {
  vi.clearAllMocks();
  h.enfileirar.mockResolvedValue(true);
  h.registrar.mockResolvedValue({ ok: true, id: "s1", codigo: "2345-678X", status: "emitida" });
  h.gps.mockResolvedValue({ ok: true, lat: -12.97, lng: -38.5, precisaoM: 8 });
  h.estampar.mockResolvedValue(ESTAMPADA);
});

/** Placa, foto do termômetro, peso, destino e foto do caminhão: o mínimo para gravar. */
function preencher() {
  fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
  fireEvent.change(screen.getByTestId("saida-foto"), { target: { files: [jpeg()] } });
  fireEvent.change(screen.getByLabelText(/peso/i), { target: { value: "18,5" } });
  fireEvent.change(screen.getByLabelText(/rodovia/i), { target: { value: "BR-116" } });
  fireEvent.change(screen.getByLabelText(/km de destino/i), { target: { value: "412,3" } });
  fireEvent.change(screen.getByLabelText(/sentido/i), { target: { value: "norte" } });
  fireEvent.change(screen.getByLabelText(/faixa/i), { target: { value: "faixa_1" } });
  fireEvent.click(screen.getByRole("button", { name: /capturar caminhão/i }));
}

describe("SaidaForm", () => {
  it("placa sem cadastro oferece o cadastro do caminhão com a placa preenchida", () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "xyz-9k88" } });
    expect(screen.getByTestId("saida-placa-sem-cadastro")).toBeInTheDocument();
    expect(screen.getByTestId("cadastro-caminhao")).toHaveTextContent("XYZ9K88");
  });

  it("salvar o motorista (form próprio) não dispara o registro da saída (4a-c)", async () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
    fireEvent.change(screen.getByTestId("saida-foto"), { target: { files: [jpeg()] } });
    fireEvent.click(screen.getByRole("button", { name: "Trocar" }));
    fireEvent.click(screen.getByRole("button", { name: /salvar motorista/i }));
    await new Promise((r) => setTimeout(r, 20));
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("salvar o cadastro do caminhão não dispara a validação da saída (4a-c)", async () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "xyz9k88" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar caminhão/i }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/escolha um caminhão cadastrado/i)).toBeNull();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("placa cadastrada mostra o motorista; peso acima da capacidade pede justificativa; km fora avisa", () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "abc1d23" } });
    expect(screen.getByText("Motorista: Zé ((71) 99999-8888)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/peso/i), { target: { value: "25" } });
    expect(screen.getByText(/acima da capacidade/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/rodovia/i), { target: { value: "BR-116" } });
    fireEvent.change(screen.getByLabelText(/km de destino/i), { target: { value: "500" } });
    expect(screen.getByText(/fora dos trechos/i)).toBeInTheDocument();
  });

  it("empreiteira não habilitada na obra pede justificativa", () => {
    render(<SaidaForm {...props} habilitacoes={[]} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
    expect(screen.getByText(/sem habilitação vigente/i)).toBeInTheDocument();
  });

  it("sem a foto do termômetro não grava", async () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    expect(await screen.findByText(/foto da leitura do termômetro\./i)).toBeInTheDocument();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("grava com lote, caminhão e foto e abre o ticket em tela cheia", async () => {
    render(<SaidaForm {...props} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/saidas?usina=u1&lote=l1&ticket=s1"));
    const fd = h.registrar.mock.calls[0][1] as FormData;
    expect(fd.get("lote_id")).toBe("l1");
    expect(fd.get("caminhao_id")).toBe("c1");
    expect(fd.get("foto_termometro")).toBeInstanceOf(File);
  });

  it("4b: pede a localização ao abrir (permissão antes de gravar)", async () => {
    render(<SaidaForm {...props} />);
    await waitFor(() => expect(h.gps).toHaveBeenCalled());
    expect(await screen.findByText(/localização: ±8 m/i)).toBeInTheDocument();
  });

  it("4b: sem a foto do caminhão não grava", async () => {
    render(<SaidaForm {...props} />);
    fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "ABC1D23" } });
    fireEvent.change(screen.getByTestId("saida-foto"), { target: { files: [jpeg()] } });
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    expect(await screen.findByText(/tire a foto do caminhão/i)).toBeInTheDocument();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("4b: GPS lido na hora de gravar vai cru; estampa com os dados da saída e a logo da concessão; T-260 (D14): manda só a estampada, nunca a original", async () => {
    render(<SaidaForm {...props} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    const fd = h.registrar.mock.calls[0][1] as FormData;
    expect(fd.get("gps_lat")).toBe("-12.97");
    expect(fd.get("gps_lng")).toBe("-38.5");
    expect(fd.get("gps_precisao_m")).toBe("8");
    expect(fd.get("foto_caminhao")).toBe(ESTAMPADA);
    expect(fd.get("foto_caminhao_original")).toBeNull();
    const [, linhas, logo, reserva] = h.estampar.mock.calls[0];
    expect(linhas).toEqual([
      "01/12/2026 15:24 (Brasília)", "Placa ABC1D23", "Usina Feira · Traço DOS-12 · CAP 50/70", "Peso 18,500 t",
      "Destino BR-116 km 412+300 · Norte · Faixa 1", "Local -12.970000, -38.500000",
    ]);
    expect(logo).toEqual({ tipo: "imagem", url: "/api/arquivos/publico/tenant-logos/p.png" });
    expect(reserva).toBe("Concessão Exemplo");
  });

  it("4b: GPS falhou: 'Libere a localização' + 'Tentar de novo'; se o fiscal seguir, grava sem localização", async () => {
    h.gps.mockResolvedValue({ ok: false, motivo: "negado" });
    render(<SaidaForm {...props} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: /registrar saída e emitir/i }));
    expect(await screen.findByRole("button", { name: /tentar de novo/i })).toBeInTheDocument();
    expect(screen.getAllByText(/libere a localização/i).length).toBeGreaterThan(0);
    expect(h.registrar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /registrar sem localização/i }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    const fd = h.registrar.mock.calls[0][1] as FormData;
    expect(fd.get("gps_lat")).toBeNull();
    expect(h.estampar.mock.calls[0][1]).toContain("Sem localização");
  });

  it("DECISÃO-84: leitura da abertura com menos de 2 min vale ao gravar (não lê de novo) e vai com o horário", async () => {
    const lidoEm = Date.now();
    h.gps.mockResolvedValue({ ok: true, lat: -12.97, lng: -38.5, precisaoM: 8, lidoEm });
    render(<SaidaForm {...props} />);
    await waitFor(() => expect(h.gps).toHaveBeenCalledTimes(1));
    preencher();
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    expect(h.gps).toHaveBeenCalledTimes(1);
    const fd = h.registrar.mock.calls[0][1] as FormData;
    expect(fd.get("gps_lido_em")).toBe(new Date(lidoEm).toISOString());
  });

  it("DECISÃO-84: leitura com mais de 2 min: lê de novo ao gravar", async () => {
    h.gps.mockResolvedValue({ ok: true, lat: -12.97, lng: -38.5, precisaoM: 8, lidoEm: Date.now() - 121_000 });
    render(<SaidaForm {...props} />);
    await waitFor(() => expect(h.gps).toHaveBeenCalledTimes(1));
    preencher();
    fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
    await waitFor(() => expect(h.registrar).toHaveBeenCalled());
    expect(h.gps).toHaveBeenCalledTimes(2);
  });

  it("4b: 'Tentar de novo' lê o GPS outra vez", async () => {
    h.gps.mockResolvedValueOnce({ ok: false, motivo: "tempo" }).mockResolvedValue({ ok: true, lat: -12.97, lng: -38.5, precisaoM: 30 });
    render(<SaidaForm {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: /tentar de novo/i }));
    expect(await screen.findByText(/localização: ±30 m/i)).toBeInTheDocument();
  });

  describe("sem internet (fatia 5, DECISÃO-83)", () => {
    // A saída offline passa pelo schema da online (ids UUID).
    const ID = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
    const P: SaidaFormProps = {
      ...props, loteId: ID(1), obras: [{ ...props.obras[0], id: ID(3) }], caminhoes: [{ ...CAM, id: ID(2) }],
      termometros: [{ ...props.termometros[0], id: ID(4) }], habilitacoes: [`${ID(3)}:e1`], faixas: [{ obraId: ID(3), minC: 155, maxC: 165 }],
    };
    const Offline = (p: Partial<SaidaFormProps>) => <Form {...P} {...p} />;
    type OpFila = { kind: string; payload: { dados: Record<string, unknown>; fotos: Record<string, Blob>; ticket: { codigo: string; status: string } } };
    function completar() {
      fireEvent.change(screen.getByLabelText(/ticket da balança/i), { target: { value: "TK-1" } });
      fireEvent.change(screen.getByLabelText(/temperatura/i), { target: { value: "160" } });
      fireEvent.change(screen.getByLabelText(/^termômetro \*/i), { target: { value: ID(4) } });
    }

    it("grava na fila com id e código do celular, as 2 fotos no aparelho (sem a original, T-260), e abre o ticket offline", async () => {
      setOnline(false);
      render(<Offline />);
      preencher();
      completar();
      fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
      await waitFor(() => expect(h.enfileirar).toHaveBeenCalled());
      expect(h.registrar).not.toHaveBeenCalled();
      const op = h.enfileirar.mock.calls[0][0] as OpFila;
      expect(op.kind).toBe("saida_create");
      expect(op.payload.dados).toMatchObject({ lote_id: ID(1), caminhao_id: ID(2), copia_desatualizada: false });
      expect(String(op.payload.dados.codigo)).toMatch(/^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
      expect(op.payload.fotos.caminhao).toBe(ESTAMPADA);
      expect(op.payload.fotos.termometro).toBeInstanceOf(Blob);
      expect(Object.keys(op.payload.fotos).sort()).toEqual(["caminhao", "termometro"]);
      expect(await screen.findByTestId("ticket-offline")).toHaveTextContent(op.payload.ticket.codigo);
    });

    it("online, mas a rede cai no envio: a saída vai para a fila (nada se perde)", async () => {
      h.registrar.mockRejectedValue(new TypeError("Failed to fetch"));
      render(<Offline />);
      preencher();
      completar();
      fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
      await waitFor(() => expect(h.enfileirar).toHaveBeenCalled());
      expect(await screen.findByTestId("ticket-offline")).toBeInTheDocument();
      // 5b: a fila reusa a MESMA chave e o MESMO código mandados à action (o servidor reconhece e não duplica).
      const fd = h.registrar.mock.calls[0][1] as FormData;
      const dados = (h.enfileirar.mock.calls[0][0] as OpFila).payload.dados;
      expect(fd.get("saida_id")).toMatch(/^[0-9a-f-]{36}$/);
      expect(dados.saida_id).toBe(fd.get("saida_id"));
      expect(dados.codigo).toBe(fd.get("codigo"));
    });

    it("5b: cópia que passa de 24 h com a tela aberta: conta na hora de salvar e o aviso aparece ao focar", async () => {
      setOnline(false);
      const agora = Date.now();
      render(<Offline geradoEm={new Date(agora - 23 * 3600_000).toISOString()} />);
      await waitFor(() => expect(h.gps).toHaveBeenCalled());
      expect(screen.queryByText(/dados desatualizados/i)).toBeNull();
      const spy = vi.spyOn(Date, "now").mockReturnValue(agora + 2 * 3600_000);
      fireEvent.focus(window);
      expect(await screen.findByText(/dados desatualizados/i)).toBeInTheDocument();
      preencher();
      completar();
      fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
      await waitFor(() => expect(h.enfileirar).toHaveBeenCalled());
      spy.mockRestore();
      expect((h.enfileirar.mock.calls[0][0] as OpFila).payload.dados.copia_desatualizada).toBe(true);
    });

    it("5b: troca de motorista feita sem sinal vai no envio ONLINE quando a internet volta", async () => {
      setOnline(false);
      render(<Offline />);
      preencher();
      fireEvent.click(await screen.findByRole("button", { name: /trocar motorista/i }));
      fireEvent.change(screen.getByLabelText(/nome do motorista/i), { target: { value: "Novo" } });
      fireEvent.change(screen.getByLabelText(/whatsapp do motorista/i), { target: { value: "71 98888-7777" } });
      fireEvent.click(screen.getByRole("button", { name: /usar este motorista/i }));
      setOnline(true);
      fireEvent(window, new Event("online"));
      expect(await screen.findByText(/troca pendente: novo/i)).toBeInTheDocument();
      completar();
      fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
      await waitFor(() => expect(h.registrar).toHaveBeenCalled());
      const fd = h.registrar.mock.calls[0][1] as FormData;
      expect([fd.get("motorista_nome"), fd.get("motorista_whatsapp")]).toEqual(["Novo", "71 98888-7777"]);
    });

    it("cópia local com mais de 24 h: aviso 'dados desatualizados' e a saída vai marcada", async () => {
      setOnline(false);
      render(<Offline geradoEm={new Date(Date.now() - 25 * 3600_000).toISOString()} />);
      expect(await screen.findByText(/dados desatualizados/i)).toBeInTheDocument();
      preencher();
      completar();
      fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
      await waitFor(() => expect(h.enfileirar).toHaveBeenCalled());
      expect((h.enfileirar.mock.calls[0][0] as OpFila).payload.dados.copia_desatualizada).toBe(true);
    });

    it("placa sem cadastro sem internet: caminhão novo exige internet (sem o cadastro)", async () => {
      setOnline(false);
      render(<Offline />);
      fireEvent.change(screen.getByLabelText(/placa/i), { target: { value: "xyz9k88" } });
      expect(await screen.findByText(/caminhão novo exige internet/i)).toBeInTheDocument();
      expect(screen.queryByTestId("cadastro-caminhao")).toBeNull();
    });

    it("troca de motorista sem internet vai com a saída", async () => {
      setOnline(false);
      render(<Offline />);
      preencher();
      fireEvent.click(await screen.findByRole("button", { name: /trocar motorista/i }));
      fireEvent.change(screen.getByLabelText(/nome do motorista/i), { target: { value: "Novo" } });
      fireEvent.change(screen.getByLabelText(/whatsapp do motorista/i), { target: { value: "71 98888-7777" } });
      fireEvent.click(screen.getByRole("button", { name: /usar este motorista/i }));
      completar();
      fireEvent.click(screen.getByRole("button", { name: /registrar saída/i }));
      await waitFor(() => expect(h.enfileirar).toHaveBeenCalled());
      expect((h.enfileirar.mock.calls[0][0] as OpFila).payload.dados).toMatchObject({ motorista_nome: "Novo", motorista_whatsapp: "71 98888-7777" });
    });
  });

  it("a última saída do lote sugere obra, rodovia, km, sentido, faixa e termômetro", () => {
    const ultima = {
      id: "s0", codigo: "X", status: "emitida" as const, dataHora: "2026-12-01T10:00:00Z", placa: "ABC1D23", pesoT: 10,
      temperaturaC: 160, ticketBalanca: "T", obraId: "o1", obraNome: "Obra 1", rodovia: "BR-116", km: 410.5,
      sentido: "sul", faixa: "faixa_2", termometroId: "t1", kmForaTrecho: false, pesoAcimaCapacidade: false,
      empreiteiraNaoHabilitada: false, temperaturaMinC: 155, temperaturaMaxC: 165, retencaoDestino: null, retencaoEncerrada: false,
      localizacao: "conforme" as const, localizacaoImprecisa: false,
      origem: "online" as const, conferenciaStatus: null, conferenciaMotivos: [], fotosPendentes: false,
    };
    render(<SaidaForm {...props} ultima={ultima} />);
    expect(screen.getByLabelText(/km de destino/i)).toHaveValue("410,5");
    expect(screen.getByLabelText(/sentido/i)).toHaveValue("sul");
    expect(screen.getByLabelText(/faixa/i)).toHaveValue("faixa_2");
    expect(screen.getByLabelText(/^termômetro \*/i)).toHaveValue("t1");
  });
});
