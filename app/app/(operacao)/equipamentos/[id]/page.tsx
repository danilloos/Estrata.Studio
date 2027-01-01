/**
 * Tela — Detalhe/edição de Equipamento (T-69).
 * QR code (para colar no equipamento) + status de calibração + form de edição.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { podeGerirEquipamento, requireUser } from "@/lib/auth";
import { findEntryByTipo } from "@/lib/domain/ensaio_catalogo";
import { formatDate } from "@/lib/domain/format";
import { EQUIPAMENTO_TIPO_LABEL } from "@/lib/equipamento/schema";
import { getEquipamentoById } from "@/lib/equipamento/queries";
import { EquipamentoFormPanel } from "../EquipamentoFormPanel";
import { ImprimirIcon } from "@/components/icons/acao";
import { BackLink } from "@/components/ui/BackLink";
import { CadastroLeitura } from "@/components/ui/CadastroLeitura";
import { QrCode } from "@/components/ui/QrCode";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  computeCalibracaoStatus,
  calibracaoToBadgeStatus,
  CALIBRACAO_STATUS_LABEL,
} from "@/lib/equipamento/status";
import { APP_URL } from "@/lib/app-url";

export default async function EquipamentoDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const [equipamento, podeGerir] = await Promise.all([getEquipamentoById(id), podeGerirEquipamento()]);
  if (!equipamento) notFound();

  const status = computeCalibracaoStatus(equipamento.data_validade);
  const qrValue = `${APP_URL}/equipamentos/${equipamento.id}`;

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="equipamento-detalhe-page">
      <BackLink href="/equipamentos" label="Equipamentos" />

      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink font-mono">{equipamento.codigo}</h1>
          <p className="text-app-body text-lichen mt-1">{equipamento.descricao}</p>
        </div>
        <StatusBadge
          status={calibracaoToBadgeStatus(status)}
          label={CALIBRACAO_STATUS_LABEL[status]}
        />
      </header>

      {status === "vencido" && (
        <div
          className="rounded-md border border-status-block-dot bg-status-block-bg text-status-block-text px-4 py-3 text-app-body"
          role="alert"
          data-testid="equipamento-alerta-vencido"
        >
          Certificado de calibração vencido. Ensaios com este equipamento seguem permitidos,
          mas o registro do ensaio exibirá este aviso — regularize a calibração assim que possível.
        </div>
      )}
      {status === "a_vencer" && (
        <div
          className="rounded-md border border-status-warn-dot bg-status-warn-bg text-status-warn-text px-4 py-3 text-app-body"
          data-testid="equipamento-alerta-a-vencer"
        >
          Certificado vence em até 60 dias — programe a recalibração.
        </div>
      )}

      <div className="bg-paper border border-subtle rounded-lg p-6 flex flex-col sm:flex-row gap-6 items-start">
        <QrCode
          value={qrValue}
          label={equipamento.codigo}
          size={140}
          ariaLabel={`QR Code do equipamento ${equipamento.codigo} — imprimir e colar no equipamento`}
        />
        <div className="space-y-3">
          <p className="text-app-label text-lichen max-w-sm">
            Cole a etiqueta no equipamento. A leitura do QR no celular mostra se
            a calibração está em dia. A etiqueta traz a validade: a cada
            calibração, imprima outra.
          </p>
          <Link
            href={`/etiquetas/equipamento?equipamento=${equipamento.id}`}
            data-testid="equipamento-btn-etiqueta"
            className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
          >
            <ImprimirIcon aria-hidden="true" />
            Imprimir etiqueta
          </Link>
        </div>
      </div>

      <div className="bg-paper border border-subtle rounded-lg p-6">
        <h2 className="font-sans font-bold text-forest-ink text-lg mb-4">{podeGerir ? "Editar cadastro" : "Cadastro"}</h2>
        {podeGerir ? (
          <EquipamentoFormPanel equipamento={equipamento} />
        ) : (
          <CadastroLeitura
            quemEdita="Só o administrador ou o gestor edita este cadastro."
            campos={[
              ["Tipo", equipamento.tipo && EQUIPAMENTO_TIPO_LABEL[equipamento.tipo]],
              ["Marca", equipamento.marca],
              ["Certificado", equipamento.numero_certificado],
              ["Calibração em", equipamento.data_calibracao && formatDate(equipamento.data_calibracao)],
              ["Validade", equipamento.data_validade && formatDate(equipamento.data_validade)],
              ["Ensaios", equipamento.tipos_ensaio.map((t) => findEntryByTipo(t)?.label ?? t).join(", ")],
              ["Observação", equipamento.observacao],
            ]}
          />
        )}
      </div>
    </div>
  );
}
