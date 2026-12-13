import { describe, it, expect, vi, afterEach } from "vitest";

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  })
);
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));

import SwatchLayout from "../layout";

/**
 * T-214 D1: /dev/swatch é ferramenta de desenvolvimento (o passe visual local
 * usa). Em produção responde 404.
 */
describe("/dev/swatch — layout", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("em produção chama notFound()", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => SwatchLayout({ children: null })).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("em desenvolvimento devolve os filhos", () => {
    vi.stubEnv("NODE_ENV", "development");
    const filho = "conteudo";
    expect(SwatchLayout({ children: filho })).toBe(filho);
    expect(notFoundMock).not.toHaveBeenCalled();
  });
});
