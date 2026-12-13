// Publicação do JWKS para o servidor de dados (PostgREST).
//
// O PostgREST lê as chaves de um ARQUIVO (PGRST_JWT_SECRET=@/caminho), não de uma URL, e só relê o arquivo quando a
// configuração é recarregada. Este módulo mantém o arquivo em dia e manda o aviso de recarga pelo próprio banco:
// `NOTIFY pgrst, 'reload config'` (o PostgREST escuta o canal `pgrst`). Sem socket do Docker, sem sinal entre contêineres.
//
// Quando roda: (1) na partida, antes de o serviço se declarar saudável; (2) logo depois de uma chave nova ser criada
// (gancho em `auth.mjs`), ANTES de o token assinado com ela sair; (3) a cada `intervalo` segundos, como rede de
// segurança. Chave velha continua no arquivo durante o período de graça do Better Auth, então token emitido antes da
// rotação segue valendo até expirar.
import { mkdirSync, renameSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";

/** JSON estável: chaves ordenadas por `kid`, para a comparação não depender da ordem que o banco devolve. */
export function serializarJwks(jwks) {
  const keys = [...(jwks?.keys ?? [])].sort((a, b) => String(a.kid).localeCompare(String(b.kid)));
  return JSON.stringify({ keys });
}

function gravarAtomico(arquivo, texto) {
  mkdirSync(dirname(arquivo), { recursive: true });
  const temp = join(dirname(arquivo), `.jwks-${process.pid}-${Date.now()}.tmp`);
  try {
    writeFileSync(temp, texto, { mode: 0o644 });
    chmodSync(temp, 0o644);
    renameSync(temp, arquivo);
  } catch (e) {
    rmSync(temp, { force: true });
    throw e;
  }
}

/**
 * @param {{obterJwks: () => Promise<{keys: object[]}>, arquivo: string, notificar: () => Promise<void>, log: object}} deps
 */
export function criarPublicadorJwks({ obterJwks, arquivo, notificar, log }) {
  let ultimo = null;
  let avisoPendente = false;
  let emAndamento = Promise.resolve();

  async function umaVez() {
    const jwks = await obterJwks();
    if (!jwks?.keys?.length) throw new Error("JWKS sem chave: o serviço de dados recusaria todos os tokens");
    const texto = serializarJwks(jwks);
    let mudou = false;
    if (texto !== ultimo) {
      gravarAtomico(arquivo, texto);
      ultimo = texto;
      avisoPendente = true;
      mudou = true;
      log.info("JWKS gravado", { chaves: jwks.keys.length, kids: jwks.keys.map((k) => k.kid) });
    }
    if (avisoPendente) {
      await notificar();
      avisoPendente = false;
      log.info("serviço de dados avisado para recarregar as chaves");
      return true;
    }
    return mudou;
  }

  return {
    /** Serializa as chamadas: duas voltas ao mesmo tempo não disputam o arquivo. Rejeita se algo falhar. */
    publicar() {
      const proxima = emAndamento.then(umaVez, umaVez);
      emAndamento = proxima.catch(() => {});
      return proxima;
    },
    /** Rede de segurança: roda `publicar` a cada `intervaloS` segundos, só registrando falhas. */
    iniciar(intervaloS) {
      const t = setInterval(() => {
        this.publicar().catch((e) => log.error("falha ao publicar o JWKS", { erro: String(e?.message ?? e) }));
      }, intervaloS * 1000);
      t.unref?.();
      return () => clearInterval(t);
    },
  };
}
