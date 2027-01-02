/**
 * Tela — Nota fiscal por arquivo (XML ou PDF): envio e conferência. Modelo: `sondagens/importar`.
 * A obra vem do cookie; quem só consulta recebe o aviso, como nas outras importações. O layout de `/nfe` já
 * exige `podeVerRelatorios`; a gravação vale por `podeEscrever`, a mesma função da action.
 */

import { podeEscrever, requireActiveObra, SO_CONSULTA } from "@/lib/auth";
import { BackLink } from "@/components/ui/BackLink";
import { listLigantes } from "@/lib/nfe/queries";
import { listUsinas } from "@/lib/usina/queries";
import { listTanquesForSelect } from "@/lib/tanque_ligante/queries";
import { ImportarNotas } from "./ImportarNotas";

export default async function ImportarNotasPage() {
  const obraId = await requireActiveObra();
  const pode = await podeEscrever(obraId);
  const [ligantes, usinas, tanques] = pode
    ? await Promise.all([listLigantes(), listUsinas(obraId), listTanquesForSelect(obraId)])
    : [[], [], []];

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 p-4 lg:p-6">
      <BackLink href="/nfe" label="Notas fiscais" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Enviar arquivos de nota fiscal</h1>
        <p className="mt-1 max-w-2xl text-app-body text-lichen">
          Envie o XML ou o PDF das notas de ligante. O sistema lê cada arquivo e mostra uma lista para você conferir. Só o que você confirmar é
          gravado, com o arquivo original guardado. PDF só de imagem não é lido: o arquivo fica guardado e você preenche os dados à mão.
        </p>
      </header>

      {pode ? (
        <ImportarNotas ligantes={ligantes} usinas={usinas} tanques={tanques} />
      ) : (
        <p className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-lichen" data-testid="so-consulta">
          {SO_CONSULTA}
        </p>
      )}
    </div>
  );
}
