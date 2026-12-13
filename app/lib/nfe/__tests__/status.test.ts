import { describe, it, expect } from "vitest";
import {
  NFE_STATUSES,
  isNFeStatus,
  type NFeStatus,
} from "../status";

describe("nfe/status", () => {
  describe("NFE_STATUSES", () => {
    it("contém exatamente 4 status canônicos", () => {
      expect(NFE_STATUSES).toHaveLength(4);
    });

    it('inclui rascunho/valido/pendente/bloqueado', () => {
      expect(NFE_STATUSES).toContain("rascunho");
      expect(NFE_STATUSES).toContain("valido");
      expect(NFE_STATUSES).toContain("pendente");
      expect(NFE_STATUSES).toContain("bloqueado");
    });

    it("não inclui status de outras entidades (lote: liberado)", () => {
      // liberado é de lote, não de NF-e
      expect((NFE_STATUSES as readonly string[]).includes("liberado")).toBe(false);
    });
  });

  describe("isNFeStatus", () => {
    it("aceita os 4 status canônicos", () => {
      expect(isNFeStatus("rascunho")).toBe(true);
      expect(isNFeStatus("valido")).toBe(true);
      expect(isNFeStatus("pendente")).toBe(true);
      expect(isNFeStatus("bloqueado")).toBe(true);
    });

    it("rejeita strings fora do domínio", () => {
      expect(isNFeStatus("liberado")).toBe(false); // é de lote
      expect(isNFeStatus("aprovado")).toBe(false); // é de dosagem
      expect(isNFeStatus("")).toBe(false);
      expect(isNFeStatus("RASCUNHO")).toBe(false); // case-sensitive
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "bloqueado";
      if (isNFeStatus(input)) {
        // Aqui `input` deve estar tipado como NFeStatus
        const _typed: NFeStatus = input;
        expect(_typed).toBe("bloqueado");
      } else {
        throw new Error("deveria ter refinado o tipo");
      }
    });
  });
});
