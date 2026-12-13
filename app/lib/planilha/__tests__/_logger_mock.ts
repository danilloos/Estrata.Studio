import { vi } from "vitest";

/** Logger falso compartilhado pelos testes de leitor: `warn` é espionável. */
export const warn = vi.fn();
export const moduloLogger = {
  logger: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() },
};
