import http from "node:http";
import pg from "pg";
import { toNodeHandler } from "better-auth/node";
import { criarAuth } from "./auth.mjs";
import { criarPublicadorJwks } from "./jwks.mjs";
import { caminhoSemConsulta } from "./log.mjs";

/** Pool com `search_path=neon_auth`: o Better Auth acha as tabelas sem configuração de esquema. */
export function criarPool(databaseUrl) {
  return new pg.Pool({ connectionString: databaseUrl, options: "-c search_path=neon_auth", max: 10 });
}

async function esperarBanco(pool, log, tentativas = 30) {
  for (let i = 1; ; i++) {
    try {
      await pool.query("select 1");
      return;
    } catch (e) {
      if (i >= tentativas) throw new Error(`banco inacessível depois de ${tentativas} tentativas: ${e.code ?? e.message}`);
      log.warn("banco ainda não responde, tentando de novo", { tentativa: i, codigo: e.code });
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

/**
 * Sobe o serviço. Devolve `{ porta, auth, fechar }`. Lança com mensagem clara se o banco não responde ou se as tabelas
 * do esquema neon_auth não existem (rode `npm run migrar` antes).
 */
export async function iniciarServidor(config, { log, pool = criarPool(config.databaseUrl) }) {
  await esperarBanco(pool, log);
  const { rows } = await pool.query("select to_regclass('neon_auth.jwks') as jwks, to_regclass('neon_auth.\"user\"') as usuario");
  if (!rows[0].jwks || !rows[0].usuario) {
    throw new Error("as tabelas do esquema neon_auth não existem: rode a migração do serviço (npm run migrar) antes de subir");
  }

  let auth;
  let pronto = false;
  const publicador = config.jwksArquivo
    ? criarPublicadorJwks({
        obterJwks: () => auth.api.getJwks(),
        arquivo: config.jwksArquivo,
        notificar: async () => {
          await pool.query("select pg_notify('pgrst', 'reload config')");
        },
        log,
      })
    : null;

  // Chave nova: publica o JWKS, avisa o PostgREST e espera um instante para ele terminar de recarregar (o aviso é
  // assíncrono e o PostgREST não confirma). Só acontece na criação de chave (rotação), nunca por pedido comum.
  const aoCriarChave = publicador
    ? async () => {
        await publicador.publicar();
        if (config.jwksEsperaMs > 0) await new Promise((r) => setTimeout(r, config.jwksEsperaMs));
      }
    : undefined;
  auth = criarAuth(config, { pool, aoCriarChave });

  let parar = () => {};
  if (publicador) {
    // Garante que existe uma chave ANTES da primeira publicação (a criação passa pelo gancho, que publica).
    await auth.api.getJwks();
    await publicador.publicar();
    parar = publicador.iniciar(config.jwksIntervaloS);
  }
  pronto = true;

  const handler = toNodeHandler(auth);
  const servidor = http.createServer(async (req, res) => {
    const inicio = Date.now();
    const caminho = caminhoSemConsulta(req.url);
    if (caminho === "/healthz") {
      try {
        await pool.query("select 1");
        res.statusCode = pronto ? 200 : 503;
        res.end(pronto ? "ok" : "iniciando");
      } catch {
        res.statusCode = 503;
        res.end("banco indisponível");
      }
      return;
    }
    res.on("finish", () => log.info("pedido", { metodo: req.method, caminho, status: res.statusCode, ms: Date.now() - inicio }));
    return handler(req, res);
  });
  await new Promise((resolve, reject) => {
    servidor.once("error", reject);
    servidor.listen(config.porta, "0.0.0.0", resolve);
  });
  const porta = servidor.address().port;
  log.info("serviço de login ouvindo", { porta, caminhoBase: config.basePath, jwks: Boolean(publicador) });

  return {
    porta,
    auth,
    pool,
    async fechar() {
      parar();
      await new Promise((r) => servidor.close(r));
      await pool.end();
    },
  };
}
