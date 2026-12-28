import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  foto: vi.fn(),
  extrair: vi.fn(),
  fechar: vi.fn(),
  producao: vi.fn(),
  reabrir: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));
vi.mock("@/app/(operacao)/sondagens/anexo_actions", () => ({ anexarFotoTestemunhoAction: h.foto }));
vi.mock("@/app/(operacao)/sondagens/testemunho_actions", () => ({
  marcarExtraidoAction: h.extrair,
  registrarFechamentoAction: h.fechar,
  salvarProducaoAction: h.producao,
  reabrirTestemunhoAction: h.reabrir,
}));

import { TestemunhoPanel, type TestemunhoPanelProps } from "../[id]/TestemunhoPanel";

const FOTO = (tipo: "foto_pista_testemunho" | "foto_tapamento") => ({
  id: `a-${tipo}`,
  tipo,
  nome_arquivo: `${tipo}.jpg`,
  mime: "image/jpeg",
  tamanho_bytes: 1000,
  criado_em: "2026-12-24T10:00:00Z",
  url: `https://x/${tipo}`,
});
const EXTRAIDO = { extraidoEm: "2026-12-24T17:30:00+00:00", extraidoLocal: "2026-12-24T14:30", tapadoEm: null, tapadoLocal: null, tapamentoMaterial: null, dataCamada: null, cargaNotaFiscal: null, tracoDosagem: null };

function painel(p: Partial<TestemunhoPanelProps> = {}, escreve = true) {
  return render(
    <PodeEscreverProvider podeEscrever={escreve}>
      <TestemunhoPanel sondagemId="s1" dado={null} anexos={[]} {...p} />
    </PodeEscreverProvider>
  );
}

beforeEach(() => {
  for (const m of Object.values(h)) m.mockReset();
  h.foto.mockResolvedValue({ ok: true, id: "x" });
  h.extrair.mockResolvedValue({ ok: true });
  h.fechar.mockResolvedValue({ ok: true });
  h.producao.mockResolvedValue({ ok: true });
  h.reabrir.mockResolvedValue({ ok: true });
});

describe("TestemunhoPanel — reabrir testemunho (0232)", () => {
  const FECHADO = { ...EXTRAIDO, tapadoEm: "2026-12-24T19:00:00+00:00", tapadoLocal: "2026-12-24T16:00", tapamentoMaterial: "CBUQ" };
  const abrir = () => fireEvent.click(screen.getByRole("button", { name: /^reabrir testemunho$/i }));

  it("sem a permissão (padrão) ou sem extração não há botão", () => {
    painel({ dado: EXTRAIDO });
    expect(screen.queryByRole("button", { name: /reabrir testemunho/i })).toBeNull();
  });

  it("com permissão mas ainda não extraído: sem botão", () => {
    painel({ dado: null, podeReabrir: true });
    expect(screen.queryByRole("button", { name: /reabrir testemunho/i })).toBeNull();
  });

  it("com permissão e extraído: botão habilitado", () => {
    painel({ dado: EXTRAIDO, podeReabrir: true });
    expect(screen.getByRole("button", { name: /^reabrir testemunho$/i })).toBeEnabled();
  });

  it("o diálogo diz o que será apagado e o que fica, e exige o motivo", () => {
    painel({ dado: FECHADO, podeReabrir: true });
    abrir();
    const dialogo = screen.getByRole("dialog");
    expect(dialogo).toHaveTextContent(/data e hora da extração/i);
    expect(dialogo).toHaveTextContent(/fechamento do furo/i);
    expect(dialogo).toHaveTextContent(/fotos/i);
    expect(dialogo).toHaveTextContent(/testemunho.*envio/i);
    expect(screen.getByRole("button", { name: /confirmar reabertura/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/motivo da reabertura/i), { target: { value: "marcado por engano" } });
    expect(screen.getByRole("button", { name: /confirmar reabertura/i })).toBeEnabled();
  });

  it("confirmar chama a ação com o motivo e atualiza a página", async () => {
    painel({ dado: EXTRAIDO, podeReabrir: true });
    abrir();
    fireEvent.change(screen.getByLabelText(/motivo da reabertura/i), { target: { value: "  marcado por engano " } });
    fireEvent.click(screen.getByRole("button", { name: /confirmar reabertura/i }));
    await waitFor(() => expect(h.reabrir).toHaveBeenCalled());
    const [id, fd] = h.reabrir.mock.calls[0] as [string, FormData];
    expect(id).toBe("s1");
    expect(fd.get("motivo")).toBe("marcado por engano");
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it("recusa do servidor fica no diálogo, com o motivo digitado, e não atualiza a página", async () => {
    h.reabrir.mockResolvedValue({ ok: false, error: "Este testemunho está em um envio ao laboratório. Retire do envio antes de reabrir." });
    painel({ dado: EXTRAIDO, podeReabrir: true });
    abrir();
    fireEvent.change(screen.getByLabelText(/motivo da reabertura/i), { target: { value: "engano" } });
    fireEvent.click(screen.getByRole("button", { name: /confirmar reabertura/i }));
    expect(await screen.findByText(/retire do envio antes/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/motivo da reabertura/i)).toHaveValue("engano");
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("lista as reaberturas: quem, quando, motivo e as datas antigas", () => {
    painel({
      dado: null,
      reaberturas: {
        ok: true,
        linhas: [
          {
            id: "r1",
            reabertoEm: "2026-12-26T15:00:00+00:00",
            motivo: "marcado por engano",
            extraidoEmAntigo: "2026-12-24T17:30:00+00:00",
            tapadoEmAntigo: "2026-12-24T19:00:00+00:00",
            reabertoPor: "Gestora Exemplo",
          },
        ],
      },
    });
    const lista = screen.getByRole("region", { name: /reaberturas/i });
    expect(lista).toHaveTextContent("Gestora Exemplo");
    expect(lista).toHaveTextContent("marcado por engano");
    expect(lista).toHaveTextContent("26/12/2026 12:00");
    expect(lista).toHaveTextContent("24/12/2026 14:30");
    expect(lista).toHaveTextContent("24/12/2026 16:00");
  });

  it("reabertura sem fechamento antigo não inventa data", () => {
    painel({
      reaberturas: {
        ok: true,
        linhas: [{ id: "r1", reabertoEm: "2026-12-26T15:00:00+00:00", motivo: "m", extraidoEmAntigo: "2026-12-24T17:30:00+00:00", tapadoEmAntigo: null, reabertoPor: "Gestora Exemplo" }],
      },
    });
    expect(screen.getByRole("region", { name: /reaberturas/i })).toHaveTextContent(/sem fechamento/i);
  });

  it("sem reaberturas a lista não aparece; erro de leitura aparece como alerta", () => {
    const { unmount } = painel({ reaberturas: { ok: true, linhas: [] } });
    expect(screen.queryByRole("region", { name: /reaberturas/i })).toBeNull();
    unmount();
    painel({ reaberturas: { ok: false, error: "Não foi possível carregar o histórico de reaberturas. Atualize a página." } });
    expect(screen.getByText(/histórico de reaberturas/i)).toBeInTheDocument();
  });
});

describe("TestemunhoPanel — etiqueta", () => {
  it("tem o link para imprimir a etiqueta do testemunho cadastrado", () => {
    painel();
    expect(screen.getByRole("link", { name: /imprimir etiqueta/i })).toHaveAttribute("href", "/etiquetas/testemunho?sondagem=s1");
  });
});

describe("TestemunhoPanel — extração", () => {
  it("sem foto da pista o botão fica desabilitado e a tela diz por quê", () => {
    painel();
    expect(screen.getByRole("button", { name: /marcar como extraído/i })).toBeDisabled();
    expect(screen.getByText("Anexe a foto da pista para marcar como extraído.")).toBeInTheDocument();
  });

  it("com foto, envia o horário digitado (campo local) para a ação", async () => {
    painel({ anexos: [FOTO("foto_pista_testemunho")] });
    const botao = screen.getByRole("button", { name: /marcar como extraído/i });
    expect(botao).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/data e hora da extração/i), { target: { value: "2026-12-24T14:30" } });
    fireEvent.click(botao);
    await waitFor(() => expect(h.extrair).toHaveBeenCalled());
    const [id, fd] = h.extrair.mock.calls[0] as [string, FormData];
    expect(id).toBe("s1");
    expect(fd.get("quando")).toBe("2026-12-24T14:30");
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it("erro da ação aparece como alerta e não atualiza a página", async () => {
    h.extrair.mockResolvedValue({ ok: false, error: "A data e a hora não podem estar no futuro." });
    painel({ anexos: [FOTO("foto_pista_testemunho")] });
    fireEvent.change(screen.getByLabelText(/data e hora da extração/i), { target: { value: "2027-01-01T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: /marcar como extraído/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("não podem estar no futuro");
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("depois de extraído mostra a data em Brasília e não oferece extrair de novo nem reabrir", () => {
    painel({ dado: EXTRAIDO, anexos: [FOTO("foto_pista_testemunho")] });
    expect(screen.getByText(/24\/12\/2026 14:30/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /marcar como extraído/i })).toBeDisabled();
    expect(screen.getByText("Este testemunho já foi marcado como extraído.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /reabrir/i })).toBeNull();
  });
});

describe("TestemunhoPanel — fechamento do furo", () => {
  it("antes da extração o botão fica desabilitado com o motivo", () => {
    painel();
    expect(screen.getByRole("button", { name: /registrar fechamento/i })).toBeDisabled();
    expect(screen.getByText("Marque o testemunho como extraído antes de registrar o fechamento.")).toBeInTheDocument();
  });

  it("extraído sem foto do fechamento: avisa, mas deixa registrar (data e material juntos)", async () => {
    painel({ dado: EXTRAIDO, anexos: [FOTO("foto_pista_testemunho")] });
    expect(screen.getByText(/Falta a foto do fechamento do furo/)).toBeInTheDocument();
    const botao = screen.getByRole("button", { name: /registrar fechamento/i });
    expect(botao).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/data e hora do fechamento/i), { target: { value: "2026-12-24T16:00" } });
    fireEvent.change(screen.getByLabelText(/material do fechamento/i), { target: { value: "Concreto asfáltico" } });
    fireEvent.click(botao);
    await waitFor(() => expect(h.fechar).toHaveBeenCalled());
    const fd = (h.fechar.mock.calls[0] as [string, FormData])[1];
    expect(fd.get("quando")).toBe("2026-12-24T16:00");
    expect(fd.get("material")).toBe("Concreto asfáltico");
  });

  it("com a foto do fechamento o aviso some", () => {
    painel({ dado: EXTRAIDO, anexos: [FOTO("foto_pista_testemunho"), FOTO("foto_tapamento")] });
    expect(screen.queryByText(/Falta a foto do fechamento/)).toBeNull();
  });

  it("fechamento já registrado: mostra e trava", () => {
    painel({ dado: { ...EXTRAIDO, tapadoEm: "2026-12-24T19:00:00+00:00", tapadoLocal: "2026-12-24T16:00", tapamentoMaterial: "CBUQ" } });
    expect(screen.getByText(/24\/12\/2026 16:00/)).toBeInTheDocument();
    expect(screen.getByText(/CBUQ/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /registrar fechamento/i })).toBeDisabled();
    expect(screen.getByText("O fechamento do furo já foi registrado.")).toBeInTheDocument();
  });
});

describe("TestemunhoPanel — fotos", () => {
  it("envia a foto da pista com o tipo certo", async () => {
    painel();
    const arquivo = new File([new Uint8Array([1, 2, 3])], "pista.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/foto da pista/i, { selector: "input" }), { target: { files: [arquivo] } });
    fireEvent.click(screen.getByRole("button", { name: /enviar foto da pista/i }));
    await waitFor(() => expect(h.foto).toHaveBeenCalled());
    const [id, fd] = h.foto.mock.calls[0] as [string, FormData];
    expect(id).toBe("s1");
    expect(fd.get("tipo")).toBe("foto_pista_testemunho");
    expect((fd.get("arquivo") as File).name).toBe("pista.jpg");
  });

  it("sem arquivo escolhido: pede a foto e não chama a ação", () => {
    painel();
    fireEvent.click(screen.getByRole("button", { name: /enviar foto da pista/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escolha uma foto.");
    expect(h.foto).not.toHaveBeenCalled();
  });

  it("lista as fotos já enviadas com link", () => {
    painel({ anexos: [FOTO("foto_pista_testemunho")] });
    expect(screen.getByRole("link", { name: "foto_pista_testemunho.jpg" })).toHaveAttribute("href", "https://x/foto_pista_testemunho");
  });
});

describe("TestemunhoPanel — produção (opcional)", () => {
  it("mostra o que já foi salvo e envia os três campos", async () => {
    painel({ dado: { ...EXTRAIDO, dataCamada: "2026-12-01", cargaNotaFiscal: "NF 10", tracoDosagem: null } });
    expect(screen.getByLabelText(/data da camada/i)).toHaveValue("2026-12-01");
    expect(screen.getByLabelText(/carga ou nota fiscal/i)).toHaveValue("NF 10");
    fireEvent.change(screen.getByLabelText(/traço ou dosagem/i), { target: { value: "Faixa C" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar dados de produção/i }));
    await waitFor(() => expect(h.producao).toHaveBeenCalled());
    const fd = (h.producao.mock.calls[0] as [string, FormData])[1];
    expect(fd.get("data_camada")).toBe("2026-12-01");
    expect(fd.get("carga_nota_fiscal")).toBe("NF 10");
    expect(fd.get("traco_dosagem")).toBe("Faixa C");
  });
});

describe("TestemunhoPanel — só consulta e erro de leitura", () => {
  it("leitor: sem envio de foto nem produção; botões desabilitados dizem que é só consulta", () => {
    painel({ anexos: [FOTO("foto_pista_testemunho")] }, false);
    expect(screen.queryByRole("button", { name: /enviar foto/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /salvar dados de produção/i })).toBeNull();
    expect(screen.getByRole("button", { name: /marcar como extraído/i })).toBeDisabled();
    expect(screen.getAllByText("Seu papel nesta concessão é só de consulta.").length).toBeGreaterThan(0);
  });

  it("leitura que falhou mostra o erro, nunca 'sem dados'", () => {
    painel({ erroLeitura: "Não foi possível carregar os dados da extração. Atualize a página." });
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os dados da extração");
    expect(screen.queryByRole("button", { name: /marcar como extraído/i })).toBeNull();
  });
});
