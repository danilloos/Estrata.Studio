import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObraPacote, Pacote } from "@/lib/campo/acesso";
import type { Api, Falha } from "../api";
import { criarSessao, horaDoServidor, obrasDoTurno, telaDe, venceu, type Cofre } from "../sessao";

const P1 = "00000000-0000-4000-8000-000000000001";
const P2 = "00000000-0000-4000-8000-000000000002";
const concessao = (id: string, podeGravar: boolean) => ({
  id,
  nome: `Concessão ${id.slice(-1)}`,
  codigo: null,
  logoUrl: null,
  rodovias: ["BR-000"],
  podeGravar,
});
const pacote = (...c: ReturnType<typeof concessao>[]): Pacote => ({
  ok: true,
  serverNow: "2026-12-30T12:00:00.000Z",
  usuario: { id: "00000000-0000-4000-8000-0000000000aa", nome: "Fiscal de Teste" },
  cliente: { nome: "Cliente Exemplo", logoUrl: null },
  concessoes: c,
  obras: [],
  equipamentos: [],
});
const obra = (id: string, concessaoId: string | null, ensaios: ObraPacote["ensaios"] = ["FE04"]): ObraPacote => ({
  id,
  nome: `Obra ${id}`,
  concessaoId,
  ensaios,
  limites: {},
  tracos: [],
  fe02: [],
});
const falha = (codigo: Falha["codigo"], esperaS?: number): Falha => ({ ok: false, codigo, erro: `falha ${codigo}`, esperaS });

let guardado: string | null;
const cofre: Cofre = {
  ler: async () => guardado,
  gravar: async (v) => {
    guardado = v;
  },
  apagar: async () => {
    guardado = null;
  },
};
const api = { entrar: vi.fn<Api["entrar"]>(), pacote: vi.fn<Api["pacote"]>(), enviar: vi.fn<Api["enviar"]>(), sair: vi.fn<Api["sair"]>() };
const nova = (agora = "2026-12-30T12:00:05.000Z") => criarSessao(cofre, api, () => new Date(agora));

beforeEach(() => {
  vi.resetAllMocks();
  guardado = null;
  api.entrar.mockResolvedValue({ ok: true, token: "tok-1" });
  api.pacote.mockResolvedValue({ ok: true, pacote: pacote(concessao(P1, true), concessao(P2, false)) });
  api.sair.mockResolvedValue(undefined);
});

describe("sessão do aplicativo", () => {
  it("entrar guarda token e pacote, nunca a senha, e já escolhe a única concessão em que a pessoa grava", async () => {
    const r = await nova().entrar("fiscal@exemplo.invalid", "senha-inventada");
    expect(r.aviso).toBeNull();
    expect(r.estado).toMatchObject({ token: "tok-1", concessaoId: P1, baixadoEm: "2026-12-30T12:00:05.000Z" });
    expect(telaDe(r.estado)).toBe("inicio");
    expect(guardado).not.toContain("senha-inventada");
  });

  it("a hora do servidor sai do último pacote, mesmo com o relógio do celular errado", async () => {
    // Pacote das 12h00min00s recebido quando o celular marcava 12h00min05s: ele está 5 s adiantado.
    const { estado } = await nova().entrar("fiscal@exemplo.invalid", "x");
    expect(horaDoServidor(estado, new Date("2026-12-30T14:00:05.000Z")).toISOString()).toBe("2026-12-30T14:00:00.000Z");
  });

  it("mostra as obras da concessão do turno e as que não têm concessão; sem ensaio liberado, a obra não aparece", async () => {
    const obras = [obra("a", P1), obra("b", P2), obra("c", null), obra("d", P1, [])];
    api.pacote.mockResolvedValue({ ok: true, pacote: { ...pacote(concessao(P1, true)), obras } });
    const { estado } = await nova().entrar("a@exemplo.invalid", "x");
    expect(obrasDoTurno(estado).map((o) => o.id)).toEqual(["a", "c"]);
  });

  it("quem só faz ficha de ensaio entra direto, sem concessão a escolher; sem nada liberado, continua na preparação", async () => {
    api.pacote.mockResolvedValue({ ok: true, pacote: { ...pacote(concessao(P1, false)), obras: [obra("a", P1)] } });
    expect(telaDe((await nova().entrar("a@exemplo.invalid", "x")).estado)).toBe("inicio");
    api.pacote.mockResolvedValue({ ok: true, pacote: pacote(concessao(P1, false)) });
    expect(telaDe((await nova().entrar("a@exemplo.invalid", "x")).estado)).toBe("preparar");
  });

  it("reabrir sem internet traz os mesmos dados", async () => {
    await nova().entrar("fiscal@exemplo.invalid", "x");
    api.pacote.mockResolvedValue(falha("rede"));
    const estado = await nova().abrir();
    expect(estado.pacote?.usuario.nome).toBe("Fiscal de Teste");
    expect(telaDe(estado)).toBe("inicio");
  });

  it("com mais de uma concessão para gravar, a pessoa escolhe; em concessão só de consulta não escolhe", async () => {
    api.pacote.mockResolvedValue({ ok: true, pacote: pacote(concessao(P1, true), concessao(P2, true)) });
    const s = nova();
    const r = await s.entrar("a@exemplo.invalid", "x");
    expect(telaDe(r.estado)).toBe("preparar");
    expect(telaDe(await s.escolher(P2))).toBe("inicio");

    api.pacote.mockResolvedValue({ ok: true, pacote: pacote(concessao(P1, true), concessao(P2, false)) });
    const depois = await s.atualizar();
    expect(depois.estado.concessaoId).toBe(P1);
    expect((await s.escolher(P2)).concessaoId).toBe(P1);
  });

  it("senha recusada não guarda nada e devolve a espera", async () => {
    api.entrar.mockResolvedValue(falha("unauthorized", 15));
    const r = await nova().entrar("a@exemplo.invalid", "x");
    expect(r.aviso).toMatchObject({ erro: "falha unauthorized", esperaS: 15 });
    expect(guardado).toBeNull();
    expect(telaDe(r.estado)).toBe("entrar");
  });

  it("sem aceite da política fica em Preparar com o aviso, e tentar de novo termina a entrada", async () => {
    api.pacote.mockResolvedValueOnce(falha("aceite"));
    const s = nova();
    const r = await s.entrar("a@exemplo.invalid", "x");
    expect(r.aviso?.codigo).toBe("aceite");
    expect(telaDe(r.estado)).toBe("preparar");
    expect(telaDe((await s.atualizar()).estado)).toBe("inicio");
  });

  it("atualizar sem rede mantém os dados; sessão terminada pede a senha e mantém os dados da mesma pessoa", async () => {
    const s = nova();
    await s.entrar("a@exemplo.invalid", "x");
    api.pacote.mockResolvedValue(falha("rede"));
    expect(telaDe((await s.atualizar()).estado)).toBe("inicio");
    api.pacote.mockResolvedValue(falha("unauthorized"));
    const r = await s.atualizar();
    expect(telaDe(r.estado)).toBe("entrar");
    expect(r.estado.pacote).not.toBeNull();

    api.pacote.mockResolvedValue(falha("rede"));
    expect(telaDe((await s.entrar("A@exemplo.invalid ", "x")).estado)).toBe("inicio");
  });

  it("outra pessoa que entra nunca vê os dados da anterior", async () => {
    const s = nova();
    await s.entrar("a@exemplo.invalid", "x");
    api.pacote.mockResolvedValue(falha("rede"));
    const r = await s.entrar("b@exemplo.invalid", "x");
    expect(r.estado.pacote).toBeNull();
    expect(guardado).not.toContain("Fiscal de Teste");
  });

  it("sair apaga tudo do aparelho mesmo sem rede", async () => {
    const s = nova();
    await s.entrar("a@exemplo.invalid", "x");
    const estado = await s.sair();
    expect(api.sair).toHaveBeenCalledWith("tok-1");
    expect(guardado).toBeNull();
    expect(telaDe(estado)).toBe("entrar");
  });

  it("vence depois de 12 horas sem falar com o servidor, ou com o relógio atrasado de propósito", async () => {
    const { estado } = await nova().entrar("a@exemplo.invalid", "x");
    expect(venceu(estado, new Date("2026-12-31T00:00:00.000Z"))).toBe(false);
    expect(venceu(estado, new Date("2026-12-31T00:00:06.000Z"))).toBe(true);
    expect(venceu(estado, new Date("2026-12-29T23:00:00.000Z"))).toBe(true);
  });

  it("vencida, nem o sinal de volta destrava sem a senha; os dados continuam no aparelho", async () => {
    await nova().entrar("a@exemplo.invalid", "x");
    api.pacote.mockClear();
    const s = nova("2026-12-31T06:00:00.000Z");
    await s.abrir();
    const r = await s.atualizar();
    expect(api.pacote).not.toHaveBeenCalled();
    expect(telaDe(r.estado)).toBe("entrar");
    expect(r.aviso?.erro).toMatch(/12 horas/);
    expect(r.estado.pacote).not.toBeNull();

    // A senha conferida pelo servidor recomeça a contagem, mesmo se os dados não baixarem logo depois.
    api.pacote.mockResolvedValue(falha("rede"));
    expect(telaDe((await s.entrar("a@exemplo.invalid", "x")).estado)).toBe("inicio");
    expect(telaDe((await s.atualizar()).estado)).toBe("inicio");
  });

  it("dados guardados pela versão anterior contam a partir da última vez que foram baixados", async () => {
    await nova().entrar("a@exemplo.invalid", "x");
    const antigo = JSON.parse(guardado!);
    delete antigo.contatoEm;
    guardado = JSON.stringify(antigo);
    expect(venceu(await nova().abrir(), new Date("2026-12-31T06:00:00.000Z"))).toBe(true);
  });

  it("cofre ilegível ou de forma antiga começa do zero", async () => {
    guardado = "{quebrado";
    expect(telaDe(await nova().abrir())).toBe("entrar");
    guardado = JSON.stringify({ token: 7 });
    expect(telaDe(await nova().abrir())).toBe("entrar");
  });
});
