import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

/**
 * Página /pavimento/[id]: resumo por parâmetro, sentido e faixa; segmentos com km nas duas referências, limite com fonte e
 * situação em palavras; cargas com cancelar. Rodovia inventada BR-999/BA.
 */
const h = vi.hoisted(() => ({
  campanha: null as unknown,
  pode: true,
  resumo: [] as unknown[],
  cargas: [] as unknown[],
  leituras: [] as unknown[],
  filtros: [] as Record<string, unknown>[],
  consultas: vi.fn(),
  falha: false,
  cancelar: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  podeEscreverConcessao: async () => h.pode,
}));
vi.mock("@/lib/pavimento/monitoracao/queries", () => ({
  getCampanha: async () => {
    h.consultas();
    if (h.falha) throw new Error("getCampanha");
    return h.campanha;
  },
  getResumo: async () => h.resumo,
  listCargas: async () => h.cargas,
  listLeituras: async (_id: string, filtro: Record<string, unknown>) => {
    h.filtros.push(filtro);
    return h.leituras;
  },
}));
vi.mock("@/lib/pavimento/monitoracao/actions", () => ({ cancelarCargaAction: (fd: FormData) => h.cancelar(fd) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: h.refresh, push: h.push }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import DetalhePagina from "../[id]/page";

const ID = "00000000-0000-0000-0000-0000000000c1";
const CAMPANHA = {
  id: ID,
  projeto_id: "p1",
  nome: "Campanha de verão",
  executora: "Executora Exemplo",
  contrato_numero: "CT-1",
  data_ini: "2027-03-01",
  data_fim: "2027-03-15",
  observacao: null,
  criado_em: "2027-03-16T10:00:00Z",
};
const RESUMO = {
  campanha_id: ID,
  parametro: "IRI",
  rodovia: "BR-999",
  uf: "BA",
  sentido: "crescente",
  pista: "principal",
  faixa: "1",
  km_lidos: 10,
  km_atende: 6,
  km_em_risco: 1,
  km_nao_atende: 2,
  km_sem_leitura: 0.5,
  km_sem_limite: 0.5,
  extensao_minima_pct: null,
};
const LEITURA = {
  id: "l1",
  carga_id: "k1",
  aba: "Leituras",
  linha: 2,
  rodovia: "BR-999",
  uf: "BA",
  sentido: "crescente",
  pista: "principal",
  faixa: "1",
  km_origem_ini: 29.011,
  km_origem_fim: 29.011,
  trecho_snv: "999BBA0010",
  km_snv_ini: 29.011,
  km_snv_fim: 29.011,
  km_per_ini: 29.113,
  km_per_fim: 29.113,
  metodo_km: "coordenada",
  afastamento_m: 3,
  parametro: "IRI",
  valor: 3.2,
  detalhe: null,
  medido_em: "2027-03-02",
  observacao: null,
  extensao_km: 0,
  limite: 2.7,
  limite_fonte: "Contrato, anexo de exemplo",
  limite_extensao_minima_pct: null,
  situacao: "nao_atende",
  alerta: false,
};
const CARGA = {
  id: "k1",
  projeto_id: "p1",
  campanha_id: ID,
  arquivo_nome: "iri-verao.xlsx",
  formato: "iri",
  referencia_km: "SNV",
  criado_em: "2027-03-16T10:00:00Z",
  cancelado_em: null,
  cancelamento_motivo: null,
};
const TRECHO = { parametro: "IRI", rodovia: "BR-999", uf: "BA", sentido: "crescente", pista: "principal", faixa: "1" };

const muitas = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ ...LEITURA, id: `l${i}`, km_per_ini: 100 + i, km_per_fim: 100 + i, km_snv_ini: 90 + i, km_snv_fim: 90 + i }));

async function abrir(busca: Record<string, string> = {}) {
  return render(await DetalhePagina({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve(busca) }));
}

beforeEach(() => {
  h.campanha = CAMPANHA;
  h.pode = true;
  h.resumo = [RESUMO];
  h.cargas = [CARGA];
  h.leituras = [LEITURA];
  h.falha = false;
  h.filtros = [];
  h.consultas.mockReset();
  h.cancelar.mockReset();
  h.cancelar.mockResolvedValue({ ok: true });
  h.refresh.mockReset();
  h.push.mockReset();
});

describe("página /pavimento/[id]", () => {
  it("resumo: km por situação em colunas com nome, e link para ver os segmentos do trecho", async () => {
    await abrir();
    const linha = screen.getByRole("row", { name: /Irregularidade longitudinal/ });
    expect(within(linha).getByText("BR-999/BA")).toBeInTheDocument();
    expect(within(linha).getByText("Crescente")).toBeInTheDocument();
    for (const t of ["Atende", "Em risco", "Não atende", "Sem leitura", "Sem limite"]) {
      expect(screen.getByRole("columnheader", { name: new RegExp(t) })).toBeInTheDocument();
    }
    const ver = within(linha).getByRole("link", { name: /ver segmentos/i });
    expect(ver.getAttribute("href")).toContain("parametro=IRI");
    expect(ver.getAttribute("href")).toContain("rodovia=BR-999");
  });

  it("principal e marginal na mesma faixa: duas linhas, dois links e os segmentos não se misturam", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    h.resumo = [RESUMO, { ...RESUMO, pista: "marginal", km_lidos: 3 }];
    const principal = { ...LEITURA, id: "lp", pista: "principal", km_per_ini: 10, km_per_fim: 10.2 };
    const marginal = { ...LEITURA, id: "lm", pista: "marginal", km_per_ini: 50, km_per_fim: 50.2 };
    h.leituras = [principal, marginal];
    await abrir();
    const links = screen.getAllByRole("link", { name: /ver segmentos/i });
    expect(links).toHaveLength(2);
    const hrefs = links.map((a) => a.getAttribute("href"));
    expect(new Set(hrefs).size).toBe(2);
    expect(hrefs.some((x) => x?.includes("pista=principal"))).toBe(true);
    expect(hrefs.some((x) => x?.includes("pista=marginal"))).toBe(true);
    expect(erro.mock.calls.flat().join(" ")).not.toMatch(/same key|duplicate|unique "key"/i);
    erro.mockRestore();
  });

  it("trecho pedido com a pista marginal: a consulta dos segmentos leva a pista e só a linha do resumo dela vale", async () => {
    h.resumo = [RESUMO, { ...RESUMO, pista: "marginal" }];
    h.leituras = [{ ...LEITURA, pista: "marginal" }];
    await abrir({ ...TRECHO, pista: "marginal" });
    expect(h.filtros).toEqual([expect.objectContaining({ pista: "marginal", faixa: "1", rodovia: "BR-999" })]);
    expect(screen.getByText("1 segmento neste trecho")).toBeInTheDocument();
    expect(screen.getByText(/faixa 1, pista marginal|pista marginal/i)).toBeInTheDocument();
  });

  it("endereço sem pista não escolhe trecho (a pista faz parte da chave)", async () => {
    await abrir({ parametro: "IRI", rodovia: "BR-999", uf: "BA", sentido: "crescente", faixa: "1" });
    expect(screen.getByText(/escolha um trecho no resumo/i)).toBeInTheDocument();
    expect(h.filtros).toEqual([]);
  });

  it("sem trecho escolhido: pede para escolher, sem tabela de segmentos", async () => {
    await abrir();
    expect(screen.getByText(/escolha um trecho no resumo/i)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /segmentos/i })).toBeNull();
  });

  it("segmento mostra o km nas duas referências, o valor, o limite com a fonte e a situação em palavras", async () => {
    await abrir(TRECHO);
    const linha = screen.getByRole("row", { name: /29,113/ });
    expect(within(linha).getByText("km 29,113 PER / 29,011 SNV")).toBeInTheDocument();
    expect(within(linha).getByText("3,20")).toBeInTheDocument();
    expect(within(linha).getByText("2,70")).toBeInTheDocument();
    expect(within(linha).getByText("Contrato, anexo de exemplo")).toBeInTheDocument();
    expect(within(linha).getByText("Não atende")).toBeInTheDocument();
  });

  it("segmento com extensão mostra o intervalo nas duas referências", async () => {
    h.leituras = [{ ...LEITURA, km_per_ini: 29.113, km_per_fim: 29.313, km_snv_ini: 29.011, km_snv_fim: 29.211 }];
    await abrir(TRECHO);
    expect(screen.getByText("km 29,113 a 29,313 PER / 29,011 a 29,211 SNV")).toBeInTheDocument();
  });

  it("cada situação aparece com palavra, não só com cor", async () => {
    h.leituras = ["atende", "em_risco", "nao_atende", "sem_leitura", "sem_limite"].map((s, i) => ({ ...LEITURA, id: `l${i}`, situacao: s, km_per_ini: 30 + i, km_per_fim: 30 + i }));
    await abrir(TRECHO);
    const tabela = screen.getByRole("region", { name: /segmentos/i });
    for (const t of ["Atende", "Em risco", "Não atende", "Sem leitura", "Sem limite"]) expect(within(tabela).getByText(t)).toBeInTheDocument();
  });

  it("segmento sem leitura mostra a observação que veio da planilha", async () => {
    h.leituras = [{ ...LEITURA, valor: null, situacao: "sem_leitura", observacao: "Pista fechada para obra", limite: null, limite_fonte: null }];
    await abrir(TRECHO);
    const linha = screen.getByRole("row", { name: /29,113/ });
    expect(within(linha).getByText("Pista fechada para obra")).toBeInTheDocument();
    expect(within(linha).getByText("Sem leitura")).toBeInTheDocument();
  });

  it("segmentos paginados de 100 em 100, com o total e o link de página preservando o trecho", async () => {
    h.leituras = muitas(250);
    await abrir(TRECHO);
    const tabela = screen.getByRole("region", { name: /segmentos/i });
    expect(within(tabela).getAllByRole("row")).toHaveLength(101); // cabeçalho + 100
    expect(screen.getByText(/1–100 de 250/)).toBeInTheDocument();
    expect(screen.getByText("250 segmentos neste trecho")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /próxima/i }));
    const url = h.push.mock.calls[0][0] as string;
    expect(url).toContain(`/pavimento/${ID}?`);
    expect(url).toContain("pagina=2");
    expect(url).toContain("parametro=IRI");
    expect(url).toContain("rodovia=BR-999");
    expect(url.endsWith("#segmentos")).toBe(true);
  });

  it("página 3 mostra a fatia final; página inválida, zero, negativa ou além do fim cai numa página válida", async () => {
    h.leituras = muitas(250);
    const { unmount } = await abrir({ ...TRECHO, pagina: "3" });
    expect(screen.getByText(/201–250 de 250/)).toBeInTheDocument();
    unmount();
    for (const [pagina, esperado] of [["0", /1–100 de 250/], ["-2", /1–100 de 250/], ["abc", /1–100 de 250/], ["99", /201–250 de 250/]] as const) {
      const r = await abrir({ ...TRECHO, pagina });
      expect(screen.getByText(esperado)).toBeInTheDocument();
      r.unmount();
    }
  });

  it("trecho pequeno mostra o total de segmentos e não tem paginação", async () => {
    await abrir(TRECHO);
    expect(screen.getByText("1 segmento neste trecho")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /próxima/i })).toBeNull();
  });

  it("trecho que não está no resumo é ignorado", async () => {
    await abrir({ ...TRECHO, rodovia: "BR-000" });
    expect(screen.getByText(/escolha um trecho no resumo/i)).toBeInTheDocument();
  });

  it("gestor vê 'Importar leituras' e 'Cancelar carga'", async () => {
    await abrir();
    expect(screen.getByRole("link", { name: /importar leituras/i })).toHaveAttribute("href", `/pavimento/${ID}/importar`);
    expect(screen.getByRole("button", { name: /cancelar carga/i })).toBeInTheDocument();
  });

  it("leitor não vê 'Importar leituras' nem 'Cancelar carga', mas vê as cargas", async () => {
    h.pode = false;
    await abrir();
    expect(screen.queryByRole("link", { name: /importar leituras/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /cancelar/i })).toBeNull();
    expect(screen.getByText("iri-verao.xlsx")).toBeInTheDocument();
  });

  it("carga cancelada mostra o motivo e não tem botão de cancelar", async () => {
    h.cargas = [{ ...CARGA, cancelado_em: "2027-03-20T12:00:00Z", cancelamento_motivo: "Arquivo da campanha errada" }];
    await abrir();
    expect(screen.getByText(/cancelada em 20\/03\/2027/i)).toBeInTheDocument();
    expect(screen.getByText(/Arquivo da campanha errada/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancelar carga/i })).toBeNull();
  });

  it("cancelar carga pede o motivo e manda carga e motivo para a action", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: /cancelar carga/i }));
    fireEvent.change(await screen.findByLabelText(/motivo do cancelamento/i), { target: { value: "Arquivo errado" } });
    fireEvent.click(screen.getByRole("button", { name: /^cancelar carga$/i }));
    await waitFor(() => expect(h.cancelar).toHaveBeenCalled());
    const fd = h.cancelar.mock.calls[0][0] as FormData;
    expect(fd.get("cargaId")).toBe("k1");
    expect(fd.get("motivo")).toBe("Arquivo errado");
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it("erro de leitura mostra o estado de erro, nunca tabelas vazias", async () => {
    h.falha = true;
    await abrir();
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível ler/i);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("id que não é UUID vira página não encontrada, sem consultar o banco", async () => {
    await expect(DetalhePagina({ params: Promise.resolve({ id: "abc" }), searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.consultas).not.toHaveBeenCalled();
  });

  it("carga do formato padrão aparece com rótulo legível, não com o código", async () => {
    h.cargas = [{ ...CARGA, formato: "padrao" }];
    await abrir();
    expect(screen.getByText(/Planilha padrão/)).toBeInTheDocument();
    expect(screen.queryByText(/PADRAO/)).toBeNull();
  });

  it("segmento sem limite usa a mesma palavra do selo: 'Sem limite'", async () => {
    h.leituras = [{ ...LEITURA, limite: null, limite_fonte: null, situacao: "sem_limite" }];
    await abrir(TRECHO);
    expect(screen.queryByText(/sem limite contratual/i)).toBeNull();
    expect(screen.getAllByText("Sem limite").length).toBeGreaterThanOrEqual(2);
  });

  it("campanha que não existe ou a RLS esconde vira página não encontrada", async () => {
    h.campanha = null;
    await expect(abrir()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("sem cargas: diz o próximo passo", async () => {
    h.cargas = [];
    h.resumo = [];
    await abrir();
    expect(screen.getByText(/nenhuma carga nesta campanha/i)).toBeInTheDocument();
  });
});
