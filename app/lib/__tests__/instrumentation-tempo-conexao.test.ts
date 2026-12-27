// @vitest-environment node
import net from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureRequestError: vi.fn() }));
vi.mock("@/sentry.server.config", () => ({}));
vi.mock("@/lib/lgpd/purga_fotos", () => ({ deveRodarPurga: () => false, purgarFotosOriginaisNoArranque: vi.fn() }));
vi.mock("@/lib/neon/limpeza-protecao", () => ({ deveRodarLimpeza: () => false, iniciarLimpezaDiaria: vi.fn() }));
vi.mock("@/lib/tarefa/nc/aviso_prazo", () => ({ deveRodarAvisoPrazo: () => false, iniciarAvisoPrazo: vi.fn() }));

const padrao = net.getDefaultAutoSelectFamilyAttemptTimeout();

beforeEach(() => net.setDefaultAutoSelectFamilyAttemptTimeout(250));
afterEach(() => {
  net.setDefaultAutoSelectFamilyAttemptTimeout(padrao);
  vi.unstubAllEnvs();
});

it("a partida do servidor dá 2 s a cada endereço do banco, não os 250 ms do Node", async () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  const { register } = await import("@/instrumentation");
  await register();
  expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(2000);
});
