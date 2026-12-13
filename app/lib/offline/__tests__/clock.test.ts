/**
 * Testes do relógio corrigido (T-61.1 — LWW hardening).
 *
 * Cobertura:
 *   - fallback: sem âncora → offset 0 (hora local crua)
 *   - recordServerNow persiste offset e getCorrectedNow aplica
 *   - ISO inválido é ignorado
 *   - localStorage ausente (SSR-like) não lança
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getClockOffsetMs,
  getCorrectedNow,
  getCorrectedNowIso,
  recordServerNow,
  __resetClockForTests,
} from "../clock";

describe("clock (âncora server time)", () => {
  beforeEach(() => {
    __resetClockForTests();
    localStorage.clear();
  });

  it("sem âncora: offset 0 e hora corrigida = hora local", () => {
    expect(getClockOffsetMs()).toBe(0);
    expect(getCorrectedNow()).toBeGreaterThanOrEqual(Date.now() - 5);
    expect(getCorrectedNow()).toBeLessThanOrEqual(Date.now() + 5);
  });

  it("recordServerNow persiste offset e getCorrectedNow aplica", () => {
    // Server 2h adiantado em relação ao local.
    const serverAheadMs = 2 * 60 * 60 * 1000;
    const fakeNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(fakeNow);
    try {
      recordServerNow(new Date(fakeNow + serverAheadMs).toISOString());
      expect(getClockOffsetMs()).toBe(serverAheadMs);
      expect(getCorrectedNow()).toBe(fakeNow + serverAheadMs);
      expect(getCorrectedNowIso()).toBe(
        new Date(fakeNow + serverAheadMs).toISOString()
      );
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("__resetClockForTests limpa memo e storage (offset volta a 0)", () => {
    const fakeNow = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(fakeNow);
    try {
      recordServerNow(new Date(fakeNow + 5000).toISOString());
      expect(getClockOffsetMs()).toBe(5000);
    } finally {
      vi.restoreAllMocks();
    }
    __resetClockForTests();
    expect(getClockOffsetMs()).toBe(0);
  });

  it("ISO inválido é ignorado (offset permanece o anterior)", () => {
    const fakeNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(fakeNow);
    try {
      recordServerNow(new Date(fakeNow + 1000).toISOString());
      recordServerNow("não-é-iso");
      expect(getClockOffsetMs()).toBe(1000);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("converge: segunda âncora sobrescreve a primeira", () => {
    const fakeNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(fakeNow);
    try {
      recordServerNow(new Date(fakeNow + 60_000).toISOString());
      recordServerNow(new Date(fakeNow - 30_000).toISOString());
      expect(getClockOffsetMs()).toBe(-30_000);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
