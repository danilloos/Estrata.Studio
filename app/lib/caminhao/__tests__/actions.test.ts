import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeCadastrarCaminhao: vi.fn(),
  criarCaminhao: vi.fn(),
  enviarFotoCaminhao: vi.fn(),
  trocarMotorista: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "user-1" }),
  podeCadastrarCaminhao: h.podeCadastrarCaminhao,
}));
vi.mock("../queries", () => ({
  criarCaminhao: h.criarCaminhao,
  enviarFotoCaminhao: h.enviarFotoCaminhao,
  trocarMotorista: h.trocarMotorista,
}));

import { criarCaminhaoAction, enviarFotoCaminhaoAction, trocarMotoristaAction } from "../actions";

const EMP = "11111111-1111-4111-8111-111111111111";
const CAM = "22222222-2222-4222-8222-222222222222";

function form(campos: Record<string, string | File>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}
const JPEG = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "f.jpg", { type: "image/jpeg" });
const SVG = () => new File(["<svg onload=alert(1)/>"], "f.svg", { type: "image/jpeg" });

beforeEach(() => {
  vi.clearAllMocks();
  h.podeCadastrarCaminhao.mockResolvedValue(true);
  h.criarCaminhao.mockResolvedValue({ id: CAM });
  h.enviarFotoCaminhao.mockResolvedValue({ ok: true });
  h.trocarMotorista.mockResolvedValue({ ok: true });
});

describe("criarCaminhaoAction", () => {
  const ok = {
    empreiteira_id: EMP, placa: "abc-1d23", capacidade_t: "20", capacidade_m3: "12",
    motorista_nome: "José", motorista_whatsapp: "71 99999-8888",
  };

  it("motorista vai normalizado para o cadastro", async () => {
    await criarCaminhaoAction(null, form(ok));
    expect(h.criarCaminhao).toHaveBeenCalledWith(
      expect.objectContaining({ motorista_nome: "José", motorista_whatsapp: "5571999998888" })
    );
  });

  it("quem não pode cadastrar é recusado antes de gravar (mesma função do botão)", async () => {
    h.podeCadastrarCaminhao.mockResolvedValue(false);
    const r = await criarCaminhaoAction(null, form(ok));
    expect(r).toMatchObject({ ok: false });
    expect(h.criarCaminhao).not.toHaveBeenCalled();
  });

  it("dados inválidos voltam como erro de campo", async () => {
    const r = await criarCaminhaoAction(null, form({ ...ok, placa: "XX" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { placa: expect.any(String) } });
    expect(h.criarCaminhao).not.toHaveBeenCalled();
  });

  it("cria com a placa normalizada e devolve o id", async () => {
    const r = await criarCaminhaoAction(null, form(ok));
    expect(r).toEqual({ ok: true, id: CAM });
    expect(h.criarCaminhao).toHaveBeenCalledWith(
      expect.objectContaining({ empreiteira_id: EMP, placa: "ABC1D23", capacidade_t: 20, capacidade_m3: 12 })
    );
  });

  it("erro do banco volta como frase", async () => {
    h.criarCaminhao.mockResolvedValue({ error: "Já existe um caminhão com esta placa neste cliente." });
    const r = await criarCaminhaoAction(null, form(ok));
    expect(r).toEqual({ ok: false, error: "Já existe um caminhão com esta placa neste cliente." });
  });
});

describe("enviarFotoCaminhaoAction", () => {
  it("quem não pode cadastrar é recusado", async () => {
    h.podeCadastrarCaminhao.mockResolvedValue(false);
    const r = await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "frontal", foto: JPEG() }));
    expect(r).toMatchObject({ ok: false });
    expect(h.enviarFotoCaminhao).not.toHaveBeenCalled();
  });

  it("recusa ângulo desconhecido, arquivo vazio e foto acima de 8 MB", async () => {
    expect(await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "topo", foto: JPEG() }))).toMatchObject({ ok: false });
    expect(await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "frontal" }))).toMatchObject({ ok: false });
    const grande = new File([new Uint8Array(8 * 1024 * 1024 + 1)], "g.jpg", { type: "image/jpeg" });
    const r = await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "frontal", foto: grande }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/8 MB/) });
    expect(h.enviarFotoCaminhao).not.toHaveBeenCalled();
  });

  it("valida o tipo pelo CONTEÚDO: SVG com tipo declarado de imagem é recusado", async () => {
    const r = await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "frontal", foto: SVG() }));
    expect(r).toMatchObject({ ok: false });
    expect(h.enviarFotoCaminhao).not.toHaveBeenCalled();
  });

  it("foto válida segue com o mime detectado", async () => {
    const r = await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "lateral", foto: JPEG() }));
    expect(r).toEqual({ ok: true });
    expect(h.enviarFotoCaminhao).toHaveBeenCalledWith(
      expect.objectContaining({ caminhaoId: CAM, angulo: "lateral", mime: "image/jpeg" })
    );
  });

  it("erro do envio volta como frase", async () => {
    h.enviarFotoCaminhao.mockResolvedValue({ error: "Falha no upload." });
    const r = await enviarFotoCaminhaoAction(null, form({ caminhao_id: CAM, angulo: "lateral", foto: JPEG() }));
    expect(r).toEqual({ ok: false, error: "Falha no upload." });
  });
});

describe("trocarMotoristaAction (DECISÃO-79)", () => {
  it("quem não pode cadastrar caminhão não troca (mesma função do botão)", async () => {
    h.podeCadastrarCaminhao.mockResolvedValue(false);
    const r = await trocarMotoristaAction(null, form({ caminhao_id: CAM, motorista_nome: "Novo", motorista_whatsapp: "71999998888" }));
    expect(r).toMatchObject({ ok: false });
    expect(h.trocarMotorista).not.toHaveBeenCalled();
  });
  it("WhatsApp inválido volta como erro de campo", async () => {
    const r = await trocarMotoristaAction(null, form({ caminhao_id: CAM, motorista_nome: "Novo", motorista_whatsapp: "123" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { motorista_whatsapp: expect.any(String) } });
  });
  it("troca com o número normalizado", async () => {
    const r = await trocarMotoristaAction(null, form({ caminhao_id: CAM, motorista_nome: "Novo", motorista_whatsapp: "(71) 99999-8888" }));
    expect(r).toEqual({ ok: true });
    expect(h.trocarMotorista).toHaveBeenCalledWith(CAM, "Novo", "5571999998888");
  });
});

describe("sem cadastro de empreiteira pelo fiscal (DECISÃO-75)", () => {
  it("o módulo de actions não exporta mais criarEmpreiteiraRapidaAction", async () => {
    const mod = await import("../actions");
    expect(Object.keys(mod)).not.toContain("criarEmpreiteiraRapidaAction");
  });
});
