import { reduzirDadosBrasilapi } from "@/lib/domain/brasilapi";

/**
 * Lê o campo oculto `dados_brasilapi` (resposta da BrasilAPI guardada pela tela) e devolve só os campos
 * que o app pode gravar (T-260, DECISÃO-87 D16). O valor vem do navegador: nunca é gravado sem reduzir.
 * JSON ausente ou malformado → nulo (o cadastro segue com os campos planos).
 */
export function lerDadosBrasilapi(formData: FormData): Record<string, unknown> | null {
  const bruto = formData.get("dados_brasilapi");
  if (typeof bruto !== "string" || !bruto.trim()) return null;
  try {
    return reduzirDadosBrasilapi(JSON.parse(bruto));
  } catch {
    return null;
  }
}
