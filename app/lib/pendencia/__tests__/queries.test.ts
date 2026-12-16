import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NfeListRow } from "@/lib/nfe/schema";
import type { LoteListRow } from "@/lib/lote/schema";
import type { PilhaSummary } from "@/lib/pilha/schema";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

// --- Mocks das 4 listXxx --------------------------------------------------
// Cada uma recebe fixtures específicas por teste via `mocked(...).mockResolvedValue(...)`.

vi.mock("@/lib/nfe/queries", () => ({
  listNfes: vi.fn(),
}));
vi.mock("@/lib/lote/queries", () => ({
  listLotes: vi.fn(),
}));
vi.mock("@/lib/pilha/queries", () => ({
  listPilhas: vi.fn(),
}));
vi.mock("@/lib/ensaio/queries", () => ({
  listEnsaios: vi.fn(),
}));
// Fase 3 — regras PCT (6ª fonte). Default [] em todos os testes existentes
// (sem PCT configurado → computeAmostragemPendente não emite nada) — só os
// testes da seção "amostragem PCT" configuram planos não-vazios.
vi.mock("@/lib/plano_controle/queries", () => ({
  listPlanoControleEfetivo: vi.fn(),
}));
// Fatia 4 (DECISÃO-223) — 7ª fonte: aplicação por descarga esquecida aberta. Default [] nos testes das outras fontes.
vi.mock("@/lib/descarga/queries", () => ({
  listAplicacoesAbertasDaObra: vi.fn(),
}));

// Importação depois dos mocks — o vitest resolve com as versões mocked.
import { listPendencias } from "../queries";
import { listNfes } from "@/lib/nfe/queries";
import { listLotes } from "@/lib/lote/queries";
import { listPilhas } from "@/lib/pilha/queries";
import { listEnsaios } from "@/lib/ensaio/queries";
import { listPlanoControleEfetivo } from "@/lib/plano_controle/queries";
import { listAplicacoesAbertasDaObra } from "@/lib/descarga/queries";
import type { PlanoControleRow } from "@/lib/plano_controle/schema";

const mockedListNfes = vi.mocked(listNfes);
const mockedListLotes = vi.mocked(listLotes);
const mockedListPilhas = vi.mocked(listPilhas);
const mockedListEnsaios = vi.mocked(listEnsaios);
const mockedListPlanoControleEfetivo = vi.mocked(listPlanoControleEfetivo);
const mockedListAplicacoesAbertasDaObra = vi.mocked(listAplicacoesAbertasDaObra);

// --- Fixtures -------------------------------------------------------------

const OBRA_ID = "00000000-0000-0000-0000-000000000001";

const NFE_ROWS: NfeListRow[] = [
  {
    id: "nfe-1",
    numero: "000.001",
    data_nf: "2026-07-20",
    quantidade_t: 10,
    status: "pendente",
    fornecedor_id: null,
    fornecedor_nome: "Distribuidora Alpha",
    ligante_id: "lig-1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "CAP-50/70",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-20T10:00:00Z",
  },
  {
    id: "nfe-2",
    numero: "000.002",
    data_nf: "2026-07-21",
    quantidade_t: 5,
    status: "bloqueado",
    fornecedor_id: null,
    fornecedor_nome: null, // testa fallback "—"
    ligante_id: "lig-1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "CAP-50/70",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-21T11:00:00Z",
  },
  {
    id: "nfe-3",
    numero: "000.003",
    data_nf: "2026-07-22",
    quantidade_t: 8,
    status: "valido", // NÃO é pendência — não deve aparecer
    fornecedor_id: null,
    fornecedor_nome: "Distribuidora Beta",
    ligante_id: "lig-1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "CAP-50/70",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-22T10:00:00Z",
  },
];

const LOTE_ROWS: LoteListRow[] = [
  {
    id: "lote-1",
    ticket: "LT-2026-0001",
    data_usinagem: "2026-07-20",
    quantidade_usinada_t: 50,
    status: "bloqueado",
    dosagem_id: "dos-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: 4.2,
    teor_rap_aferido: 20,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-20T15:00:00Z",
  },
  {
    id: "lote-2",
    ticket: "LT-2026-0002",
    data_usinagem: "2026-07-25",
    quantidade_usinada_t: 30,
    status: "rascunho",
    dosagem_id: "dos-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: null,
    teor_rap_aferido: null,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-25T09:00:00Z",
  },
  {
    id: "lote-3",
    ticket: "LT-2026-0003",
    data_usinagem: "2026-07-26",
    quantidade_usinada_t: 40,
    status: "liberado", // NÃO é pendência
    dosagem_id: "dos-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: 5.1,
    teor_rap_aferido: 25,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-26T12:00:00Z",
  },
];

const PILHA_ROWS: PilhaSummary[] = [
  {
    id: "pilha-1",
    nome: "Pilha Norte",
    status: "atencao",
    usina_id: null,
    usina_nome: null,
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    volume_m3: 80,
    massa_t: 112,
    contaminacao: "organica",
    latitude: -25.4,
    longitude: -49.3,
    atualizado_em: "2026-07-19T08:00:00Z",
  },
  {
    id: "pilha-2",
    nome: "Pilha Sul",
    status: "atencao",
    usina_id: null,
    usina_nome: null,
    rodovia: null,
    km: null,
    municipio: null,
    volume_m3: 50,
    massa_t: 60,
    contaminacao: "inorganica",
    latitude: null,
    longitude: null,
    atualizado_em: "2026-07-18T08:00:00Z",
  },
  {
    id: "pilha-3",
    nome: "Pilha Leste",
    status: "disponivel", // NÃO é pendência
    usina_id: null,
    usina_nome: null,
    rodovia: null,
    km: null,
    municipio: null,
    volume_m3: 100,
    massa_t: 150,
    contaminacao: "limpo",
    latitude: null,
    longitude: null,
    atualizado_em: "2026-07-17T08:00:00Z",
  },
];

const ENSAIO_ROWS: EnsaioListRow[] = [
  {
    id: "ensaio-1",
    data: "2026-07-24T10:00:00Z",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    ref_tipo: "lote",
    ref_id: "lote-1",
    ref_label: "LT-2026-0001",
    tipo: "teor_de_ligante",
    norma: "DNIT 041-ME",
    resultado_valor: 4.2,
    resultado_unidade: "%",
    parecer: "reprovado",
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-24T11:00:00Z",
  },
  {
    id: "ensaio-2",
    data: "2026-07-23T10:00:00Z",
    familia: "ligantes",
    etapa: "laboratorio",
    ref_tipo: "ficha",
    ref_id: null,
    ref_label: "CP-001",
    tipo: "penetracao",
    norma: null,
    resultado_valor: 95,
    resultado_unidade: "dmm",
    parecer: "repetir",
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-23T11:00:00Z",
  },
  {
    id: "ensaio-3",
    data: "2026-07-22T10:00:00Z",
    familia: "misturas_asfalticas",
    etapa: "aplicacao",
    ref_tipo: "rodovia_km",
    ref_id: null,
    ref_label: "BR-116 km 423+500",
    tipo: "densidade_in_situ",
    norma: null,
    resultado_valor: 2.45,
    resultado_unidade: "g/cm³",
    parecer: "aprovado", // NÃO é pendência
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-22T11:00:00Z",
  },
  {
    id: "ensaio-4",
    data: "2026-07-21T10:00:00Z",
    familia: "misturas_asfalticas",
    etapa: "aplicacao",
    ref_tipo: "rodovia_km",
    ref_id: null,
    ref_label: "BR-116 km 423+600",
    tipo: "densidade_in_situ",
    norma: null,
    resultado_valor: 2.30,
    resultado_unidade: "g/cm³",
    parecer: "em_curso", // NÃO é pendência (fluxo normal)
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-21T11:00:00Z",
  },
];

// --- Setup auxiliar -------------------------------------------------------

/** Configura todas as 4 listXxx de uma vez. */
function setAllSources({
  nfes = [],
  lotes = [],
  pilhas = [],
  ensaios = [],
  planos = [],
}: {
  nfes?: NfeListRow[];
  lotes?: LoteListRow[];
  pilhas?: PilhaSummary[];
  ensaios?: EnsaioListRow[];
  planos?: PlanoControleRow[];
}) {
  mockedListNfes.mockResolvedValue({ rows: nfes, total: nfes.length });
  mockedListLotes.mockResolvedValue({ rows: lotes, total: lotes.length });
  mockedListPilhas.mockResolvedValue(pilhas);
  mockedListEnsaios.mockResolvedValue({ rows: ensaios, total: ensaios.length });
  mockedListPlanoControleEfetivo.mockResolvedValue(planos);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedListPlanoControleEfetivo.mockResolvedValue([]);
  mockedListAplicacoesAbertasDaObra.mockResolvedValue([]);
});

// --- Testes ---------------------------------------------------------------

describe("listPendencias", () => {
  describe("happy path + composição", () => {
    it("consolida 5 fontes filtrando apenas status de NC + amarração", async () => {
      setAllSources({
        nfes: NFE_ROWS,
        lotes: LOTE_ROWS,
        pilhas: PILHA_ROWS,
        ensaios: ENSAIO_ROWS,
      });

      const { rows, counts } = await listPendencias(OBRA_ID);

      // Filtragem: 2 NF-e (pendente/bloqueado), 2 lote (rascunho/bloqueado),
      // 2 pilha (atencao), 2 ensaio (reprovado/repetir) = 8 rows.
      // + 2 amarração (T-24.B): lote-1 e lote-3 têm tipo_ligante="CAP 50/70"
      //   → familia=ligantes → laboratorio:caracterizacao_cap_50_70 faltante.
      //   lote-2 (rascunho) é excluído da amarração.
      expect(rows).toHaveLength(10);
      expect(counts).toEqual({
        nfe: 2,
        lote: 2,
        pilha: 2,
        ensaio: 2,
        amarracao: 2,
        amostragem: 0,
        aplicacao: 0,
        total: 10,
      });
    });

    it("filtra NF-e válida — não vira pendência", async () => {
      setAllSources({ nfes: [NFE_ROWS[2]] }); // status='valido'
      const { rows, counts } = await listPendencias(OBRA_ID);
      expect(rows).toEqual([]);
      expect(counts.nfe).toBe(0);
    });

    it("filtra Lote liberado — não vira pendência LOTE (mas pode gerar amarração)", async () => {
      // Lote liberado com tipo_ligante vazio — não há ensaio obrigatório
      // definido, então também não gera amarração. Teste foca em LoteStatus.
      setAllSources({
        lotes: [{ ...LOTE_ROWS[2], tipo_ligante: "" }],
      }); // status='liberado'
      const { rows, counts } = await listPendencias(OBRA_ID);
      expect(rows).toEqual([]);
      expect(counts.lote).toBe(0);
      expect(counts.amarracao).toBe(0);
    });

    it("filtra Pilha disponivel — não vira pendência", async () => {
      setAllSources({ pilhas: [PILHA_ROWS[2]] }); // status='disponivel'
      const { rows, counts } = await listPendencias(OBRA_ID);
      expect(rows).toEqual([]);
      expect(counts.pilha).toBe(0);
    });

    it("filtra Ensaio aprovado — não vira pendência", async () => {
      setAllSources({ ensaios: [ENSAIO_ROWS[2]] }); // parecer='aprovado'
      const { rows, counts } = await listPendencias(OBRA_ID);
      expect(rows).toEqual([]);
      expect(counts.ensaio).toBe(0);
    });

    it("filtra Ensaio em_curso — fluxo normal, deliberadamente fora", async () => {
      setAllSources({ ensaios: [ENSAIO_ROWS[3]] }); // parecer='em_curso'
      const { rows, counts } = await listPendencias(OBRA_ID);
      expect(rows).toEqual([]);
      expect(counts.ensaio).toBe(0);
    });
  });

  describe("empty states", () => {
    it("todas as 5 fontes vazias → rows=[] e counts.total=0", async () => {
      setAllSources({});
      const { rows, counts } = await listPendencias(OBRA_ID);
      expect(rows).toEqual([]);
      expect(counts).toEqual({
        nfe: 0,
        lote: 0,
        pilha: 0,
        ensaio: 0,
        amarracao: 0,
        amostragem: 0,
        aplicacao: 0,
        total: 0,
      });
    });

    it("1 fonte vazia (apenas NF-e) — counts.nfe=2, demais=0", async () => {
      setAllSources({ nfes: NFE_ROWS });
      const { counts } = await listPendencias(OBRA_ID);
      expect(counts).toEqual({
        nfe: 2,
        lote: 0,
        pilha: 0,
        ensaio: 0,
        amarracao: 0,
        amostragem: 0,
        aplicacao: 0,
        total: 2,
      });
    });

    it("RLS bloqueou tudo em listNfes (devolve []) — não quebra", async () => {
      // Lotes aqui usam tipo_ligante vazio para isolar o teste de resiliência
      // (sem disparar amarração — este teste foca em RLS de NF-e).
      const lotesSemAmarracao = LOTE_ROWS.map((l) => ({ ...l, tipo_ligante: "" }));
      mockedListNfes.mockResolvedValue({ rows: [], total: 0 });
      mockedListLotes.mockResolvedValue({ rows: lotesSemAmarracao, total: lotesSemAmarracao.length });
      mockedListPilhas.mockResolvedValue([]);
      mockedListEnsaios.mockResolvedValue({ rows: [], total: 0 });
      const { rows, counts } = await listPendencias(OBRA_ID);
      // Só lotes contribuem (2 status NC: bloqueado+rascunho).
      expect(counts).toEqual({
        nfe: 0,
        lote: 2,
        pilha: 0,
        ensaio: 0,
        amarracao: 0,
        amostragem: 0,
        aplicacao: 0,
        total: 2,
      });
      expect(rows.every((r) => r.origem_tipo === "lote")).toBe(true);
    });
  });

  describe("aplicação esquecida (fatia 4, DECISÃO-223)", () => {
    const ESQUECIDA = {
      id: "ap-esq", trechoId: "t-1", trecho: "BR-000 km 10+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 12,
      data: "2026-12-15", abertaEm: "2026-12-15T06:00:00-03:00", criadoPor: "u1",
    };

    it("aplicação aberta de ontem entra como 7ª origem (counts.aplicacao) no dia seguinte", async () => {
      setAllSources({});
      mockedListAplicacoesAbertasDaObra.mockResolvedValue([ESQUECIDA]);
      const { rows, counts } = await listPendencias(OBRA_ID, { agora: new Date("2026-12-16T09:00:00-03:00") });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ origem_tipo: "aplicacao", id: "ap-esq", href: "/descarga" });
      expect(counts.aplicacao).toBe(1);
      expect(counts.total).toBe(1);
      expect(mockedListAplicacoesAbertasDaObra).toHaveBeenCalledWith(OBRA_ID);
    });

    it("a mesma aplicação, no mesmo dia da abertura, ainda não aparece para o gestor", async () => {
      setAllSources({});
      mockedListAplicacoesAbertasDaObra.mockResolvedValue([ESQUECIDA]);
      const { rows, counts } = await listPendencias(OBRA_ID, { agora: new Date("2026-12-15T21:00:00-03:00") });
      expect(rows).toEqual([]);
      expect(counts.aplicacao).toBe(0);
    });
  });

  describe("ordenação", () => {
    it("rows ordenadas por criado_em DESC (mais recente primeiro)", async () => {
      setAllSources({
        nfes: NFE_ROWS, // nfe-1: 2026-07-20, nfe-2: 2026-07-21
        lotes: LOTE_ROWS, // lote-1: 2026-07-20 (bloqueado), lote-2: 2026-07-25 (rascunho), lote-3: 2026-07-26 (liberado)
        pilhas: PILHA_ROWS, // pilha-1: 2026-07-19, pilha-2: 2026-07-18 (atualizado_em)
        ensaios: ENSAIO_ROWS, // ensaio-1: 2026-07-24, ensaio-2: 2026-07-23
      });
      const { rows } = await listPendencias(OBRA_ID);
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i - 1].criado_em >= rows[i].criado_em).toBe(true);
      }
      // Mais recente: lote-3 amarração (2026-07-26T12:00:00Z — lote-3.criado_em
      // herdado pela pendência amarração). Próximo: lote-2 rascunho (2026-07-25).
      expect(rows[0].id).toBe(
        "lote-3__laboratorio__caracterizacao_cap_50_70"
      );
    });
  });

  describe("helpers — normalização por origem", () => {
    it("toPendenciaNfe motivo para 'pendente' inclui fornecedor", async () => {
      setAllSources({ nfes: [NFE_ROWS[0]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe(
        "Sem lote vinculado — Distribuidora Alpha"
      );
      expect(rows[0].badge_status).toBe("pendente");
      expect(rows[0].href).toBe("/nfe/nfe-1");
    });

    it("toPendenciaNfe motivo para 'bloqueado' com fornecedor null → '—'", async () => {
      setAllSources({ nfes: [NFE_ROWS[1]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe("NF-e bloqueada — —");
      expect(rows[0].badge_status).toBe("bloqueado");
    });

    it("toPendenciaLote motivo estático 'rascunho' → 'Cadastro não finalizado'", async () => {
      setAllSources({ lotes: [LOTE_ROWS[1]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe("Cadastro não finalizado");
      expect(rows[0].badge_status).toBe("rascunho");
      expect(rows[0].href).toBe("/lotes/lote-2");
    });

    it("toPendenciaLote motivo estático 'bloqueado' → 'Teor fora da tolerância' (sem justificativa)", async () => {
      setAllSources({ lotes: [LOTE_ROWS[0]] });
      const { rows } = await listPendencias(OBRA_ID);
      // Texto fixo — LoteListRow não carrega justificativa (T-16 detalhe tem).
      expect(rows[0].motivo).toBe("Teor fora da tolerância");
      expect(rows[0].badge_status).toBe("bloqueado");
    });

    it("toPendenciaPilha motivo usa CONTAMINACAO_LABEL para 'organica'", async () => {
      setAllSources({ pilhas: [PILHA_ROWS[0]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe(
        "Contaminação orgânica — material estranho na pilha"
      );
      expect(rows[0].badge_status).toBe("atencao");
      expect(rows[0].href).toBe("/rap/pilha-1");
    });

    it("toPendenciaPilha motivo usa CONTAMINACAO_LABEL para 'inorganica'", async () => {
      setAllSources({ pilhas: [PILHA_ROWS[1]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe(
        "Contaminação inorgânica — material estranho na pilha"
      );
    });

    it("toPendenciaPilha motivo com contaminacao null → fallback 'Contaminação detectada'", async () => {
      // Cenário defensivo: pilha com status='atencao' mas contaminacao=null.
      // Não acontece em produção (deriveStatus só põe atencao p/ organica/
      // inorganica), mas o helper deve cobrir.
      const pilhaAtencaoSemContaminacao: PilhaSummary = {
        ...PILHA_ROWS[0],
        contaminacao: null,
      };
      setAllSources({ pilhas: [pilhaAtencaoSemContaminacao] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe(
        "Contaminação detectada — material estranho na pilha"
      );
    });

    it("toPendenciaEnsaio motivo 'reprovado' → 'Ensaio reprovado'", async () => {
      setAllSources({ ensaios: [ENSAIO_ROWS[0]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe("Ensaio reprovado");
      expect(rows[0].badge_status).toBe("reprovado");
      // T-27 entregue — href aponta para o detalhe do ensaio.
      expect(rows[0].href).toBe(`/ensaios/${ENSAIO_ROWS[0].id}`);
    });

    it("toPendenciaEnsaio motivo 'repetir' → 'Ensaio precisa ser refeito'", async () => {
      setAllSources({ ensaios: [ENSAIO_ROWS[1]] });
      const { rows } = await listPendencias(OBRA_ID);
      expect(rows[0].motivo).toBe("Ensaio precisa ser refeito");
      // parecer=repetir mapeia para rascunho (StatusBadge não tem 'repetir').
      expect(rows[0].badge_status).toBe("rascunho");
    });
  });

  describe("delegação para listXxx", () => {
    it("passa obraId para as 4 listXxx", async () => {
      setAllSources({});
      await listPendencias(OBRA_ID);
      expect(mockedListNfes).toHaveBeenCalledWith(OBRA_ID);
      expect(mockedListLotes).toHaveBeenCalledWith(OBRA_ID);
      expect(mockedListPilhas).toHaveBeenCalledWith(OBRA_ID);
      expect(mockedListEnsaios).toHaveBeenCalledWith(OBRA_ID);
    });

    // T-112 — bounded fetch pro caso de uso da Home (evita full-table scan).
    it("repassa opts.page para NF-e/Lote/Ensaio, mas não para Pilha/PlanoControle", async () => {
      setAllSources({});
      await listPendencias(OBRA_ID, { page: 0 });
      expect(mockedListNfes).toHaveBeenCalledWith(OBRA_ID, { page: 0 });
      expect(mockedListLotes).toHaveBeenCalledWith(OBRA_ID, { page: 0 });
      expect(mockedListEnsaios).toHaveBeenCalledWith(OBRA_ID, { page: 0 });
      // Pilha não pagina (T-113, fora de escopo); plano controle é lookup
      // pequeno (regras, não transacional) — nenhum dos dois recebe page.
      expect(mockedListPilhas).toHaveBeenCalledWith(OBRA_ID);
      expect(mockedListPlanoControleEfetivo).toHaveBeenCalledWith(OBRA_ID);
    });

    it("sem opts, mantém chamada de 1 argumento (fetch completo p/ /pendencias)", async () => {
      setAllSources({});
      await listPendencias(OBRA_ID);
      expect(mockedListNfes).toHaveBeenCalledWith(OBRA_ID);
      expect(mockedListNfes.mock.calls[0]).toHaveLength(1);
    });
  });

  // T-24.B — 5ª fonte: amarração sistêmica Lote→Ensaio (computed).
  // Testes de integração: listPendencias + computeAmarracoes end-to-end.
  // Testes isolados de computeAmarracoes vivem em amarracao.test.ts.
  describe("amarração — T-24.B (5ª fonte)", () => {
    it("counts.amarracao reflete lotes com ensaio obrigatório faltante", async () => {
      // LOTE_ROWS: lote-1 (bloqueado, CAP 50/70) e lote-3 (liberado, CAP 50/70)
      // ambos geram 1 amarração cada (familia=ligantes, etapa=laboratorio,
      // tipo=caracterizacao_cap_50_70). lote-2 (rascunho) é excluído.
      setAllSources({
        lotes: LOTE_ROWS,
        ensaios: [], // nenhum ensaio vinculado a lote
      });
      const { counts } = await listPendencias(OBRA_ID);
      expect(counts.amarracao).toBe(2);
      expect(counts.total).toBeGreaterThanOrEqual(2);
    });

    it("amarração some quando ensaio obrigatório é inserido com ref_tipo=lote", async () => {
      // Lote CBUQ (misturas_asfalticas) tem 3 etapas com regra:
      //   usinagem: teor_de_ligante, granulometria, marshall_estabilidade (FE20)
      //   aplicacao: grau_compactacao (FE22; FE33 é controle de processo, T-187)
      //   laboratorio: dui, rice (FE19+FE34)
      // Total: 6 pendências quando 0 ensaios.
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        id: "lote-cbuq",
        ticket: "LT-2026-CBUQ",
        tipo_ligante: "CBUQ IV",
        status: "liberado",
      };
      // Sem ensaios → 6 pendências amarração (3 usinagem + 1 aplicacao + 2 lab).
      setAllSources({ lotes: [loteCbuq], ensaios: [] });
      const antes = await listPendencias(OBRA_ID);
      expect(antes.counts.amarracao).toBe(6);

      // Insere ensaio teor_de_ligante vinculado ao lote → pendência some
      // (5 pendências restantes: 2 usinagem + 1 aplicacao + 2 laboratorio).
      const ensaioTeor: EnsaioListRow = {
        ...ENSAIO_ROWS[0],
        id: "ensaio-teor",
        ref_tipo: "lote",
        ref_id: "lote-cbuq",
        tipo: "teor_de_ligante",
      };
      setAllSources({ lotes: [loteCbuq], ensaios: [ensaioTeor] });
      const depois = await listPendencias(OBRA_ID);
      expect(depois.counts.amarracao).toBe(5);
      // Confirma que foi teor_de_ligante que saiu (não um outro qualquer).
      const tiposRestantes = depois.rows
        .filter((r) => r.origem_tipo === "amarracao")
        .map((r) => r.id);
      expect(tiposRestantes).not.toContain(
        "lote-cbuq__usinagem__teor_de_ligante"
      );
      expect(tiposRestantes).toContain(
        "lote-cbuq__usinagem__granulometria"
      );
    });

    it("amarração reaparece se ensaio vinculado for removido", async () => {
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        id: "lote-cbuq",
        tipo_ligante: "CBUQ IV",
        status: "liberado",
      };
      const ensaioTeor: EnsaioListRow = {
        ...ENSAIO_ROWS[0],
        ref_tipo: "lote",
        ref_id: "lote-cbuq",
        tipo: "teor_de_ligante",
      };
      // Estado 1: ensaio presente → 5 amarrações (6 - 1 coberto).
      setAllSources({ lotes: [loteCbuq], ensaios: [ensaioTeor] });
      const comEnsaio = await listPendencias(OBRA_ID);
      expect(comEnsaio.counts.amarracao).toBe(5);

      // Estado 2: ensaio removido (lista vazia) → 6 amarrações novamente.
      setAllSources({ lotes: [loteCbuq], ensaios: [] });
      const semEnsaio = await listPendencias(OBRA_ID);
      expect(semEnsaio.counts.amarracao).toBe(6);
    });

    it("amarração aparece mesmo se todas as outras 4 fontes devolverem []", async () => {
      // Resiliência: uma fonte que falha não derruba as demais — amarração
      // continua sendo computada sobre os lotes que chegaram.
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        tipo_ligante: "CBUQ IV",
        status: "liberado",
      };
      // NOTA: como listNfes rejeitaria, listPendencias propagaria; este teste
      // documenta o contrato atual — em produção listNfes nunca rejecta.
      // Por isso usamos mockResolvedValue([]) em vez de mockRejectedValue.
      mockedListNfes.mockResolvedValue({ rows: [], total: 0 });
      mockedListLotes.mockResolvedValue({ rows: [loteCbuq], total: 1 });
      mockedListPilhas.mockResolvedValue([]);
      mockedListEnsaios.mockResolvedValue({ rows: [], total: 0 });

      const { rows, counts } = await listPendencias(OBRA_ID);
      // CBUQ sem nenhum ensaio → 6 pendências amarração (3+1+2).
      expect(counts.amarracao).toBe(6);
      expect(rows.every((r) => r.origem_tipo === "amarracao")).toBe(true);
    });

    it("amarração usa lote.criado_em como criado_em da pendência", async () => {
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        id: "lote-cbuq",
        tipo_ligante: "CBUQ IV",
        status: "liberado",
        criado_em: "2026-07-15T08:00:00Z",
      };
      setAllSources({ lotes: [loteCbuq], ensaios: [] });
      const { rows } = await listPendencias(OBRA_ID);
      const amarracoes = rows.filter((r) => r.origem_tipo === "amarracao");
      for (const a of amarracoes) {
        expect(a.criado_em).toBe("2026-07-15T08:00:00Z");
      }
    });

    it("amarração href inclui action=addEnsaio + familia + etapa + tipo", async () => {
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        id: "lote-cbuq",
        tipo_ligante: "CBUQ IV",
        status: "liberado",
      };
      setAllSources({ lotes: [loteCbuq], ensaios: [] });
      const { rows } = await listPendencias(OBRA_ID);
      const amarracao = rows.find((r) => r.origem_tipo === "amarracao");
      expect(amarracao).toBeTruthy();
      expect(amarracao!.href).toContain("/lotes/lote-cbuq?");
      expect(amarracao!.href).toContain("action=addEnsaio");
      expect(amarracao!.href).toContain("familia=misturas_asfalticas");
      expect(amarracao!.href).toContain("etapa=usinagem");
      // Tipo pode ser teor_de_ligante, granulometria ou marshall_estabilidade.
      expect(amarracao!.href).toMatch(/tipo=(teor_de_ligante|granulometria|marshall_estabilidade)/);
    });

    it("amarração badge_status é 'atencao' (preventivo, não NC aguda)", async () => {
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        tipo_ligante: "CBUQ IV",
        status: "liberado",
      };
      setAllSources({ lotes: [loteCbuq], ensaios: [] });
      const { rows } = await listPendencias(OBRA_ID);
      const amarracoes = rows.filter((r) => r.origem_tipo === "amarracao");
      expect(amarracoes.length).toBeGreaterThan(0);
      for (const a of amarracoes) {
        expect(a.badge_status).toBe("atencao");
      }
    });

    it("lote com tipo_ligante desconhecido não gera amarração (familia null)", async () => {
      // tipo_ligante="Foo Bar" não casa nenhuma substring do helper heurístico.
      const loteDesconhecido: LoteListRow = {
        ...LOTE_ROWS[0],
        tipo_ligante: "Foo Bar Desconhecido",
        status: "liberado",
      };
      setAllSources({ lotes: [loteDesconhecido], ensaios: [] });
      const { counts } = await listPendencias(OBRA_ID);
      expect(counts.amarracao).toBe(0);
    });

    it("match de ensaio é case-insensitive e tolerante a whitespace", async () => {
      // Cadastra ensaio com tipo="  TEOR_DE_LIGANTE  " (com espaços e UPPER).
      // O helper normaliza via trim()+toLowerCase(); deve resolver a pendência.
      const loteCbuq: LoteListRow = {
        ...LOTE_ROWS[0],
        id: "lote-cbuq",
        tipo_ligante: "CBUQ IV",
        status: "liberado",
      };
      const ensaioBagunçado: EnsaioListRow = {
        ...ENSAIO_ROWS[0],
        ref_tipo: "lote",
        ref_id: "lote-cbuq",
        tipo: "  TEOR_DE_LIGANTE  ",
      };
      setAllSources({ lotes: [loteCbuq], ensaios: [ensaioBagunçado] });
      const { counts } = await listPendencias(OBRA_ID);
      // 5 pendências restantes (6 - 1 coberto): 2 usinagem (gran + marshall)
      // + 1 aplicacao + 2 laboratorio. teor_de_ligante foi coberto pelo ensaio
      // bagunçado, apesar do case/whitespace divergentes.
      expect(counts.amarracao).toBe(5);
    });
  });

  // Fase 3 — 6ª fonte: amostragem devida por PCT (gatilho de frequência).
  // Testes isolados de computeAmostragemPendente vivem em amostragem_pct.test.ts.
  describe("amostragem PCT — Fase 3 (6ª fonte)", () => {
    it("counts.amostragem reflete regra PCT cruzada", async () => {
      const planos: PlanoControleRow[] = [
        {
          id: "pct-1",
          obra_id: null,
          fe_code: "FE17",
          quantidade_fixa: 1,
          frequencia_valor: null,
          frequencia_unidade: null,
          contrato_ref: null,
        },
      ];
      setAllSources({ nfes: [NFE_ROWS[0]], planos });
      const { counts, rows } = await listPendencias(OBRA_ID);
      expect(counts.amostragem).toBe(1);
      expect(rows.some((r) => r.origem_tipo === "amostragem")).toBe(true);
    });

    it("sem regra PCT configurada — counts.amostragem=0 (comportamento hoje, sem regressão)", async () => {
      setAllSources({ nfes: NFE_ROWS, lotes: LOTE_ROWS });
      const { counts } = await listPendencias(OBRA_ID);
      expect(counts.amostragem).toBe(0);
    });

    it("passa obraId para listPlanoControleEfetivo", async () => {
      setAllSources({});
      await listPendencias(OBRA_ID);
      expect(mockedListPlanoControleEfetivo).toHaveBeenCalledWith(OBRA_ID);
    });
  });
});
