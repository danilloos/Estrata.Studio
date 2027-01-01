/**
 * T-189 (a) — toda Server Action exportada checa a sessão no próprio arquivo.
 *
 * A RLS continua sendo a fronteira de autorização; este teste garante a
 * defesa em profundidade: cada `export async function` de um arquivo
 * "use server" chama um guard de `lib/auth` (ou um helper local / outra
 * action do mesmo arquivo que chama). Exceções = actions públicas por
 * desenho (login, recuperação de senha, restauração de conta por token).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const APP_ROOT = path.resolve(__dirname, "../..");

const GUARDS = [
  "requireUser",
  "requireActiveObra",
  "autorizar",
  "podeEscrever",
  "podeAdministrar",
  "podeGerirUsina",
  "podeGerirEquipamento",
  "podeGerirLaboratorio",
  "podeHabilitarLaboratorio",
  "podeGerirJazida",
  "getAdminContext",
  "resolveUserContext",
  "listAccessibleObras",
  "auth.getUser",
];

/** Arquivo :: função — públicas por desenho, com o motivo. */
const PUBLICAS: Record<string, string> = {
  "lib/neon/auth-actions.ts :: entrarAction": "login",
  "lib/neon/auth-actions.ts :: solicitarRecuperacaoAction": "recuperação de senha, sem sessão",
  "lib/neon/auth-actions.ts :: definirSenhaComTokenAction": "token do e-mail, sem sessão",
  "lib/neon/auth-actions.ts :: linkSenhaValidoAction": "token do e-mail, sem sessão; só lê e devolve verdadeiro ou falso",
  "lib/neon/auth-actions.ts :: trocarSenhaAction": "a própria troca valida a sessão no Better Auth",
  "lib/conta/actions.ts :: solicitarRestauracaoAction": "conta cancelada, sem sessão",
  "lib/conta/actions.ts :: restaurarContaComTokenAction": "token do e-mail, sem sessão",
  "lib/lgpd/actions.ts :: clienteDoConviteAction": "token do convite, sem sessão; devolve só nome e slug do cliente (T-269)",
  "lib/logout.ts :: logoutAction": "encerrar sessão não exige sessão válida",
  "app/(operacao)/nfe/actions.ts :: validateUpload": "validação pura do arquivo, não lê nem grava",
};

function arquivosUseServer(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", "__tests__"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) arquivosUseServer(p, acc);
    else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) {
      if (/^\s*["']use server["']/.test(fs.readFileSync(p, "utf8"))) acc.push(p);
    }
  }
  return acc;
}

/** Corpos de funções (exportadas ou não) do arquivo, por nome. */
function funcoes(src: string): Map<string, { exportada: boolean; corpo: string }> {
  const re = /(export\s+)?(?:async\s+)?function\s+(\w+)/g;
  const achados = [...src.matchAll(re)];
  const mapa = new Map<string, { exportada: boolean; corpo: string }>();
  achados.forEach((m, i) => {
    const fim = achados[i + 1]?.index ?? src.length;
    mapa.set(m[2], { exportada: Boolean(m[1]) && /async/.test(m[0]), corpo: src.slice(m.index, fim) });
  });
  return mapa;
}

const chama = (corpo: string, nome: string) =>
  new RegExp(`\\b${nome.replace(".", "\\.")}\\s*\\(`).test(corpo);

function semGuard(arquivo: string): string[] {
  const fns = funcoes(fs.readFileSync(arquivo, "utf8"));
  const guardadas = new Set<string>();
  // Ponto fixo: função é guardada se chama guard ou outra função guardada.
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (const [nome, { corpo }] of fns) {
      if (guardadas.has(nome)) continue;
      const corpoSemAssinatura = corpo.slice(corpo.indexOf("{"));
      if ([...GUARDS, ...guardadas].some((g) => chama(corpoSemAssinatura, g))) {
        guardadas.add(nome);
        mudou = true;
      }
    }
  }
  const rel = path.relative(APP_ROOT, arquivo).split(path.sep).join("/");
  return [...fns]
    .filter(([nome, f]) => f.exportada && !guardadas.has(nome))
    .map(([nome]) => `${rel} :: ${nome}`)
    .filter((chave) => !(chave in PUBLICAS));
}

describe("Server Actions checam a sessão (T-189 a)", () => {
  const arquivos = [
    ...arquivosUseServer(path.join(APP_ROOT, "app")),
    ...arquivosUseServer(path.join(APP_ROOT, "lib")),
  ];

  it("encontra os arquivos 'use server'", () => {
    expect(arquivos.length).toBeGreaterThan(30);
  });

  it("toda action exportada chama um guard de lib/auth", () => {
    expect(arquivos.flatMap(semGuard)).toEqual([]);
  });

  it("a lista de públicas não tem entrada morta", () => {
    const todas = new Set(
      arquivos.flatMap((a) => {
        const rel = path.relative(APP_ROOT, a).split(path.sep).join("/");
        return [...funcoes(fs.readFileSync(a, "utf8"))]
          .filter(([, f]) => f.exportada)
          .map(([n]) => `${rel} :: ${n}`);
      })
    );
    expect(Object.keys(PUBLICAS).filter((k) => !todas.has(k))).toEqual([]);
  });
});
