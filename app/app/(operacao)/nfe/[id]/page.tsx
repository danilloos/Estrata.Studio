import { notFound } from "next/navigation";
import { requireActiveObra } from "@/lib/auth";
import {
  getNfeById,
  listLotesByNf,
  listAnexosByNf,
  getAnexoSignedUrl,
  getFichaResumoByNfe,
  getNfeArquivoDados,
  listItensByNf,
} from "@/lib/nfe/queries";
import { NfeDetalhe } from "./NfeDetalhe";

/**
 * Tela 5 — Detalhe da NF-e (T-12 / T-O0).
 *
 * Server Component que busca NF + lotes + anexos (RLS filtra por tenant+
 * obra automaticamente). Se a NF não existe ou não é acessível pelo
 * usuário, `notFound()` devolve **404 real** — corrigindo o bug do
 * placeholder anterior (devolvia 200 para qualquer id).
 *
 * Visual: tela de detalhe da NF-e (ver `DESIGN.md`).
 *
 * Aceite T-12 (auditoria 2026-07-15):
 *   "página de detalhe deve retornar 404 real (notFound()) para id
 *    inexistente/inacessível — validado live que o placeholder hoje devolve 200".
 */
export default async function NfeDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const obraId = await requireActiveObra();
  const { id } = params;

  const [nf, lotes, anexos, analiseMaterial, arquivo, itens] = await Promise.all([
    getNfeById(id, obraId),
    listLotesByNf(id),
    listAnexosByNf(id),
    getFichaResumoByNfe(id),
    getNfeArquivoDados(id, obraId),
    listItensByNf(id),
  ]);

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!nf) {
    notFound();
  }

  // URLs assinadas para download dos anexos (bucket privado).
  // Paralelo — cada `getAnexoSignedUrl` faz 1 chamada ao Storage API; para
  // N anexos pequeno (NF-e tipicamente tem 1-2 PDFs) é aceitável. Se crescer,
  // trocar por `createSignedUrls` (batch) em T-12.1.
  const urlEntries = await Promise.all(
    anexos.map(async (a) => [a.id, await getAnexoSignedUrl(a.storage_key)] as const)
  );
  const anexoUrls = new Map<string, string>();
  for (const [anexoId, url] of urlEntries) {
    if (url) anexoUrls.set(anexoId, url);
  }

  return (
    <NfeDetalhe
      nf={nf}
      lotes={lotes}
      anexos={anexos}
      anexoUrls={anexoUrls}
      analiseMaterial={analiseMaterial}
      arquivo={arquivo}
      itens={itens}
    />
  );
}
