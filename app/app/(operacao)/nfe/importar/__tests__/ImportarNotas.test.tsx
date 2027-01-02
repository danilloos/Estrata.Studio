/**
 * Nota fiscal por arquivo — tela de conferência (tarefa 5). A action de analisar/gravar é mockada: aqui vale o que a tela
 * faz com o contrato do servidor (tarefa 4), não a leitura do arquivo.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { AnaliseArquivoNfe, LinhaArquivoNfe } from "@/lib/nfe/schema";
import type { NotaLida } from "@/lib/domain/nfe/tipos";
import type { PedidoEmAberto } from "@/lib/ligante_conta/schema";

const h = vi.hoisted(() => ({ analisar: vi.fn(), gravar: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("../../actions", () => ({ analisarArquivoNfeAction: h.analisar, gravarArquivoNfeAction: h.gravar }));

import { ImportarNotas } from "../ImportarNotas";
import { MSG_CONFIRMAR_DESTINATARIO } from "@/lib/nfe/schema";

function pedido(o: Partial<PedidoEmAberto> = {}): PedidoEmAberto {
  return {
    id: "ped-1",
    numero: 7,
    obraId: "obra-1",
    fornecedorId: "f-1",
    fornecedorNome: "Distribuidora Modelo Ltda",
    usinaId: "usi-1",
    usinaNome: "Usina Alfa",
    liganteId: "lig-1",
    liganteNome: "CAP 50/70",
    quantidadeT: 100,
    recebidoT: 0,
    aCaminhoT: 0,
    faltaT: 100,
    situacao: "pedido",
    aCaminhoSemNota: false,
    ...o,
  } as PedidoEmAberto;
}

const PED = pedido();
const PED2 = pedido({ id: "ped-2", numero: 8, usinaId: "usi-2", usinaNome: "Usina Beta", liganteNome: "CAP 30/45", liganteId: "lig-2" });
const FORNECEDORES = [
  { id: "f-1", nome: "Distribuidora Modelo Ltda" },
  { id: "f-2", nome: "Outro Fornecedor" },
];
const TANQUES = [
  { id: "tq-1", codigo: "T-01", usina_id: "usi-1", ligante_id: "lig-1" },
  { id: "tq-2", codigo: "T-02", usina_id: "usi-2", ligante_id: "lig-2" },
];

const CHAVE = "35260112345678000190550010000001231000000010";

function nota(o: { qtd?: string | null; numero?: string; nao?: string[]; valor?: string | null } = {}): NotaLida {
  return {
    cabecalho: {
      chave_acesso: CHAVE,
      numero: o.numero ?? "123",
      serie: "1",
      modelo: "55",
      data_nf: "2026-11-05",
      data_emissao: "2026-11-05T09:30:00-03:00",
      natureza_operacao: "Venda de ligante",
      quantidade_t: o.qtd === undefined ? "30.5000" : o.qtd,
      autorizada: true,
      homologacao: false,
    },
    emitente: { emitente_cnpj: "12345678000190", emitente_nome: "Distribuidora Modelo Ltda" },
    destinatario: { destinatario_cnpj: "11444777000161", destinatario_nome: "Concessionaria Exemplo" },
    totais: {
      valor_produtos: "91500.00",
      valor_frete: null,
      valor_seguro: null,
      valor_desconto: null,
      valor_outros: null,
      valor_icms: null,
      valor_icms_st: null,
      valor_ipi: null,
      valor_pis: null,
      valor_cofins: null,
      valor_total: o.valor === undefined ? "91500.00" : o.valor,
    },
    transporte: {
      frete_modalidade: null,
      transportador_nome: null,
      transportador_documento: null,
      veiculo_placa: null,
      veiculo_uf: null,
      peso_liquido_kg: null,
      peso_bruto_kg: null,
      volumes: null,
    },
    itens: [],
    camposNaoLidos: o.nao ?? [],
  };
}

function linha(o: Partial<LinhaArquivoNfe> & { n?: Parameters<typeof nota>[0] } = {}): LinhaArquivoNfe {
  const { n, ...resto } = o;
  const nt = nota(n);
  return {
    ok: true,
    arquivo: "nota.xml",
    tipo: "xml",
    hash: "a".repeat(64),
    soImagem: false,
    nota: nt,
    camposNaoLidos: nt.camposNaoLidos,
    avisos: [],
    fornecedor: { id: "f-1", nome: "Distribuidora Modelo Ltda", homologado: true },
    pedidos: [PED],
    destinatario: { situacao: "aceito", cnpj: "11444777000161", nomeNaNota: "Concessionaria Exemplo", nomeNaLista: "Concessionaria Exemplo" },
    bloqueio: null,
    repetida: null,
    ...resto,
  };
}

function arq(nome: string, tamanho?: number) {
  const f = new File(["x"], nome);
  if (tamanho !== undefined) Object.defineProperty(f, "size", { value: tamanho });
  return f;
}

function enviar(...fs: File[]) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: fs } });
}

function montar(over: Partial<React.ComponentProps<typeof ImportarNotas>> = {}) {
  return render(<ImportarNotas pedidos={[PED, PED2]} fornecedores={FORNECEDORES} tanques={TANQUES} {...over} />);
}

const linhas = () => screen.getAllByTestId("nfe-linha");

beforeEach(() => {
  h.analisar.mockReset();
  h.gravar.mockReset();
});

describe("ImportarNotas — lista de conferência", () => {
  it("arquivo lido vira linha com emitente, número, data, quantidade e valor", async () => {
    h.analisar.mockResolvedValue(linha());
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "lida");
    expect(within(l).getByText("Lida")).toBeInTheDocument();
    expect(within(l).getByText("Distribuidora Modelo Ltda")).toBeInTheDocument();
    expect(within(l).getByText("12.345.678/0001-90")).toBeInTheDocument();
    expect(within(l).getByText(/Nota 123/)).toBeInTheDocument();
    expect(within(l).getByText("05/11/2026")).toBeInTheDocument();
    expect(within(l).getByLabelText("Quantidade (t)")).toHaveValue("30,5");
    expect(within(l).getByText(/91\.500,00/)).toBeInTheDocument();
  });

  it("arquivo recusado mostra a frase do servidor e não tem campos", async () => {
    h.analisar.mockResolvedValue({ ok: false, error: "Este XML é de um evento, não de uma nota." } satisfies AnaliseArquivoNfe);
    montar();
    enviar(arq("evento.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "recusada");
    expect(within(l).getByText("Recusada")).toBeInTheDocument();
    expect(within(l).getByText("Este XML é de um evento, não de uma nota.")).toBeInTheDocument();
    expect(within(l).queryByLabelText("Quantidade (t)")).toBeNull();
  });

  it("mais de 20 arquivos: analisa 20 e recusa o excedente com frase", async () => {
    h.analisar.mockResolvedValue(linha());
    montar();
    enviar(...Array.from({ length: 22 }, (_, i) => arq(`n${i}.xml`)));
    await waitFor(() => expect(h.analisar).toHaveBeenCalledTimes(20));
    expect(await screen.findByTestId("nfe-aviso-envio")).toHaveTextContent(/até 20 arquivos por envio.*2 arquivos ficaram de fora/);
    expect(linhas()).toHaveLength(20);
  });

  it("XML acima de 1 MB é recusado na tela, sem chamar o servidor", async () => {
    montar();
    enviar(arq("grande.xml", 1_048_577));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByText(/passa de 1 MB/)).toBeInTheDocument();
    expect(h.analisar).not.toHaveBeenCalled();
  });

  it("lida em parte: destaca o campo não lido", async () => {
    h.analisar.mockResolvedValue(linha({ n: { qtd: null, nao: ["quantidade_t"] } }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "parcial");
    expect(within(l).getByText("Lida em parte")).toBeInTheDocument();
    expect(within(l).getByLabelText("Quantidade (t)")).toHaveValue("");
    expect(within(l).getByTestId("nfe-nao-lidos")).toHaveTextContent(/quantidade/i);
  });

  it("mostra os avisos da linha", async () => {
    h.analisar.mockResolvedValue(linha({ avisos: ["Nota emitida em ambiente de teste da Receita."] }));
    montar();
    enviar(arq("nota.xml"));
    expect(await screen.findByText("Nota emitida em ambiente de teste da Receita.")).toBeInTheDocument();
  });

  it("um pedido em aberto já vem escolhido, com usina e ligante só para ler", async () => {
    h.analisar.mockResolvedValue(linha());
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByLabelText("Pedido")).toHaveValue("ped-1");
    expect(within(l).getByTestId("nfe-usina")).toHaveTextContent("Usina Alfa");
    expect(within(l).getByTestId("nfe-ligante")).toHaveTextContent("CAP 50/70");
    expect(within(l).queryByLabelText("Ligante")).toBeNull();
    expect(within(l).queryByLabelText("Usina")).toBeNull();
  });

  it("vários pedidos: a pessoa escolhe; antes disso usina e ligante não aparecem", async () => {
    h.analisar.mockResolvedValue(linha({ pedidos: [PED, PED2] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    const select = within(l).getByLabelText("Pedido") as HTMLSelectElement;
    expect(select).toHaveValue("");
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["", "ped-1", "ped-2"]);
    expect(within(l).queryByTestId("nfe-usina")).toBeNull();
    fireEvent.change(select, { target: { value: "ped-2" } });
    expect(within(l).getByTestId("nfe-usina")).toHaveTextContent("Usina Beta");
    expect(within(l).getByTestId("nfe-ligante")).toHaveTextContent("CAP 30/45");
  });

  it("tanque só lista os da usina e do ligante do pedido escolhido", async () => {
    h.analisar.mockResolvedValue(linha({ pedidos: [PED, PED2] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.change(within(l).getByLabelText("Pedido"), { target: { value: "ped-2" } });
    const opcoes = within(within(l).getByLabelText("Tanque")).getAllByRole("option").map((o) => o.textContent);
    expect(opcoes).toContain("T-02");
    expect(opcoes).not.toContain("T-01");
  });

  it("não fala mais em cadastrar fornecedor novo ao gravar", async () => {
    h.analisar.mockResolvedValue(linha());
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l.textContent).not.toMatch(/será cadastrado/i);
    expect(within(l).getByTestId("nfe-fornecedor")).toHaveTextContent("Fornecedor homologado: Distribuidora Modelo Ltda.");
  });
});

describe("ImportarNotas — linha bloqueada", () => {
  const bloqueada = () =>
    linha({
      fornecedor: null,
      pedidos: [],
      bloqueio: "O CNPJ do emitente (12.345.678/0001-90) não está no cadastro de fornecedores.",
    });

  it("mostra a frase do bloqueio, sem campos de gravação, e fica fora de \"Gravar conferidas\"", async () => {
    h.analisar.mockResolvedValue(bloqueada());
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "bloqueada");
    expect(within(l).getByText("Bloqueada")).toBeInTheDocument();
    expect(within(l).getByTestId("nfe-bloqueio")).toHaveTextContent("não está no cadastro de fornecedores");
    expect(within(l).queryByLabelText("Quantidade (t)")).toBeNull();
    expect(screen.getByRole("button", { name: "Gravar conferidas" })).toBeDisabled();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("bloqueada não impede gravar as outras linhas", async () => {
    h.analisar.mockResolvedValueOnce(bloqueada()).mockResolvedValueOnce(linha());
    h.gravar.mockResolvedValue({ ok: true, notaId: "n-ok", acao: "criar", avisos: [] });
    montar();
    enviar(arq("a.xml"), arq("b.xml"));
    await waitFor(() => expect(linhas()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText("Lendo…")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(linhas()[1]).toHaveAttribute("data-situacao", "gravada"));
    expect(linhas()[0]).toHaveAttribute("data-situacao", "bloqueada");
  });
});

describe("ImportarNotas — destinatário", () => {
  const razaoDiferente = () =>
    linha({
      destinatario: { situacao: "nome_diferente", cnpj: "11444777000161", nomeNaNota: "Concessionaria Exemplo SA", nomeNaLista: "Concessionaria Exemplo Ltda" },
    });

  it("razão social diferente mostra os dois nomes e exige a confirmação para gravar", async () => {
    h.analisar.mockResolvedValue(razaoDiferente());
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByTestId("nfe-destinatario-nota")).toHaveTextContent("Concessionaria Exemplo SA");
    expect(within(l).getByTestId("nfe-destinatario-lista")).toHaveTextContent("Concessionaria Exemplo Ltda");
    const caixa = within(l).getByTestId("nfe-confirmar-destinatario");
    expect(caixa).not.toBeChecked();
    expect(within(l).getByText("Confirmo que esta nota é para Concessionaria Exemplo Ltda.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    expect(await within(l).findByText(MSG_CONFIRMAR_DESTINATARIO)).toBeInTheDocument();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("com a confirmação marcada grava e envia destinatario_confirmado", async () => {
    h.analisar.mockResolvedValue(razaoDiferente());
    h.gravar.mockResolvedValue({ ok: true, notaId: "n1", acao: "criar", avisos: [] });
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.click(within(l).getByTestId("nfe-confirmar-destinatario"));
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("destinatario_confirmado")).toBe("true");
  });

  it("nota repetida com razão social diferente: completar fica desativado até confirmar e então envia destinatario_confirmado", async () => {
    h.analisar.mockResolvedValue(
      linha({
        repetida: { id: "nota-9", numero: "123", criterio: "chave" as const, naObraAtiva: true, origem: "manual", diferencas: [] },
        pedidos: [],
        destinatario: { situacao: "nome_diferente", cnpj: "11444777000161", nomeNaNota: "Concessionaria Exemplo SA", nomeNaLista: "Concessionaria Exemplo Ltda" },
      })
    );
    h.gravar.mockResolvedValue({ ok: true, notaId: "nota-9", acao: "completar", avisos: [] });
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    const completar = within(l).getByRole("button", { name: "Completar a nota" });
    expect(completar).toBeDisabled();
    fireEvent.click(within(l).getByTestId("nfe-confirmar-destinatario"));
    expect(completar).toBeEnabled();
    fireEvent.click(completar);
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("acao")).toBe("completar");
    expect(fd.get("destinatario_confirmado")).toBe("true");
  });

  it("destinatário aceito não mostra confirmação nem manda destinatario_confirmado", async () => {
    h.analisar.mockResolvedValue(linha());
    h.gravar.mockResolvedValue({ ok: true, notaId: "n1", acao: "criar", avisos: [] });
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).queryByTestId("nfe-confirmar-destinatario")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    expect((h.gravar.mock.calls[0][0] as FormData).get("destinatario_confirmado")).toBeNull();
  });
});

describe("ImportarNotas — aviso de quantidade e de caminhão", () => {
  it("quantidade acima do que falta avisa, mas não impede gravar", async () => {
    h.analisar.mockResolvedValue(linha({ pedidos: [pedido({ faltaT: 20 })] }));
    h.gravar.mockResolvedValue({ ok: true, notaId: "n1", acao: "criar", avisos: [] });
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByTestId("nfe-aviso-quantidade")).toHaveTextContent("20");
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
  });

  it("quantidade dentro do que falta não mostra aviso", async () => {
    h.analisar.mockResolvedValue(linha({ pedidos: [pedido({ faltaT: 50 })] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).queryByTestId("nfe-aviso-quantidade")).toBeNull();
  });

  it("pedido com caminhão sem nota mostra o aviso do caminhão", async () => {
    h.analisar.mockResolvedValue(linha({ pedidos: [pedido({ aCaminhoSemNota: true })] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByTestId("nfe-aviso-caminhao")).toBeInTheDocument();
  });
});

describe("ImportarNotas — nota repetida", () => {
  const repetida = {
    id: "nota-9",
    numero: "123",
    criterio: "chave" as const,
    naObraAtiva: true,
    origem: "manual",
    diferencas: [{ campo: "Valor total", arquivo: "91.500,00", gravado: "90.000,00" }],
  };

  it("nota repetida que já veio de arquivo: sem \"Completar a nota\", com o texto, e \"Recusar\" fica", async () => {
    h.analisar.mockResolvedValue(linha({ repetida: { ...repetida, origem: "xml" }, pedidos: [] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "repetida");
    expect(within(l).queryByRole("button", { name: "Completar a nota" })).toBeNull();
    expect(within(l).getByRole("button", { name: "Recusar" })).toBeInTheDocument();
    expect(within(l).getByText("Esta nota já foi lançada por arquivo. Não há o que completar.")).toBeInTheDocument();
    expect(within(l).getByTestId("nfe-diferencas")).toBeInTheDocument();
  });

  it("nota repetida digitada à mão segue com \"Completar a nota\"", async () => {
    h.analisar.mockResolvedValue(linha({ repetida, pedidos: [] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByRole("button", { name: "Completar a nota" })).toBeInTheDocument();
    expect(within(l).queryByText(/já foi lançada por arquivo/)).toBeNull();
  });

  it("repetida com destinatário fora da lista: mostra a frase e não deixa completar", async () => {
    h.analisar.mockResolvedValue(linha({ repetida, pedidos: [], bloqueio: "O CNPJ do destinatário não está na lista de CNPJ aceitos da empresa." }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(within(l).getByTestId("nfe-bloqueio")).toHaveTextContent("lista de CNPJ aceitos");
    expect(within(l).getByRole("button", { name: "Completar a nota" })).toBeDisabled();
  });

  it("mostra as diferenças lado a lado e não oferece criar", async () => {
    h.analisar.mockResolvedValue(linha({ repetida, pedidos: [] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "repetida");
    expect(within(l).getByText("Repetida")).toBeInTheDocument();
    const t = within(l).getByTestId("nfe-diferencas");
    expect(within(t).getByText("Valor total")).toBeInTheDocument();
    expect(within(t).getByText("91.500,00")).toBeInTheDocument();
    expect(within(t).getByText("90.000,00")).toBeInTheDocument();
    expect(within(l).queryByLabelText("Quantidade (t)")).toBeNull();
    expect(screen.getByRole("button", { name: "Gravar conferidas" })).toBeDisabled();
  });

  it("nota de outra obra: avisa", async () => {
    h.analisar.mockResolvedValue(linha({ repetida: { ...repetida, naObraAtiva: false }, pedidos: [] }));
    montar();
    enviar(arq("nota.xml"));
    expect(await screen.findByText(/de outra obra/i)).toBeInTheDocument();
  });

  it('"Recusar" tira a linha sem chamar o servidor', async () => {
    h.analisar.mockResolvedValue(linha({ repetida, pedidos: [] }));
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.click(within(l).getByRole("button", { name: "Recusar" }));
    expect(screen.queryByTestId("nfe-linha")).toBeNull();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it('"Completar a nota" chama a action com acao=completar e o nota_id', async () => {
    h.analisar.mockResolvedValue(linha({ repetida, pedidos: [] }));
    h.gravar.mockResolvedValue({ ok: true, notaId: "nota-9", acao: "completar", avisos: [] });
    montar();
    const f = arq("nota.xml");
    enviar(f);
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.click(within(l).getByRole("button", { name: "Completar a nota" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("acao")).toBe("completar");
    expect(fd.get("nota_id")).toBe("nota-9");
    expect(fd.get("hash")).toBe("a".repeat(64));
    expect((fd.get("arquivo") as File).name).toBe("nota.xml");
    expect(fd.get("pedido_id")).toBeNull();
    expect(await within(l).findByRole("link", { name: /Ver a nota/ })).toHaveAttribute("href", "/nfe/nota-9");
  });

  it('"Completar a nota" em nota de outra obra: sem link "Ver a nota" (o detalhe daria página não encontrada), só o texto', async () => {
    h.analisar.mockResolvedValue(linha({ repetida: { ...repetida, naObraAtiva: false }, pedidos: [] }));
    h.gravar.mockResolvedValue({ ok: true, notaId: "nota-9", acao: "completar", avisos: [] });
    montar();
    enviar(arq("nota.xml"));
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.click(within(l).getByRole("button", { name: "Completar a nota" }));
    await waitFor(() => expect(l).toHaveAttribute("data-situacao", "gravada"));
    expect(within(l).queryByRole("link", { name: /Ver a nota/ })).toBeNull();
    expect(within(l).getByText("Nota completada em outra obra do mesmo cliente.")).toBeInTheDocument();
  });
});

describe("ImportarNotas — gravar", () => {
  async function prontas(n = 1, over: Partial<LinhaArquivoNfe> = {}) {
    h.analisar.mockResolvedValue(linha(over));
    montar();
    enviar(...Array.from({ length: n }, (_, i) => arq(`n${i}.xml`)));
    await waitFor(() => expect(linhas()).toHaveLength(n));
    await waitFor(() => expect(screen.queryByText("Lendo…")).toBeNull());
  }

  it("grava com o mesmo File, o hash e o pedido, e mostra o link da nota", async () => {
    await prontas();
    const l = linhas()[0];
    fireEvent.change(within(l).getByLabelText("Tanque"), { target: { value: "tq-1" } });
    h.gravar.mockResolvedValue({ ok: true, notaId: "nova-1", acao: "criar", avisos: [] });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("acao")).toBe("criar");
    expect(fd.get("hash")).toBe("a".repeat(64));
    expect((fd.get("arquivo") as File).name).toBe("n0.xml");
    expect(fd.get("pedido_id")).toBe("ped-1");
    expect(fd.get("tanque_id")).toBe("tq-1");
    expect(fd.get("quantidade_t")).toBe("30,5");
    for (const c of ["ligante_id", "usina_id", "fornecedor_id"]) expect(fd.has(c)).toBe(false);
    expect(await within(l).findByRole("link", { name: /Ver a nota/ })).toHaveAttribute("href", "/nfe/nova-1");
    expect(l).toHaveAttribute("data-situacao", "gravada");
  });

  it("linha com erro fica na lista com a frase do erro", async () => {
    await prontas(2);
    h.gravar
      .mockResolvedValueOnce({ ok: false, error: "Esta nota já foi lançada." })
      .mockResolvedValueOnce({ ok: true, notaId: "nova-2", acao: "criar", avisos: [] });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(linhas()[1]).toHaveAttribute("data-situacao", "gravada"));
    expect(linhas()[0]).toHaveAttribute("data-situacao", "erro");
    expect(within(linhas()[0]).getByText("Esta nota já foi lançada.")).toBeInTheDocument();
  });

  it("quantidade vazia não grava e diz o que falta", async () => {
    await prontas();
    const l = linhas()[0];
    fireEvent.change(within(l).getByLabelText("Quantidade (t)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    expect(await within(l).findByText(/quantidade em toneladas/i)).toBeInTheDocument();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("sem pedido escolhido não grava", async () => {
    await prontas(1, { pedidos: [PED, PED2] });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    expect(await within(linhas()[0]).findByText("Escolha o pedido de ligante desta nota.")).toBeInTheDocument();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("dois cliques seguidos não gravam duas vezes", async () => {
    await prontas();
    let fim: (v: unknown) => void = () => {};
    h.gravar.mockReturnValue(new Promise((r) => (fim = r)));
    const botao = screen.getByRole("button", { name: "Gravar conferidas" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: /Gravando/ })).toBeDisabled();
    fim({ ok: true, notaId: "x", acao: "criar", avisos: [] });
    await waitFor(() => expect(linhas()[0]).toHaveAttribute("data-situacao", "gravada"));
    expect(h.gravar).toHaveBeenCalledTimes(1);
  });

  it("falha de conexão na gravação vira erro na linha", async () => {
    await prontas();
    h.gravar.mockRejectedValue(new Error("rede"));
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    expect(await within(linhas()[0]).findByText(/Sem conexão/)).toBeInTheDocument();
  });
});

describe("ImportarNotas — só imagem", () => {
  const soImagem = () => {
    const l = linha({
      arquivo: "nota.pdf",
      tipo: "pdf",
      soImagem: true,
      avisos: ["O PDF não tem texto. Preencha à mão."],
      fornecedor: null,
      pedidos: [],
      destinatario: null,
      n: { numero: "", qtd: null },
    });
    l.nota.cabecalho.data_nf = null;
    return l;
  };

  it("pede número e data da nota e não grava sem eles", async () => {
    h.analisar.mockResolvedValue(soImagem());
    montar();
    enviar(arq("nota.pdf"));
    const l = await screen.findByTestId("nfe-linha");
    expect(l).toHaveAttribute("data-situacao", "so-imagem");
    expect(within(l).getByText("Só imagem")).toBeInTheDocument();
    expect(within(l).getByLabelText(/Número da nota/)).toHaveValue("");
    expect(within(l).getByLabelText(/Data da nota/)).toHaveValue("");
    fireEvent.change(within(l).getByLabelText("Fornecedor"), { target: { value: "f-1" } });
    fireEvent.change(within(l).getByLabelText("Quantidade (t)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    expect(await within(l).findByText(/número e a data da nota/i)).toBeInTheDocument();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("só imagem pede o fornecedor (só os homologados) e mostra os pedidos dele", async () => {
    h.analisar.mockResolvedValue(soImagem());
    montar({ pedidos: [PED, PED2, pedido({ id: "ped-3", fornecedorId: "f-2", numero: 9 })] });
    enviar(arq("nota.pdf"));
    const l = await screen.findByTestId("nfe-linha");
    const forn = within(l).getByLabelText("Fornecedor") as HTMLSelectElement;
    expect(Array.from(forn.options).map((o) => o.value)).toEqual(["", "f-1", "f-2"]);
    expect(within(l).getByLabelText("Pedido")).toBeDisabled();
    fireEvent.change(forn, { target: { value: "f-1" } });
    const pedidos = within(l).getByLabelText("Pedido") as HTMLSelectElement;
    expect(Array.from(pedidos.options).map((o) => o.value)).toEqual(["", "ped-1", "ped-2"]);
  });

  it("só imagem sem fornecedor escolhido não grava e pede o fornecedor", async () => {
    h.analisar.mockResolvedValue(soImagem());
    montar();
    enviar(arq("nota.pdf"));
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.change(within(l).getByLabelText("Quantidade (t)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    expect(await within(l).findByText("Escolha o fornecedor.")).toBeInTheDocument();
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("com fornecedor, pedido, número e data envia os campos digitados", async () => {
    h.analisar.mockResolvedValue(soImagem());
    h.gravar.mockResolvedValue({ ok: true, notaId: "n-img", acao: "criar", avisos: [] });
    montar({ pedidos: [PED] });
    enviar(arq("nota.pdf"));
    const l = await screen.findByTestId("nfe-linha");
    fireEvent.change(within(l).getByLabelText("Fornecedor"), { target: { value: "f-1" } });
    expect(within(l).getByLabelText("Pedido")).toHaveValue("ped-1");
    fireEvent.change(within(l).getByLabelText("Quantidade (t)"), { target: { value: "10" } });
    fireEvent.change(within(l).getByLabelText(/Número da nota/), { target: { value: "987" } });
    fireEvent.change(within(l).getByLabelText(/Data da nota/), { target: { value: "2026-11-06" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar conferidas" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    const fd = h.gravar.mock.calls[0][0] as FormData;
    expect(fd.get("numero")).toBe("987");
    expect(fd.get("data_nf")).toBe("2026-11-06");
    expect(fd.get("quantidade_t")).toBe("10");
    expect(fd.get("pedido_id")).toBe("ped-1");
    expect(fd.has("fornecedor_id")).toBe(false);
  });
});
