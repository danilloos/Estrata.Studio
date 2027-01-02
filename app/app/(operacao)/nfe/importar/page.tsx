/**
 * Tela — Nota fiscal por arquivo (XML ou PDF): envio e conferência. Modelo: `sondagens/importar`.
 * A obra vem do cookie; quem só consulta recebe o aviso, como nas outras importações. O layout de `/nfe` já
 * exige `podeVerRelatorios`; a gravação vale por `podeEscrever`, a mesma função da action.
 * A nota se liga a um pedido em aberto: sem a lista de pedidos a tela não deixa enviar.
 */

import { podeEscrever, requireActiveObra, SO_CONSULTA } from "@/lib/auth";
import { BackLink } from "@/components/ui/BackLink";
import { listFornecedores } from "@/lib/nfe/queries";
import { MSG_FORNECEDORES_NFE } from "@/lib/nfe/schema";
import { lerPedidosEmAberto } from "@/lib/ligante_conta/queries";
import { listTanquesForSelect } from "@/lib/tanque_ligante/queries";
import { ImportarNotas } from "./ImportarNotas";

export default async function ImportarNotasPage() {
  const obraId = await requireActiveObra();
  const pode = await podeEscrever(obraId);
  const [pedidos, fornecedores, tanques] = pode
    ? await Promise.all([lerPedidosEmAberto(obraId), listFornecedores(), listTanquesForSelect(obraId)])
    : [null, null, []];

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 p-4 lg:p-6">
      <BackLink href="/nfe" label="Notas fiscais" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Enviar arquivos de nota fiscal</h1>
        <p className="mt-1 max-w-2xl text-app-body text-lichen">
          Envie o XML ou o PDF das notas de ligante. O sistema lê cada arquivo e mostra uma lista para você conferir. Só o que você confirmar é
          gravado, com o arquivo original guardado. A nota se liga a um pedido em aberto do fornecedor. PDF só de imagem não é lido: o arquivo
          fica guardado e você preenche os dados à mão.
        </p>
      </header>

      {!pode || !pedidos ? (
        <p className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-lichen" data-testid="so-consulta">
          {SO_CONSULTA}
        </p>
      ) : !fornecedores ? (
        <p role="alert" className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-status-block-text" data-testid="nfe-fornecedores-erro">
          {MSG_FORNECEDORES_NFE}
        </p>
      ) : !pedidos.ok ? (
        <p role="alert" className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-status-block-text" data-testid="nfe-pedidos-erro">
          {pedidos.error}
        </p>
      ) : (
        <ImportarNotas
          pedidos={pedidos.pedidos}
          fornecedores={fornecedores.map((f) => ({ id: f.id, nome: f.nome }))}
          tanques={tanques}
        />
      )}
    </div>
  );
}
