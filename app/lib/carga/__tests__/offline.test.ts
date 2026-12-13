import { describe, it, expect } from "vitest";
import { montarSaidaOffline } from "../offline";
import { conferirCodigoCarga } from "@/lib/domain/carga/codigo";

/** T-250.5 (DECISÃO-83): a saída feita sem internet é montada no celular — código, hora, ticket local. */
const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const base = {
  campos: {
    lote_id: U(1), caminhao_id: U(2), obra_id: U(3), termometro_id: U(4), rodovia: "br-116", km: "412,3",
    sentido: "norte", faixa: "faixa_a", peso_t: "18,5", temperatura_c: "160", ticket_balanca: "TK-9",
    justificativa_peso: "", justificativa_empreiteira: "",
  },
  agoraIso: "2026-12-01T18:24:00.000Z",
  gps: { ok: true as const, lat: -12.97, lng: -38.5, precisaoM: 8, lidoEm: Date.parse("2026-12-01T18:23:30.000Z") },
  motorista: null,
  copiaDesatualizada: false,
  faixa: { minC: 155, maxC: 165 },
  contexto: { placa: "ABC1D23", lote: "USI01-20261201-001", usina: "Usina Feira", traco: "DOS-12", obra: "Obra 1" },
};

describe("montarSaidaOffline", () => {
  it("gera id e código válidos no celular, hora do aparelho e GPS com horário; ticket local com fotos pendentes", () => {
    const r = montarSaidaOffline(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(conferirCodigoCarga(r.dados.codigo).ok).toBe(true);
    expect(r.dados.saida_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.dados).toMatchObject({ data_hora: base.agoraIso, copia_desatualizada: false, rodovia: "br-116" });
    expect(r.dados.gps).toEqual({ lat: -12.97, lng: -38.5, precisaoM: 8, lidoEm: "2026-12-01T18:23:30.000Z" });
    expect(r.ticket).toMatchObject({
      codigo: r.dados.codigo, status: "emitida", placa: "ABC1D23", pesoT: 18.5, km: 412.3, rodovia: "BR-116",
      lote: "USI01-20261201-001", fotosPendentes: true,
    });
  });

  it("temperatura fora da faixa da cópia local: o ticket local já sai RETIDO (o servidor confirma)", () => {
    const r = montarSaidaOffline({ ...base, campos: { ...base.campos, temperatura_c: "190" } });
    expect(r.ok && r.ticket.status).toBe("retida");
  });

  it("troca de motorista feita sem internet vai com a saída; cópia > 24 h marcada", () => {
    const r = montarSaidaOffline({ ...base, motorista: { nome: "Novo", whatsapp: "71999998888" }, copiaDesatualizada: true });
    expect(r.ok && r.dados).toMatchObject({ motorista_nome: "Novo", motorista_whatsapp: "71999998888", copia_desatualizada: true });
  });

  it("campos inválidos não entram na fila (mesmo schema da saída online)", () => {
    const r = montarSaidaOffline({ ...base, campos: { ...base.campos, peso_t: "0" } });
    expect(r).toMatchObject({ ok: false, fieldErrors: { peso_t: expect.any(String) } });
  });
});
