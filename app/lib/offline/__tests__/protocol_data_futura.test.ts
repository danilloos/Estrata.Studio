// T-224 F3 (B-12) — `clientUpdatedAt` no futuro (> 5 min) é recusado: com
// last-write-wins, uma data forjada para 2099 venceria toda edição legítima.
import { describe, expect, it } from "vitest";
import { SYNC_BODY_SCHEMA } from "../protocol";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

const body = (clientUpdatedAt: string) => ({
  id: UUID_A,
  kind: "lote_status_update" as const,
  targetId: UUID_B,
  novoStatus: "aprovado",
  clientUpdatedAt,
});

const emMin = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

describe("SYNC_BODY_SCHEMA — clientUpdatedAt", () => {
  it("aceita data passada", () => {
    expect(SYNC_BODY_SCHEMA.safeParse(body(emMin(-60))).success).toBe(true);
  });

  it("aceita pequena folga de relógio (+2 min)", () => {
    expect(SYNC_BODY_SCHEMA.safeParse(body(emMin(2))).success).toBe(true);
  });

  it("recusa data de 1 hora no futuro", () => {
    expect(SYNC_BODY_SCHEMA.safeParse(body(emMin(60))).success).toBe(false);
  });

  it("recusa data forjada em 2099", () => {
    expect(SYNC_BODY_SCHEMA.safeParse(body("2099-01-01T00:00:00.000Z")).success).toBe(false);
  });
});
