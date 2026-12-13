import { lerConfig } from "./config.mjs";
import { criarLog } from "./log.mjs";
import { iniciarServidor } from "./servidor.mjs";

const r = lerConfig(process.env);
if (!r.ok) {
  process.stderr.write("Serviço de login: configuração inválida, não vou subir.\n");
  for (const e of r.erros) process.stderr.write(`  - ${e}\n`);
  process.exit(1);
}

const log = criarLog(r.config.nivelLog);
try {
  const s = await iniciarServidor(r.config, { log });
  const encerrar = async (sinal) => {
    log.info("encerrando", { sinal });
    await s.fechar().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", () => encerrar("SIGTERM"));
  process.on("SIGINT", () => encerrar("SIGINT"));
} catch (e) {
  log.error("falha ao subir o serviço de login", { erro: String(e?.message ?? e) });
  process.exit(1);
}
