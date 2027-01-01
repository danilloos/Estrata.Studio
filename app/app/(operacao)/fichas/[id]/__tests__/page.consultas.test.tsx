/**
 * Idas ao banco da página `/fichas/[id]`. O servidor e o banco ficam longe um do outro: cada ida em série custa
 * cerca de 200 ms. O teste usa um cliente falso em que cada leitura leva 200 ms de relógio virtual e conta:
 *   - o total de idas (tabela ou função chamada);
 *   - a profundidade em série (relógio virtual final / 200 ms): quantas esperas uma depois da outra.
 * O `cache()` do React (por pedido) é imitado por uma memória apagada a cada pedido, porque fora de uma tela do
 * servidor o React não guarda nada.
 *
 * A segunda parte mede o pedido inteiro: o layout `(operacao)` e depois a página (o Next só desenha a página depois
 * que o layout termina), com a mesma memória de pedido, e confere que cada decisão de acesso e cada redirecionamento
 * do layout e da página continua igual (sem cookie, sem obra, laboratório, sem relatórios, erro no banco).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const OBRA = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const PROJETO = "33333333-3333-4333-8333-333333333333";
const ATRASO_MS = 200;

const h = vi.hoisted(() => ({
  memorias: [] as Map<string, unknown>[],
  idas: [] as string[],
  papel: "operador" as "operador" | "laboratorio",
  fichaStatus: "rascunho",
  fichaNula: false,
  assinada: false,
  podeVerFichas: true,
  semCookie: false,
  caminho: "/fichas/f1" as string | null,
  /** Nome da RPC que responde com erro (erro nega). */
  rpcComErro: null as string | null,
  temObra: true,
  verRelatorios: true,
}));

vi.mock("react", async (original) => {
  const real = await original<typeof import("react")>();
  const cache = <A extends unknown[], R>(fn: (...a: A) => R) => {
    const memoria = new Map<string, unknown>();
    h.memorias.push(memoria);
    return (...a: A): R => {
      const chave = JSON.stringify(a);
      if (!memoria.has(chave)) memoria.set(chave, fn(...a));
      return memoria.get(chave) as R;
    };
  };
  return { ...real, cache, default: { ...real, cache } };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "pavicycle_obra_id" && !h.semCookie ? { value: OBRA } : undefined) }),
  headers: async () => ({ get: (n: string) => (n === "x-pathname" ? h.caminho : null) }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: {} }));
vi.mock("../grade/GradeFichaPanel", () => ({ GradeFichaPanel: () => null }));
vi.mock("../FichaDetalhe", () => ({ FichaDetalhe: () => null }));
vi.mock("../HistoricoDecisoes", () => ({ HistoricoDecisoes: () => null }));
vi.mock("../EquipamentosLaboratorio", () => ({ EquipamentosLaboratorio: () => null }));
vi.mock("@/components/shell/Shell", () => ({ Shell: () => null }));
vi.mock("@/components/shell/GuardaRotaLaboratorio", () => ({ GuardaRotaLaboratorio: () => null }));
vi.mock("@/components/shell/PodeEscreverLaboratorio", () => ({ PodeEscreverLaboratorio: () => null }));
vi.mock("@/components/ui/ConnectivityPortal", () => ({ ConnectivityPortal: () => null }));

function fichaLinha() {
  return {
    id: "f1", unique_id: "U-1", codigo_exibicao: "PCS-1", fe_code: "FE20", familia: "misturas", variante: null,
    unidade: "U", obra: "Obra Exemplo", rodovia: null, pista: null, registro_num: null, estaca_km: "1+000",
    faixa: null, posicao: null, hora_ensaio: null, contrato: "C", data_coleta: "2031-08-01", data_ensaio: "2031-08-02",
    atributos: {}, resultado_bruto: {}, resultado_calc: null, limites_aplicados: null, inconsistencias: null,
    status: h.fichaStatus, parecer: null, versao: 1, motivo_reprovacao: null,
    coletado_por: null, ensaiado_por: null, validado_por: null, validado_em: null,
    ensaio_id: null, projeto_dosagem_id: "d1", lote_usinagem_id: "lote-atual", nfe_id: null, nfe: null,
    criado_por: USER, criado_em: "2031-08-01T00:00:00Z", atualizado_em: "2031-08-01T00:00:00Z",
  };
}

function rpcResposta(nome: string): unknown {
  const lab = h.papel === "laboratorio";
  switch (nome) {
    case "eh_so_laboratorio": return lab;
    case "user_has_obra": return !lab && h.temObra;
    case "pode_ver_relatorios": return !lab && h.verRelatorios;
    case "usuario_aceitou_politica_vigente": return true;
    case "pode_ver_fichas": return h.podeVerFichas;
    case "pode_preencher_ficha": return true;
    case "pode_escrever_obra": return !lab;
    case "is_tenant_admin": return false;
    case "user_is_gestor_for_obra": return !lab;
    case "ficha_assinatura_situacao":
      return { assinatura: h.assinada ? { nome: "Fulano", funcao: "Laboratorista responsável", laboratorio: "Lab", em: "2031-08-02T00:00:00Z" } : null, anulada: false, pode_assinar: false, falta: null, laboratorios: [], responsaveis: ["Fulano"], resolvem: [] };
    case "ficha_decisao_desde": return "2031-01-01T00:00:00Z";
    default: return null;
  }
}

function tabelaResposta(tabela: string, colunas: string): unknown {
  switch (tabela) {
    case "ficha_en_saio":
      if (colunas.includes("gmm:")) return []; // DECISÃO-474: ensaios de densidade máxima validados
      if (colunas.includes("fe_code")) return h.fichaNula ? null : fichaLinha();
      return { obra_id: OBRA };
    case "ficha_equipamento": return h.papel === "laboratorio" ? [{ equipamento_id: "e1" }] : [];
    case "vw_laboratorio_equipamento": return [{ id: "e1", codigo: "EQ", descricao: "Estufa", ativo: true }];
    case "projeto_dosagem_curva":
    case "vw_laboratorio_projeto_dosagem_curva": return [];
    case "ficha_decisao": return [{ id: "d", de_status: "rascunho", para_status: "em_coleta", justificativa: null, feito_por: USER, origem: "app", feito_em: "2031-08-01" }];
    case "ficha_emissao": return [{ id: "m", ficha_status: "rascunho", ficha_versao: 1, emitido_por: USER, emitido_em: "2031-08-01" }];
    case "ficha_en_saio_versao": return [{ id: "v", versao: 1, atributos: {}, resultado_bruto: {}, resultado_calc: null, alterado_por: USER, alterado_em: "2031-08-01", motivo: null }];
    case "app_user": return [{ id: USER, nome: "Fulano", is_tenant_admin: false }];
    case "projeto_membership": return [{ projeto_id: PROJETO, role: "gestor" }];
    case "obra":
      return [{ id: OBRA, nome: "Obra Exemplo", codigo: "OE", projeto_id: PROJETO, projeto: { nome: "Concessão Exemplo", codigo: "CE" } }];
    case "obra_faixa": return [{ obra_id: OBRA, ordem: 1, rodovia: "BR-000", km_inicial: 1, km_final: 2, projeto_id: PROJETO }];
    case "tenant": return [{ id: "t1", nome: "Cliente Exemplo", logo_url: null }];
    default: return [];
  }
}

function espera<T>(valor: T): Promise<T> {
  return new Promise((res) => setTimeout(() => res(valor), ATRASO_MS));
}

function construtor(tabela: string) {
  let colunas = "";
  const unico = { v: false };
  const b: Record<string, unknown> = {};
  const resolver = () => {
    const dados = tabelaResposta(tabela, colunas);
    if (unico.v) return { data: Array.isArray(dados) ? (dados[0] ?? null) : dados, error: null };
    return { data: dados === null ? null : Array.isArray(dados) ? dados : [dados], error: null };
  };
  for (const m of ["select", "eq", "is", "in", "or", "order", "limit", "neq", "gte", "lte", "range"]) {
    b[m] = (...a: unknown[]) => {
      if (m === "select") colunas = String(a[0] ?? "");
      return b;
    };
  }
  b.maybeSingle = () => {
    unico.v = true;
    return b;
  };
  b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
    h.idas.push(`from:${tabela}`);
    return espera(resolver()).then(res, rej);
  };
  return b;
}

const cliente = {
  from: (tabela: string) => construtor(tabela),
  rpc: (nome: string) => {
    h.idas.push(`rpc:${nome}`);
    if (h.rpcComErro === nome) return espera({ data: null, error: { message: "falhou", code: "XX000" } });
    return espera({ data: rpcResposta(nome), error: null });
  },
  auth: { getUser: async () => ({ data: { user: { id: USER, email: "u@exemplo.com.br" } }, error: null }) },
};
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => cliente }));

import FichaDetalhePage from "../page";
import OperacaoLayout from "../../../layout";

async function abrir(): Promise<{ arvore: unknown; idas: string[]; profundidade: number }> {
  h.memorias.forEach((m) => m.clear());
  h.idas.length = 0;
  const inicio = Date.now();
  const execucao = FichaDetalhePage({ params: Promise.resolve({ id: "f1" }) });
  const resultado = execucao.then(
    (v) => ({ ok: true as const, v }),
    (e: unknown) => ({ ok: false as const, e })
  );
  await vi.runAllTimersAsync();
  const fim = await resultado;
  const profundidade = Math.round((Date.now() - inicio) / ATRASO_MS);
  if (!fim.ok) throw Object.assign(fim.e as Error, { idas: [...h.idas], profundidade });
  return { arvore: fim.v, idas: [...h.idas], profundidade };
}

function propsDoPainel(arvore: unknown): Record<string, unknown> {
  const filhos = (arvore as { props: { children: { type: unknown; props: Record<string, unknown> }[] } }).props.children;
  return filhos.find((f) => f?.props && "soLaboratorio" in f.props)!.props;
}

beforeEach(() => {
  vi.useFakeTimers();
  h.papel = "operador";
  h.fichaStatus = "rascunho";
  h.fichaNula = false;
  h.assinada = false;
  h.podeVerFichas = true;
  h.semCookie = false;
  h.caminho = "/fichas/f1";
  h.rpcComErro = null;
  h.temObra = true;
  h.verRelatorios = true;
});
afterEach(() => vi.useRealTimers());

describe("página da ficha — idas ao banco", () => {
  it("operador (FE20): poucas idas e poucas em série", async () => {
    const { arvore, idas, profundidade } = await abrir();
    console.info(`[operador] idas=${idas.length} serie=${profundidade}\n${idas.join("\n")}`);
    const p = propsDoPainel(arvore);
    expect(p.soLaboratorio).toBe(false);
    expect(p.podeValidar).toBe(true);
    expect(p.podeDescartar).toBe(true);
    expect(p.loteEditavel).toBe(true);
    expect(p.exportDisponivel).toBe(false); // 0259: o PDF só sai assinado
    expect(p.destinosPermitidos).toBeUndefined();
    expect(p.lotesOpcoes).toEqual([]);
    expect(p.gmmOpcoes).toEqual([]);
    expect(p.tracosOpcoes).toEqual([]);
    expect(Object.keys(p.limitesConfig as object).length).toBeGreaterThan(0);
    expect(idas.length).toBeLessThanOrEqual(31); // antes: 41; 23 + densidade máxima (ensaios, obra e traços) + amostra (a da ficha e as da obra) + assinatura (situação e lista) + marca de atraso
    expect(profundidade).toBeLessThanOrEqual(6); // antes: 16
  });

  it("laboratório (FE20): poucas idas e poucas em série", async () => {
    h.papel = "laboratorio";
    const { arvore, idas, profundidade } = await abrir();
    console.info(`[laboratorio] idas=${idas.length} serie=${profundidade}\n${idas.join("\n")}`);
    const p = propsDoPainel(arvore);
    expect(p.soLaboratorio).toBe(true);
    expect(p.podeValidar).toBe(false);
    expect(p.podeDescartar).toBe(true);
    expect(p.loteEditavel).toBe(true);
    expect(p.exportDisponivel).toBe(false);
    expect(p.destinosPermitidos).toEqual(["em_coleta", "em_ensaio", "descartado"]);
    expect(idas.length).toBeLessThanOrEqual(27); // antes: 53; 21 + densidade máxima (ensaios e traços) + amostra (a da ficha e as da obra) + assinatura (situação e lista)
    expect(profundidade).toBeLessThanOrEqual(5); // antes: 25
  });

  it("em ensaio: validar, reprovar e PDF só depois da assinatura (0259); leitura que falhou não libera", async () => {
    h.fichaStatus = "em_ensaio";
    const sem = propsDoPainel((await abrir()).arvore);
    expect(sem.destinosPermitidos).not.toContain("validado");
    expect(sem.destinosPermitidos).not.toContain("reprovado");
    expect(sem.destinosPermitidos).toContain("rascunho");
    h.assinada = true;
    const com = propsDoPainel((await abrir()).arvore);
    expect(com.destinosPermitidos).toBeUndefined();
    expect(com.exportDisponivel).toBe(true);
    h.rpcComErro = "ficha_assinatura_situacao";
    const falhou = propsDoPainel((await abrir()).arvore);
    expect(falhou.destinosPermitidos).not.toContain("validado");
    expect(falhou.exportDisponivel).toBe(false);
  });

  it("laboratório sem permissão para ver fichas: notFound, nada vai para a tela", async () => {
    h.papel = "laboratorio";
    h.podeVerFichas = false;
    await expect(abrir()).rejects.toThrow("NOT_FOUND");
  });

  it("ficha inexistente: notFound (operador e laboratório)", async () => {
    h.fichaNula = true;
    await expect(abrir()).rejects.toThrow("NOT_FOUND");
    h.papel = "laboratorio";
    await expect(abrir()).rejects.toThrow("NOT_FOUND");
  });
});

/** Roda uma etapa do pedido com o relógio virtual: devolve o resultado e quantas esperas de 200 ms ela levou. */
async function etapa<T>(fn: () => Promise<T>): Promise<{ v: T; serie: number }> {
  const inicio = Date.now();
  const r = fn().then(
    (v) => ({ ok: true as const, v }),
    (e: unknown) => ({ ok: false as const, e })
  );
  await vi.runAllTimersAsync();
  const fim = await r;
  if (!fim.ok) throw fim.e;
  return { v: fim.v, serie: Math.round((Date.now() - inicio) / ATRASO_MS) };
}

/** O pedido inteiro, como o Next o desenha: layout `(operacao)` e, só quando ele termina, a página. */
async function abrirPedido() {
  h.memorias.forEach((m) => m.clear());
  h.idas.length = 0;
  const layout = await etapa(() => OperacaoLayout({ children: null }));
  const idasDoLayout = [...h.idas];
  const pagina = await etapa(() => FichaDetalhePage({ params: Promise.resolve({ id: "f1" }) }));
  return { arvore: pagina.v, idas: [...h.idas], idasDoLayout, serieLayout: layout.serie, serie: layout.serie + pagina.serie };
}

describe("pedido inteiro (layout + página) — idas ao banco", () => {
  it("operador (FE20): profundidade em série do layout e do pedido", async () => {
    const r = await abrirPedido();
    console.info(`[pedido operador] idas=${r.idas.length} layout=${r.serieLayout} serie=${r.serie}\n${r.idas.join("\n")}`);
    const p = propsDoPainel(r.arvore);
    expect(p.soLaboratorio).toBe(false);
    expect(p.podeValidar).toBe(true);
    expect(r.serieLayout).toBeLessThanOrEqual(3); // antes: 5
    expect(r.serie).toBeLessThanOrEqual(6); // antes: 10
  });

  it("a pergunta de relatórios sai junto com as do layout e a página a acha pronta (uma ida só)", async () => {
    const r = await abrirPedido();
    expect(r.idasDoLayout).toContain("rpc:pode_ver_relatorios");
    expect(r.idas.filter((i) => i === "rpc:pode_ver_relatorios")).toHaveLength(1);
    expect(r.idas.filter((i) => i === "rpc:user_has_obra")).toHaveLength(1);
    expect(r.idas.filter((i) => i === "rpc:eh_so_laboratorio")).toHaveLength(1);
    expect(r.idas.filter((i) => i === "from:usina_obra")).toHaveLength(1);
  });

  it("laboratório (FE20): profundidade em série do pedido", async () => {
    h.papel = "laboratorio";
    h.semCookie = true;
    const r = await abrirPedido();
    console.info(`[pedido laboratorio] idas=${r.idas.length} layout=${r.serieLayout} serie=${r.serie}`);
    expect(propsDoPainel(r.arvore).soLaboratorio).toBe(true);
    expect(r.serieLayout).toBeLessThanOrEqual(3); // antes: 4 (o piso é a leitura das obras: 2 idas em série)
    expect(r.serie).toBeLessThanOrEqual(7); // antes: 8
    expect(r.idasDoLayout).not.toContain("rpc:pode_ver_relatorios"); // sem cookie de obra, nada a aquecer
  });

  it("fora da tela de uma ficha o layout não pergunta relatórios (só a página pergunta, se for o caso)", async () => {
    h.caminho = "/fichas/nova";
    const r = await abrirPedido();
    expect(r.idasDoLayout).not.toContain("rpc:pode_ver_relatorios");
  });
});

describe("pedido inteiro — decisões de acesso e redirecionamentos continuam iguais", () => {
  it("sem cookie de obra: layout manda para /obras", async () => {
    h.semCookie = true;
    await expect(abrirPedido()).rejects.toThrow("REDIRECT /obras");
  });

  it("cookie de obra que o usuário não tem: layout manda para /obras", async () => {
    h.temObra = false;
    await expect(abrirPedido()).rejects.toThrow("REDIRECT /obras");
  });

  it("erro na RPC user_has_obra nega: /obras", async () => {
    h.rpcComErro = "user_has_obra";
    await expect(abrirPedido()).rejects.toThrow("REDIRECT /obras");
  });

  it("sem 'ver relatórios': o layout passa e a página manda para /home com o aviso", async () => {
    h.verRelatorios = false;
    await expect(abrirPedido()).rejects.toThrow(/^REDIRECT \/home\?aviso=/);
  });

  it("erro na RPC pode_ver_relatorios nega (a RPC existe, o erro não é de função ausente): /home com o aviso", async () => {
    h.rpcComErro = "pode_ver_relatorios";
    await expect(abrirPedido()).rejects.toThrow(/^REDIRECT \/home\?aviso=/);
  });

  it("obra sem acesso vale antes de relatórios: /obras, não /home", async () => {
    h.temObra = false;
    h.verRelatorios = false;
    await expect(abrirPedido()).rejects.toThrow("REDIRECT /obras");
  });

  it("laboratório sem obra no cookie entra em /fichas/<id>; fora das telas de ficha volta para /fichas", async () => {
    h.papel = "laboratorio";
    h.semCookie = true;
    await expect(abrirPedido()).resolves.toBeDefined();
    h.caminho = "/home";
    await expect(abrirPedido()).rejects.toThrow("REDIRECT /fichas");
  });

  it("erro em eh_so_laboratorio nega: cai no caminho dos outros papéis (obra do cookie)", async () => {
    h.papel = "laboratorio";
    h.rpcComErro = "eh_so_laboratorio";
    h.semCookie = true;
    await expect(abrirPedido()).rejects.toThrow("REDIRECT /obras");
  });
});
