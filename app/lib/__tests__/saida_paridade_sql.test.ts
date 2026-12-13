/**
 * Paridade TypeScript × banco da saída de carga: listas, regex do WhatsApp e norma de temperatura da mistura.
 */
import { describe, it, expect } from "vitest";
import { RETENCAO_DESTINOS, SAIDA_STATUS } from "@/lib/carga/status";
import { TRECHO_FAIXAS, TRECHO_SENTIDOS } from "@/lib/trecho/status";
import { WHATSAPP_E164_REGEX } from "@/lib/domain/telefone";
import { TEMPERATURA_MISTURA_NORMATIVO } from "@/lib/limite_aceite/schema";
import { baseSql, literaisDaRestricao } from "./base_sql";

const SQL = baseSql();

describe("saída de carga TypeScript × banco", () => {
  it("status", () => {
    expect([...SAIDA_STATUS].sort()).toEqual(literaisDaRestricao("saida_carga_status_check").sort());
  });
  it("destino da carga retida", () => {
    expect([...RETENCAO_DESTINOS].sort()).toEqual(literaisDaRestricao("saida_carga_retencao_destino_check").sort());
  });
  it("sentido e faixa = listas do trecho", () => {
    expect([...TRECHO_SENTIDOS].sort()).toEqual(literaisDaRestricao("saida_carga_sentido_check").sort());
    expect([...TRECHO_FAIXAS].sort()).toEqual(literaisDaRestricao("saida_carga_faixa_check").sort());
  });
  it("regex do WhatsApp", () => {
    expect(SQL).toContain(`whatsapp ~ '${WHATSAPP_E164_REGEX.source}'`);
  });
  it("norma de temperatura da mistura (tol, piso, teto sem alvo)", () => {
    const t = TEMPERATURA_MISTURA_NORMATIVO;
    expect(SQL).toContain(`(v_cli->>'tol_c')::numeric, ${t.tol_c})`);
    expect(SQL).toContain(`(v_cli->>'compactacao_min_c')::numeric, ${t.compactacao_min_c})`);
    expect(SQL).toContain(`(v_cli->>'teto_sem_alvo_c')::numeric, ${t.teto_sem_alvo_c})`);
  });
});
