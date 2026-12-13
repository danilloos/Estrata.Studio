import { describe, it, expect } from "vitest";
import type { LoteListRow } from "@/lib/lote/schema";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

// Importação depois dos tipos — computeAmarracoes é export pública em queries.ts.
import { computeAmarracoes } from "../queries";

// --- Builders de fixture --------------------------------------------------

/**
 * Builder conciso para LoteListRow — defaults produzem lote CBUQ liberado.
 * Campos irrelevantes para computeAmarracoes são omitidos via `Partial<>`.
 */
function buildLote(overrides: Partial<LoteListRow> = {}): LoteListRow {
  return {
    id: "lote-default",
    ticket: "LT-2026-0001",
    data_usinagem: "2026-07-20",
    quantidade_usinada_t: 50,
    status: "liberado",
    dosagem_id: "dos-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CBUQ IV",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: 5.1,
    teor_rap_aferido: 20,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-20T15:00:00Z",
    ...overrides,
  };
}

/**
 * Builder conciso para EnsaioListRow — defaults produzem ensaio de usinagem
 * vinculado a lote (ref_tipo='lote', ref_id='lote-default').
 */
function buildEnsaio(overrides: Partial<EnsaioListRow> = {}): EnsaioListRow {
  return {
    id: "ensaio-default",
    data: "2026-07-24T10:00:00Z",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    ref_tipo: "lote",
    ref_id: "lote-default",
    ref_label: "LT-2026-0001",
    tipo: "teor_de_ligante",
    norma: null,
    resultado_valor: 5.0,
    resultado_unidade: "%",
    parecer: "aprovado",
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-24T11:00:00Z",
    ...overrides,
  };
}

// --- Testes ---------------------------------------------------------------

describe("computeAmarracoes — T-24.B", () => {
  describe("casos base", () => {
    it("lotes vazios + ensaios vazios → [] (nenhuma pendência)", () => {
      const rows = computeAmarracoes([], []);
      expect(rows).toEqual([]);
    });

    it("lote com todos os ensaios obrigatórios vinculados → [] (0 pendências)", () => {
      // CBUQ usinagem: teor_de_ligante, granulometria, marshall_estabilidade.
      const lote = buildLote();
      const ensaios: EnsaioListRow[] = [
        buildEnsaio({ tipo: "teor_de_ligante" }),
        buildEnsaio({ tipo: "granulometria" }),
        buildEnsaio({ tipo: "marshall_estabilidade" }),
      ];
      // Sem ensaios de aplicacao/laboratorio vinculados, mas como o lote só
      // tem familia=misturas_asfalticas e etapas usinagem/aplicacao/laboratorio,
      // as pendências de aplicacao (grau_compactacao) e laboratorio (dui, rice)
      // ainda faltam. Para fazer o teste de "tudo OK" precisamos cobrir 3 etapas.
      // Estratégia: usar lote de familia `solos_agregados` (só laboratorio).
      const loteSolos = buildLote({
        id: "lote-solo",
        tipo_ligante: "Solo arenoso",
      });
      const ensaiosSolos: EnsaioListRow[] = [
        buildEnsaio({
          ref_id: "lote-solo",
          familia: "solos_agregados",
          etapa: "laboratorio",
          tipo: "compactacao_isc_cbr",
        }),
      ];
      const rows = computeAmarracoes([loteSolos], ensaiosSolos);
      expect(rows).toEqual([]);
    });
  });

  describe("filtros de entrada", () => {
    it("lote rascunho é excluído (não é produção comprometida)", () => {
      const loteRascunho = buildLote({ status: "rascunho" });
      const rows = computeAmarracoes([loteRascunho], []);
      expect(rows).toEqual([]);
    });

    it("ensaios com ref_tipo !== 'lote' não resolvem pendências", () => {
      // Ensaio vinculado a rodovia_km não conta para o lote.
      const lote = buildLote();
      const ensaios: EnsaioListRow[] = [
        buildEnsaio({
          ref_tipo: "rodovia_km",
          ref_id: null,
          tipo: "teor_de_ligante",
        }),
        buildEnsaio({
          ref_tipo: "rodovia_km",
          ref_id: null,
          tipo: "granulometria",
        }),
        buildEnsaio({
          ref_tipo: "rodovia_km",
          ref_id: null,
          tipo: "marshall_estabilidade",
        }),
      ];
      const rows = computeAmarracoes([lote], ensaios);
      // CBUQ sem ensaios de lote → 6 pendências (3 usinagem + 1 aplicacao +
      // 2 laboratorio). Ensaio em rodovia_km não cobre nenhum.
      expect(rows.length).toBe(6);
    });

    it("ensaios com ref_id null não resolvem pendências (mesmo ref_tipo='lote')", () => {
      const lote = buildLote();
      const ensaios: EnsaioListRow[] = [
        buildEnsaio({ ref_tipo: "lote", ref_id: null, tipo: "teor_de_ligante" }),
      ];
      const rows = computeAmarracoes([lote], ensaios);
      // teor_de_ligante com ref_id null não casa com `lote-default`.
      expect(rows.length).toBe(6); // todas as 6 ainda faltam
    });

    it("ensaios vinculados a OUTRO lote não resolvem pendências deste", () => {
      const loteA = buildLote({ id: "lote-A" });
      const loteB = buildLote({ id: "lote-B" });
      const ensaios: EnsaioListRow[] = [
        buildEnsaio({ ref_id: "lote-A", tipo: "teor_de_ligante" }),
      ];
      const rowsA = computeAmarracoes([loteA], ensaios);
      const rowsB = computeAmarracoes([loteB], ensaios);
      // lote-A tem teor_de_ligante coberto → 5 pendências restantes (6-1).
      expect(rowsA.length).toBe(5);
      // lote-B não tem nenhum ensaio → 6 pendências (3 usinagem + 1 aplicacao
      // + 2 laboratorio).
      expect(rowsB.length).toBe(6);
    });
  });

  describe("inferência de familia (tipo_ligante)", () => {
    it("tipo_ligante='CBUQ IV' → misturas_asfalticas (3 etapas com regra)", () => {
      const lote = buildLote({ tipo_ligante: "CBUQ IV" });
      const rows = computeAmarracoes([lote], []);
      // misturas_asfalticas tem regra em 3 etapas: usinagem (3 tipos) +
      // aplicacao (1 tipo) + laboratorio (2 tipos) = 6 pendências.
      expect(rows.length).toBe(6);
    });

    it("tipo_ligante='CAP 50/70' → ligantes (1 etapa, 1 tipo)", () => {
      const lote = buildLote({ tipo_ligante: "CAP 50/70" });
      const rows = computeAmarracoes([lote], []);
      // ligantes só tem regra em laboratorio (1 tipo: caracterizacao_cap_50_70).
      expect(rows.length).toBe(1);
    });

    it("tipo_ligante='Solo arenoso' → solos_agregados (1 etapa, 1 tipo)", () => {
      const lote = buildLote({ tipo_ligante: "Solo arenoso" });
      const rows = computeAmarracoes([lote], []);
      expect(rows.length).toBe(1);
    });

    it("tipo_ligante desconhecido (familia null) → 0 pendências", () => {
      const lote = buildLote({ tipo_ligante: "Foo Bar" });
      const rows = computeAmarracoes([lote], []);
      expect(rows).toEqual([]);
    });

    it("tipo_ligante vazio → 0 pendências", () => {
      const lote = buildLote({ tipo_ligante: "" });
      const rows = computeAmarracoes([lote], []);
      expect(rows).toEqual([]);
    });

    it("tipo_ligante null → 0 pendências", () => {
      const lote = buildLote({ tipo_ligante: null as unknown as string });
      const rows = computeAmarracoes([lote], []);
      expect(rows).toEqual([]);
    });
  });

  describe("estrutura da PendenciaRow emitida", () => {
    it("id é composto: ${lote.id}__${etapa}__${tipo}", () => {
      const lote = buildLote({ id: "lote-xyz", tipo_ligante: "CAP 50/70" });
      const rows = computeAmarracoes([lote], []);
      expect(rows.length).toBe(1);
      expect(rows[0].id).toBe(
        "lote-xyz__laboratorio__caracterizacao_cap_50_70"
      );
    });

    it("origem_tipo='amarracao'", () => {
      const lote = buildLote({ tipo_ligante: "CAP 50/70" });
      const rows = computeAmarracoes([lote], []);
      expect(rows[0].origem_tipo).toBe("amarracao");
    });

    it("titulo = lote.ticket", () => {
      const lote = buildLote({
        ticket: "LT-2026-XYZ",
        tipo_ligante: "CAP 50/70",
      });
      const rows = computeAmarracoes([lote], []);
      expect(rows[0].titulo).toBe("LT-2026-XYZ");
    });

    it("motivo inclui tipo + familia + etapa + FE codes", () => {
      const lote = buildLote({ tipo_ligante: "CBUQ IV" });
      const rows = computeAmarracoes([lote], []);
      const teorRow = rows.find((r) => r.id.includes("teor_de_ligante"));
      expect(teorRow).toBeTruthy();
      expect(teorRow!.motivo).toContain("teor_de_ligante");
      expect(teorRow!.motivo).toContain("misturas_asfalticas");
      expect(teorRow!.motivo).toContain("usinagem");
      expect(teorRow!.motivo).toContain("FE20");
    });

    it("status_origem='ensaio_ausente' (literal específico)", () => {
      const lote = buildLote({ tipo_ligante: "CAP 50/70" });
      const rows = computeAmarracoes([lote], []);
      expect(rows[0].status_origem).toBe("ensaio_ausente");
    });

    it("badge_status='atencao' (amarelo preventivo, não NC aguda)", () => {
      const lote = buildLote({ tipo_ligante: "CAP 50/70" });
      const rows = computeAmarracoes([lote], []);
      expect(rows[0].badge_status).toBe("atencao");
    });

    it("criado_em = lote.criado_em", () => {
      const lote = buildLote({
        tipo_ligante: "CAP 50/70",
        criado_em: "2026-07-15T08:00:00Z",
      });
      const rows = computeAmarracoes([lote], []);
      expect(rows[0].criado_em).toBe("2026-07-15T08:00:00Z");
    });

    it("href aponta para /lotes/[id]?action=addEnsaio&familia=X&etapa=Y&tipo=Z", () => {
      const lote = buildLote({ id: "lote-xyz", tipo_ligante: "CAP 50/70" });
      const rows = computeAmarracoes([lote], []);
      expect(rows[0].href).toBe(
        "/lotes/lote-xyz?action=addEnsaio&familia=ligantes&etapa=laboratorio&tipo=caracterizacao_cap_50_70"
      );
    });
  });

  describe("normalização do match ensaio", () => {
    it("match é case-insensitive (TEOR_DE_LIGANTE cobre teor_de_ligante)", () => {
      const lote = buildLote({ tipo_ligante: "CBUQ IV" });
      const ensaios: EnsaioListRow[] = [
        buildEnsaio({ tipo: "TEOR_DE_LIGANTE" }),
      ];
      const rows = computeAmarracoes([lote], ensaios);
      const tiposPendentes = rows.map((r) => r.id);
      expect(tiposPendentes).not.toContain(
        "lote-default__usinagem__teor_de_ligante"
      );
      expect(tiposPendentes).toContain(
        "lote-default__usinagem__granulometria"
      );
    });

    it("match tolera whitespace nas pontas ('  teor_de_ligante  ')", () => {
      const lote = buildLote({ tipo_ligante: "CBUQ IV" });
      const ensaios: EnsaioListRow[] = [
        buildEnsaio({ tipo: "  teor_de_ligante  " }),
      ];
      const rows = computeAmarracoes([lote], ensaios);
      // 5 pendências restantes (6 - 1 coberto): teor_de_ligante resolvido
      // apesar do whitespace; granulometria, marshall, grau_compactacao,
      // dui, rice ainda faltam.
      expect(rows.length).toBe(5);
    });
  });
});
