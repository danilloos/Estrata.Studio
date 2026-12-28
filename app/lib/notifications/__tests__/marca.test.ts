import { beforeEach, describe, expect, it, vi } from "vitest";
import { APP_URL } from "@/lib/app-url";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";

const { linhas, lerPublico, filtros } = vi.hoisted(() => ({
  linhas: { app_user: [] as unknown[], tenant: [] as unknown[], erro: null as unknown },
  lerPublico: vi.fn(),
  filtros: [] as unknown[][],
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (tabela: "app_user" | "tenant") => {
      const consulta = {
        // Como o construtor de verdade (`lib/db/sql-builder`): só nome de coluna, sem tabela ligada.
        select: (cols: string) => {
          if (!cols.split(",").every((c) => /^[a-z_][a-z0-9_]*$/.test(c.trim()))) throw new Error(`identificador não suportado: ${cols}`);
          return consulta;
        },
        in: (...a: unknown[]) => (filtros.push([tabela, ...a]), consulta),
        eq: (...a: unknown[]) => (filtros.push([tabela, ...a]), consulta),
        limit: async () => ({ data: linhas.erro ? null : linhas[tabela], error: linhas.erro }),
      };
      return consulta;
    },
  }),
}));
vi.mock("@/lib/neon/storage", async (original) => ({ ...(await original<object>()), lerPublico }));

import { marcaDoCliente, marcaDoDestinatario } from "../marca";
import { renderEmailShell } from "../email-shell";

/** Só o cabeçalho do PNG interessa: assinatura, IHDR, largura e altura. */
function png(largura: number, altura: number): Response {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(largura, 16);
  b.writeUInt32BE(altura, 20);
  return new Response(b, { headers: { "content-type": "image/png" } });
}

const CLIENTE = {
  nome: "Cliente Teste",
  logo_url: "/api/arquivos/publico/tenant-logos/t1/logo.png?v=7",
  cor_acento: "#0A7D3C",
};
const BASE = { preheader: "Resumo", titulo: "Título", paragrafos: ["Corpo."], motivo: "Motivo." };
const CTA = { label: "Entrar", href: `${APP_URL}/login` };

beforeEach(() => {
  linhas.app_user = [{ tenant_id: "t1" }];
  linhas.tenant = [CLIENTE];
  linhas.erro = null;
  filtros.length = 0;
  lerPublico.mockReset().mockResolvedValue(png(1200, 300));
});

describe("marca do cliente nos e-mails (DECISÃO-410)", () => {
  it("acha o cliente pelo endereço de quem recebe e devolve nome, logo absoluta com medida e cor", async () => {
    expect(await marcaDoDestinatario("Ana@Exemplo.test")).toEqual({
      nome: "Cliente Teste",
      cor: "#0A7D3C",
      logo: { url: `${APP_URL}${CLIENTE.logo_url}`, largura: 192, altura: 48 },
    });
    expect(filtros).toEqual([
      ["app_user", "email", ["Ana@Exemplo.test", "ana@exemplo.test"]],
      ["tenant", "id", "t1"],
    ]);
    expect(lerPublico).toHaveBeenCalledWith("tenant-logos", "t1/logo.png");
  });

  it("pelo cliente já conhecido, dá a mesma marca", async () => {
    expect((await marcaDoCliente("t1"))?.nome).toBe("Cliente Teste");
    expect(filtros[0]).toEqual(["tenant", "id", "t1"]);
  });

  it("logo larga cabe em 240 px e logo alta em 48 px, sem deformar", async () => {
    lerPublico.mockResolvedValueOnce(png(1000, 100));
    expect((await marcaDoCliente("t1"))?.logo).toMatchObject({ largura: 240, altura: 24 });
    lerPublico.mockResolvedValueOnce(png(300, 300));
    expect((await marcaDoCliente("t1"))?.logo).toMatchObject({ largura: 48, altura: 48 });
  });

  it("logo de fora do sistema, ausente, que não é PNG ou que sumiu: fica o nome escrito", async () => {
    for (const logo_url of [null, "https://outro.example/logo.png", "/login"]) {
      linhas.tenant = [{ ...CLIENTE, logo_url }];
      expect((await marcaDoCliente("t1"))?.logo).toBeNull();
    }
    expect(lerPublico).not.toHaveBeenCalled();
    linhas.tenant = [CLIENTE];
    lerPublico.mockResolvedValueOnce(null);
    expect((await marcaDoCliente("t1"))?.logo).toBeNull();
    lerPublico.mockResolvedValueOnce(new Response("GIF89a", { headers: { "content-type": "image/gif" } }));
    expect((await marcaDoCliente("t1"))?.logo).toBeNull();
    lerPublico.mockRejectedValueOnce(new Error("rede"));
    expect(await marcaDoCliente("t1")).toMatchObject({ nome: "Cliente Teste", logo: null });
  });

  it("endereço sem conta, em dois clientes ou com o banco fora: marca do produto, sem derrubar o envio", async () => {
    linhas.app_user = [];
    expect(await marcaDoDestinatario("x@y.test")).toBeNull();
    linhas.app_user = [{ tenant_id: "t1" }, { tenant_id: "t2" }];
    expect(await marcaDoDestinatario("x@y.test")).toBeNull();
    linhas.erro = { message: "fora" };
    expect(await marcaDoDestinatario("x@y.test")).toBeNull();
  });
});

describe("moldura do e-mail com a marca do cliente", () => {
  const logo = { url: `${APP_URL}${CLIENTE.logo_url}`, largura: 192, altura: 48 };

  it("logo do cliente no topo e a cor dele no botão; o produto só no rodapé", () => {
    const { html, text } = renderEmailShell({ ...BASE, cta: CTA, marca: { nome: "Cliente Teste", cor: "#0B5D33", logo } });
    expect(html.match(/<img\b/g)).toHaveLength(2); // logo do cliente e grafismo do pé
    expect(html).toContain(`<img src="${logo.url}" width="192" height="48" alt="Cliente Teste"`);
    expect(html).toMatch(/bgcolor="#0b5d33"/i);
    expect(html.split("<!--rodape-->")[0]).not.toContain(NOME_PRODUTO);
    expect(html.split("<!--rodape-->")[1]).toContain(ENDOSSO_FABRICANTE);
    expect(text.split("\n")[0]).toBe("Cliente Teste");
  });

  it("cor clara é escurecida até o rótulo do botão se ler; cor padrão mantém o botão de sempre", () => {
    const amarelo = renderEmailShell({ ...BASE, cta: CTA, marca: { nome: "C", cor: "#FFE000", logo: null } }).html;
    expect(amarelo).not.toMatch(/bgcolor="#ffe000"/i);
    const semMarca = renderEmailShell({ ...BASE, cta: CTA }).html;
    const padrao = renderEmailShell({ ...BASE, cta: CTA, marca: { nome: "C", cor: "#0B4F86", logo: null } }).html;
    const fundo = (h: string) => /<td align="center" bgcolor="([^"]+)"/.exec(h)?.[1];
    expect(fundo(padrao)).toBe(fundo(semMarca));
  });

  it("sem logo, o nome do cliente sai escrito e escapado, sem imagem", () => {
    const { html } = renderEmailShell({ ...BASE, marca: { nome: "Vias <b>Sul</b>", cor: null, logo: null } });
    const imagens = html.match(/<img\b[^>]*>/g) ?? [];
    expect(imagens).toHaveLength(1);
    expect(imagens[0]).toContain("/brand/grafismo-email.png"); // só o grafismo do pé; nenhuma logo
    expect(html).toContain("Vias &lt;b&gt;Sul&lt;/b&gt;");
  });
});
