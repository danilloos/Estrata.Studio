// Log estruturado (uma linha JSON por evento) sem credenciais.
const SENSIVEL = /token|senha|password|passwd|secret|segredo|cookie|authorization|apikey|api_key/i;

function mascarar(valor, profundidade = 0) {
  if (profundidade > 4 || valor === null || typeof valor !== "object") return valor;
  if (Array.isArray(valor)) return valor.map((v) => mascarar(v, profundidade + 1));
  const saida = {};
  for (const [k, v] of Object.entries(valor)) saida[k] = SENSIVEL.test(k) ? "[oculto]" : mascarar(v, profundidade + 1);
  return saida;
}

export function linhaDeLog(nivel, msg, campos = {}, agora = Date.now()) {
  return JSON.stringify({ t: new Date(agora).toISOString(), nivel, msg, ...mascarar(campos) });
}

const ORDEM = { debug: 10, info: 20, warn: 30, error: 40 };

export function criarLog(nivelMinimo = "info", saida = process.stdout) {
  const minimo = ORDEM[nivelMinimo] ?? ORDEM.info;
  const escrever = (nivel) => (msg, campos) => {
    if ((ORDEM[nivel] ?? 0) >= minimo) saida.write(linhaDeLog(nivel, msg, campos) + "\n");
  };
  return { debug: escrever("debug"), info: escrever("info"), warn: escrever("warn"), error: escrever("error") };
}

/** Caminho sem a consulta; o token de redefinição de senha que vem como segmento do caminho também é ocultado. */
export function caminhoSemConsulta(url) {
  if (!url) return "";
  const caminho = url.split("?")[0];
  return caminho.replace(/(\/reset-password\/)[^/]+/, "$1[oculto]");
}
