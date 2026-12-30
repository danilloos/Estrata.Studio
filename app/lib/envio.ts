/**
 * Identificador do envio (0199, DECISÃO-231): gerado no aparelho, vai junto de cada gravação que não pode ser repetida
 * (cadastro de aplicação, foto anexada). O banco absorve o repetido. Aqui só a conferência do formato, igual no
 * aparelho e no servidor; valor ausente ou fora do formato vale como "sem identificador" (tela antiga).
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function envioIdOuNada(valor: unknown): string | undefined {
  return typeof valor === "string" && UUID_RE.test(valor) ? valor.toLowerCase() : undefined;
}
