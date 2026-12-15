// Leitura e validação da configuração do serviço de login. Pura: recebe o ambiente, devolve valores ou erros.
// Nunca inclui o valor de uma variável na mensagem de erro (o segredo e a URL do banco ficam fora do log).

const PLACEHOLDER = /^(troque|change|exemplo|placeholder|segredo-de-exemplo|xxx)/i;

function origemHttp(valor) {
  try {
    const u = new URL(valor);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u;
  } catch {
    return null;
  }
}

function inteiro(env, nome, padrao, { min, max }, erros) {
  const bruto = env[nome]?.trim();
  if (!bruto) return padrao;
  const n = Number(bruto);
  if (!Number.isInteger(n) || n < min || n > max) {
    erros.push(`${nome} deve ser um número inteiro entre ${min} e ${max}.`);
    return padrao;
  }
  return n;
}

/** @returns {{ok:true, config:object} | {ok:false, erros:string[]}} */
export function lerConfig(env) {
  const erros = [];

  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) erros.push("DATABASE_URL é obrigatória (conexão Postgres do serviço de login).");
  else if (!/^postgres(ql)?:\/\//i.test(databaseUrl)) erros.push("DATABASE_URL deve começar com postgresql://.");

  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) erros.push("BETTER_AUTH_SECRET é obrigatório (segredo do serviço; gere um aleatório de 32 caracteres ou mais).");
  else if (secret.length < 32) erros.push("BETTER_AUTH_SECRET deve ter 32 caracteres ou mais.");
  else if (PLACEHOLDER.test(secret)) erros.push("BETTER_AUTH_SECRET ainda é o valor de exemplo: gere um segredo aleatório.");

  let baseUrl = "";
  const bruto = env.BETTER_AUTH_URL?.trim();
  if (!bruto) erros.push("BETTER_AUTH_URL é obrigatória (endereço do serviço, sem caminho, por exemplo http://auth:3000).");
  else {
    const u = origemHttp(bruto);
    if (!u) erros.push("BETTER_AUTH_URL deve ser um endereço http(s), por exemplo http://auth:3000.");
    else if (u.pathname.replace(/\/+$/, "") !== "") erros.push("BETTER_AUTH_URL não leva caminho: o caminho vai em AUTH_BASE_PATH.");
    else baseUrl = u.origin;
  }

  const basePath = env.AUTH_BASE_PATH?.trim() || "/auth";
  if (!basePath.startsWith("/") || (basePath.length > 1 && basePath.endsWith("/")) || basePath === "/") {
    erros.push("AUTH_BASE_PATH deve começar com / e não terminar com / (padrão /auth).");
  }

  const origensBrutas = (env.AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const trustedOrigins = [];
  if (origensBrutas.length === 0) erros.push("AUTH_TRUSTED_ORIGINS é obrigatória (origens do aplicativo, separadas por vírgula).");
  for (const o of origensBrutas) {
    const u = o === "*" ? null : origemHttp(o);
    if (!u) erros.push("AUTH_TRUSTED_ORIGINS aceita só origens http(s) completas, sem curinga (https://app.exemplo.com.br).");
    else trustedOrigins.push(u.origin);
  }

  const porta = inteiro(env, "PORT", 3000, { min: 1, max: 65535 }, erros);
  const jwksIntervaloS = inteiro(env, "AUTH_JWKS_INTERVALO_S", 5, { min: 1, max: 3600 }, erros);
  const jwksEsperaMs = inteiro(env, "AUTH_JWKS_ESPERA_MS", 500, { min: 0, max: 5000 }, erros);
  const rotacaoDias = inteiro(env, "AUTH_JWKS_ROTACAO_DIAS", 90, { min: 0, max: 3650 }, erros);
  const gracaDias = inteiro(env, "AUTH_JWKS_GRACA_DIAS", 2, { min: 1, max: 3650 }, erros);
  // Mínimo 120 s: o aplicativo renova o token 60 s antes do fim; com validade menor a renovação seria quase contínua.
  const jwtValidadeS = inteiro(env, "AUTH_JWT_VALIDADE_S", 300, { min: 120, max: 900 }, erros);

  const jwksArquivo = env.AUTH_JWKS_ARQUIVO?.trim() || null;
  if (jwksArquivo && !jwksArquivo.startsWith("/")) erros.push("AUTH_JWKS_ARQUIVO deve ser um caminho absoluto.");

  const nivelLog = env.LOG_LEVEL?.trim() || "info";

  if (erros.length) return { ok: false, erros };
  return {
    ok: true,
    config: { databaseUrl, secret, baseUrl, basePath, trustedOrigins, porta, jwksArquivo, jwksIntervaloS, jwksEsperaMs, rotacaoDias, gracaDias, jwtValidadeS, nivelLog },
  };
}
