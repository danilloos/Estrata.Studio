import { betterAuth } from "better-auth";
import { admin, jwt } from "better-auth/plugins";
import { definirPayload } from "./payload.mjs";

const DIA_S = 86_400;

/**
 * Opções do Better Auth, no formato que o aplicativo espera (o mesmo do login gerenciado):
 *  - cookie `__Secure-neon-auth.session_token` (prefixo `neon-auth` + cookie seguro);
 *  - token ES256 com JWKS em `<caminho base>/.well-known/jwks.json` e `role: "authenticated"`;
 *  - ids uuid, tabelas no esquema `neon_auth` (a conexão usa `search_path=neon_auth`);
 *  - cadastro aberto DESLIGADO: as contas nascem pelo convite e pelo comando da primeira empresa.
 *
 * `deps.aoCriarChave` (opcional): chamado depois de gravar uma chave nova e ANTES de o token assinado com ela sair.
 * É por ele que o JWKS chega ao servidor de dados a tempo (ver `jwks.mjs`).
 */
export function opcoesDoAuth(config, deps = {}) {
  const jwks = {
    keyPairConfig: { alg: "ES256" },
    jwksPath: "/.well-known/jwks.json",
    gracePeriod: config.gracaDias * DIA_S,
    ...(config.rotacaoDias > 0 ? { rotationInterval: config.rotacaoDias * DIA_S } : {}),
  };
  const plugin = {
    jwks,
    // Texto "<n>s", nunca número: número em `expirationTime` é o instante absoluto do vencimento. Sem esta opção
    // a biblioteca usa 15 minutos.
    jwt: { definePayload: definirPayload, expirationTime: `${config.jwtValidadeS}s` },
    ...(deps.aoCriarChave
      ? {
          adapter: {
            createJwk: async (webKey, ctx) => {
              const linha = await ctx.context.adapter.create({ model: "jwks", data: { ...webKey, createdAt: new Date() } });
              await deps.aoCriarChave();
              return linha;
            },
          },
        }
      : {}),
  };
  return {
    baseURL: config.baseUrl,
    basePath: config.basePath,
    secret: config.secret,
    ...(deps.pool ? { database: deps.pool } : {}),
    trustedOrigins: config.trustedOrigins,
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8, autoSignIn: false },
    // Sem limitador interno: o único cliente é o aplicativo, na rede privada, e todos os pedidos chegam do mesmo
    // endereço (o limite por IP viraria um limite global e travaria os usuários). Quem limita tentativas é o aplicativo
    // (app/lib/neon/auth-actions.ts: login 10/min por e-mail e 30/min por IP, contador no banco). O proxy não limita e
    // não há bloqueio de conta (docs/decisoes.md).
    rateLimit: { enabled: false },
    logger: { level: "warn" },
    advanced: {
      cookiePrefix: "neon-auth",
      useSecureCookies: true,
      database: { generateId: "uuid" },
    },
    plugins: [admin(), jwt(plugin)],
  };
}

export function criarAuth(config, deps) {
  return betterAuth(opcoesDoAuth(config, deps));
}
