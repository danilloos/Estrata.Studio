import { ConfereIcon } from "@/components/icons/sinais";
import {
  PAPEIS_ASSINAR_LAUDO,
  PAPEIS_EMITIR_FICHA_NAO_VALIDADA,
  PAPEIS_EMITIR_FICHA_REPROVADA,
  PAPEIS_PREENCHER_FICHA,
  PAPEIS_RECEBER_REMESSA,
  PAPEIS_REGISTRAR_APLICACAO,
  PAPEIS_VALIDAR_FICHA,
  PAPEIS_VER_FICHAS,
  PAPEIS_VER_RELATORIOS,
  PAPEL_LABORATORIO,
  ROLE_LABEL,
  USER_ROLES,
} from "@/lib/admin/schema";

const papeis = (lista: readonly (typeof USER_ROLES)[number][]) => Object.fromEntries(lista.map((r) => [r, true]));

/**
 * `/admin/permissoes` — matriz por papel, READ-ONLY (T-88).
 *
 * Documental: reflete o RBAC real que as policies de RLS já aplicam, não é
 * um editor de papel customizado — o produto tem 7 papéis fixos
 * (`public.user_role`), sem permissão granular por ação no banco.
 */
/** `soAdminCliente`: o banco pede `is_tenant_admin`, marca do usuário; nenhum papel da concessão basta sozinho. */
const ACOES: { acao: string; permitido: Partial<Record<(typeof USER_ROLES)[number], boolean>>; soAdminCliente?: true }[] = [
  { acao: "Validar ficha (validar ou reprovar, depois de assinada)", permitido: papeis(PAPEIS_VALIDAR_FICHA) },
  // 0259: assina só quem o administrador marcou no cadastro do laboratório; o papel sozinho não basta.
  { acao: "Assinar o laudo da ficha (só o laboratorista responsável marcado no cadastro do laboratório)", permitido: papeis(PAPEIS_ASSINAR_LAUDO) },
  { acao: "Marcar o laboratorista responsável no cadastro do laboratório (só o administrador do cliente)", permitido: {}, soAdminCliente: true },
  // 0226: o laboratório preenche ficha (rascunho, em coleta e em ensaio), vê as fichas e recebe remessa de testemunho,
  // e só isso. 0227: nas fichas ele também escolhe o equipamento e o lote e descarta o próprio rascunho (as linhas
  // abaixo já o cobrem); só vê o nome da obra. Não valida, não reprova, não manda repetir, não despacha remessa, não vê obra, cadastro, mapa nem NC.
  { acao: "Preencher ficha de ensaio (rascunho, em coleta e em ensaio)", permitido: papeis(PAPEIS_PREENCHER_FICHA) },
  // 0247: da mistura, o laboratório vê só nome, faixa e teor de projeto.
  { acao: "Escolher a mistura (traço de projeto) da ficha de ensaio (o laboratório, só na ficha que ele abriu)", permitido: papeis(PAPEIS_PREENCHER_FICHA) },
  { acao: "Ver fichas de ensaio", permitido: papeis(PAPEIS_VER_FICHAS) },
  // 0240: o laboratório lê as decisões só das fichas dele, com o motivo.
  { acao: "Ver as decisões da ficha e o motivo de cada uma", permitido: papeis(PAPEIS_VER_FICHAS) },
  // 0228: PDF sai antes da validação só com faixa NÃO VALIDADO e marca d'água, e cada emissão fica no histórico da ficha.
  // 0259: e só depois da assinatura (a ficha decidida antes de a assinatura existir sai com uma nota).
  // Planilha só depois da validação. Ficha reprovada: o PDF (com a mesma marca) sai para todo papel que vê fichas.
  { acao: "Baixar PDF da ficha ainda não validada, com marca, depois de assinada", permitido: papeis(PAPEIS_EMITIR_FICHA_NAO_VALIDADA) },
  { acao: "Baixar PDF da ficha reprovada, com marca, depois de assinada", permitido: papeis(PAPEIS_EMITIR_FICHA_REPROVADA) },
  { acao: "Baixar PDF e planilha da ficha já validada (o PDF, depois de assinada)", permitido: papeis(PAPEIS_VER_FICHAS) },
  // 0245: o laboratório só vê os envios do laboratório a que o administrador o ligou.
  { acao: "Receber envio de testemunhos e conferir as peças (o laboratório, só os envios dele)", permitido: papeis(PAPEIS_RECEBER_REMESSA) },
  { acao: "Corrigir a conferência de um testemunho (com motivo; o registro anterior fica no histórico)", permitido: papeis(PAPEIS_RECEBER_REMESSA) },
  { acao: "Registrar amostra colhida, imprimir a etiqueta e enviar ao laboratório (o laboratório só registra a que chegou sem registro)", permitido: { admin: true, gestor: true, operador: true, fiscal_usina: true, apontador: true, laboratorio: true } },
  { acao: "Corrigir os dados da amostra antes do envio (o campo e o laboratório, só a que registraram)", permitido: { admin: true, gestor: true, operador: true, fiscal_usina: true, apontador: true, laboratorio: true } },
  { acao: "Registrar ou corrigir a chegada da amostra ao laboratório (o laboratório, só as dele)", permitido: papeis(PAPEIS_RECEBER_REMESSA) },
  { acao: "Ligar a amostra à ficha de ensaio (o laboratório, só na ficha que ele abriu)", permitido: papeis(PAPEIS_PREENCHER_FICHA) },
  { acao: "Decidir sobre amostra que chegou com problema: ensaiar assim mesmo ou pedir nova amostra (com motivo)", permitido: { admin: true, gestor: true } },
  { acao: "Cancelar amostra ou envio de amostras (com motivo)", permitido: { admin: true, gestor: true } },
  { acao: "Dar ciência de testemunho danificado ou que não chegou", permitido: { admin: true, gestor: true } },
  // 0246: a decisão vale para o registro atual do laboratório e já dá a ciência; o laudo só sai quando nada falta.
  { acao: "Decidir sobre testemunho danificado: ensaiar assim mesmo ou pedir nova extração (com motivo)", permitido: { admin: true, gestor: true } },
  { acao: "Marcar camada de testemunho para não ensaiar, com motivo, ou desfazer a marca", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Ligar o usuário do laboratório a um laboratório do cadastro", permitido: {}, soAdminCliente: true },
  // 0244: a guia sai com número automático; o que foi despachado só muda pelo gestor ou administrador, com motivo.
  { acao: "Despachar envio de testemunhos ao laboratório", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Retirar testemunho de envio despachado ou cancelar o envio (com motivo; depois que uma peça chega, só sai a que não chegou)", permitido: { admin: true, gestor: true } },
  // 0231 (DECISÃO-365): reservar códigos de testemunho e imprimir etiquetas = escrever na concessão; anular = gestor ou administrador.
  { acao: "Reservar códigos de testemunho e imprimir etiquetas (até 50 por vez)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Anular código de testemunho reservado e sem uso (com motivo)", permitido: { admin: true, gestor: true } },
  // 0234 (DECISÃO-385): moldagem de concreto (CPC-0001) e cilindros. Cadastrar = escrever na concessão; o laboratório lê e liga o
  // cilindro à ficha que pode preencher, mas não cria nem edita moldagem.
  { acao: "Cadastrar moldagem de concreto e seus cilindros (código CPC)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Ligar cilindro de concreto à ficha de rompimento (FE07 e FE08)", permitido: papeis(PAPEIS_PREENCHER_FICHA) },
  // 0235: corrigir o cadastro da moldagem (com motivo, mesmo com cilindro ligado) = quem cadastra; cancelar = gestor ou administrador.
  { acao: "Corrigir cadastro de moldagem de concreto (com motivo; a ficha ligada não muda)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Cancelar moldagem de concreto registrada por engano (com motivo; sem cilindro ligado a ficha)", permitido: { admin: true, gestor: true } },
  // 0232 (DECISÃO-383/384): reabrir testemunho extraído por engano = gestor ou administrador, com motivo; recusado com peça em remessa.
  { acao: "Reabrir testemunho extraído por engano (com motivo; recusado se está em envio ao laboratório)", permitido: { admin: true, gestor: true } },
  // T-272 F4 (DECISÃO-108/109, 0162): ficha validada/reprovada/repetida/descartada só muda com validador.
  { acao: "Reabrir ou mudar status de ficha finalizada", permitido: { admin: true, gestor: true } },
  // 0183: ficha já decidida (status final, ou que já teve decisão final registrada) só o administrador do cliente apaga;
  // rascunho, em coleta e em ensaio sem decisão final seguem apagáveis por quem edita a ficha.
  { acao: "Cadastrar e editar equipamento e laboratório, e habilitar laboratório na obra", permitido: { admin: true, gestor: true } },
  { acao: "Cadastrar tanque de ligante e ajustar o saldo de RAP da usina", permitido: { admin: true, gestor: true } },
  // 0265 (DECISÃO-525 item 15, DECISÃO-527 item 16): densidade de campo e cancelamento com motivo; espelham `densidade_obra_insert` e `cancelar_registro`.
  { acao: "Confirmar densidade medida em campo", permitido: { admin: true, gestor: true } },
  { acao: "Cancelar fresagem, transferência de RAP, pilha ou densidade (com motivo; o operador cancela só o que ele mesmo lançou)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Cancelar jazida (com motivo; só o admin do cliente)", permitido: {}, soAdminCliente: true },
  { acao: "Cadastrar e editar jazida, registrar análise e liberar etapa (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  { acao: "Apagar ficha já decidida (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  // T-272 F10 (DECISÃO-115, 0165): vínculo ficha-equipamento trava igual à ficha finalizada.
  { acao: "Vincular ou desvincular equipamento em ficha finalizada", permitido: { admin: true, gestor: true } },
  {
    acao: "Lançar ensaio",
    permitido: { admin: true, gestor: true, operador: true },
  },
  // GATE_DEFAULTS.bloquear_lote: sem regra do cliente, quem escreve na obra bloqueia.
  { acao: "Bloquear lote, com justificativa (o cliente pode exigir gestor no plano de controle)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Encerrar NC", permitido: { admin: true, gestor: true } },
  // 0230: cancelar NC pede segunda pessoa. Quem pediu não confirma; outro gestor da obra ou o administrador confirma.
  { acao: "Pedir ou confirmar cancelamento de NC (quem confirma é outra pessoa, nunca quem pediu)", permitido: { admin: true, gestor: true } },
  // 0242: quem só acompanha a obra contesta por escrito; a etapa não muda. Espelha pode_contestar_nc.
  { acao: "Contestar NC ou pedir reabertura (só quem acompanha a obra sem lançar dados nela)", permitido: { leitor: true } },
  { acao: "Responder contestação ou pedido de reabertura de NC (nunca o próprio)", permitido: { admin: true, gestor: true } },
  {
    acao: "Mover NC de etapa (operador só se for o responsável da NC; voltar de etapa exige motivo escrito) e repetir o ensaio que abriu a NC",
    permitido: { admin: true, gestor: true },
  },
  // T-250 (DECISÃO-73): papéis da usina. Espelham pode_fiscalizar_usina / pode_apontar (0127).
  { acao: "Cadastrar usina e ligar a obra", permitido: { admin: true, gestor: true } },
  { acao: "Abrir e fechar lote na usina", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  // DECISÃO-73: reabrir lote fechado (com justificativa) é do admin/gestor; espelha pode_reabrir_lote (0136).
  { acao: "Reabrir lote fechado (com justificativa)", permitido: { admin: true, gestor: true } },
  // T-272 F7 (DECISÃO-109, 0163): reabrir período fechado, com justificativa gravada; espelha `podeReabrirPeriodo`.
  { acao: "Reabrir período de medição fechado (com justificativa)", permitido: { admin: true, gestor: true } },
  { acao: "Registrar saída do lote", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  // T-250 fatia 4a (DECISÃO-78, migration 0138): pode_registrar_saida (cancelar e destino da retida) e
  // pode_encerrar_retencao (gestor/admin).
  { acao: "Cancelar saída (com motivo, sem descarga)", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  { acao: "Informar destino da carga retida (retorno à usina)", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  { acao: "Encerrar retenção de carga", permitido: { admin: true, gestor: true } },
  // T-250.5 (0141): fn_sync_saida usa pode_registrar_saida; resolver_conferencia_saida usa
  // pode_resolver_conferencia (= pode_reabrir_lote: gestor/admin).
  { acao: "Enviar saída feita sem internet (fila do celular)", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  { acao: "Resolver pendência de conferência da saída (aceitar ou cancelar)", permitido: { admin: true, gestor: true } },
  // 0249: conta de ligante. pode_gerir_ligante (= pode_reabrir_lote) é do gestor e do administrador; pode_receber_ligante
  // inclui o fiscal da usina; marcar a caminho é do gestor e de quem escreve na obra (operador), não do fiscal.
  { acao: "Ver a conta de ligante: pedidos, entregas e chegadas", permitido: { admin: true, gestor: true, operador: true, fiscal_usina: true, leitor: true } },
  { acao: "Pedir ligante, encerrar pedido, cancelar entrega, corrigir ou anular chegada e definir o mínimo da conta", permitido: { admin: true, gestor: true } },
  { acao: "Marcar caminhão de ligante a caminho", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Confirmar a chegada do ligante (peso da balança, número e série da nota)", permitido: { admin: true, gestor: true, operador: true, fiscal_usina: true } },
  // 0275: a nota só grava ligada a um pedido em aberto de fornecedor homologado, e já cria a entrega a caminho
  // (ligante_entrega_da_nota: gestor da usina ou quem escreve em obra ligada à usina). Homologar e manter a lista
  // de CNPJ aceitos pedem is_tenant_admin().
  { acao: "Gravar nota fiscal de ligante ligada a pedido em aberto (cria a entrega a caminho)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Homologar fornecedor de ligante e emulsão", permitido: {}, soAdminCliente: true },
  { acao: "Manter a lista de CNPJ aceitos como destinatário da nota fiscal", permitido: {}, soAdminCliente: true },
  // 0250: medir e registrar saída direta usam pode_receber_ligante; a medição que abre a conta e a anulação, pode_gerir_ligante.
  // 0255: criar a conta sem pedido (ligante_conta_abrir) também é de pode_gerir_ligante.
  { acao: "Registrar medição do tanque de ligante e saída direta para a pista", permitido: { admin: true, gestor: true, operador: true, fiscal_usina: true } },
  { acao: "Abrir a conta de ligante (com ou sem pedido, e a primeira medição do tanque) e anular saída direta", permitido: { admin: true, gestor: true } },
  // 0251: ligante_medicao_decidir e ligante_medicao_anular usam pode_gerir_ligante.
  { acao: "Decidir a diferença da medição do tanque de ligante (ajustar ou manter o saldo) e anular medição", permitido: { admin: true, gestor: true } },
  // DECISÃO-79 (LGPD): pode_ver_motorista / trocar_motorista_caminhao (0138); leitor e apontador não veem.
  { acao: "Ver motorista do caminhão (nome e WhatsApp)", permitido: { admin: true, gestor: true, fiscal_usina: true, operador: true } },
  { acao: "Trocar motorista do caminhão", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  { acao: "Cadastrar caminhão", permitido: { admin: true, gestor: true, fiscal_usina: true } },
  // DECISÃO-75: o fiscal não cadastra empreiteira. A habilitação (obra_empreiteira, com vigência) é
  // do admin do cliente e do gestor da obra (policy oe_manage, migration 0012); o caminhão só aceita
  // empreiteira habilitada e vigente (empreiteira_habilitada_para_mim, migration 0133).
  { acao: "Habilitar empreiteira na obra (vínculo com vigência)", permitido: { admin: true, gestor: true } },
  // P-01: cadastrar a empreiteira em si é só do admin do cliente (policy empreiteira_write, is_tenant_admin).
  { acao: "Cadastrar empreiteira (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  // 0270: contrato, serviço e preço valem por `projetos_ve_preco()`; a pessoa ligada a uma empresa só lê os contratos dela.
  { acao: "Ver e cadastrar contratos, serviços e preços (a pessoa ligada à empresa lê só os contratos dela, sem cadastrar)", permitido: { admin: true, gestor: true } },
  { acao: "Ligar a pessoa a uma empresa (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  // 0271: o valor em reais da produção e da medição vale por `pode_ver_valor_obra` (admin do cliente e gestor da obra).
  { acao: "Ver e informar valor em reais da produção e da medição", permitido: { admin: true, gestor: true } },
  // 0204 (fatia 6): o cadastro manual de aplicação (trecho + aplicação) é só do gestor e do administrador, travado no
  // banco (`pode_gerir_aplicacao`, `podeGerirAplicacao`). O que apontador, fiscal e operador cadastram (inclusive sem
  // internet) fica em pendência até o gestor aceitar ou descartar (`resolver_aplicacao_pendente`).
  { acao: "Cadastrar aplicação à mão (só gestor e administrador)", permitido: { admin: true, gestor: true } },
  {
    acao: "Enviar cadastro manual de aplicação para o gestor decidir (apontador, fiscal e operador)",
    permitido: Object.fromEntries(PAPEIS_REGISTRAR_APLICACAO.map((r) => [r, true])),
  },
  { acao: "Decidir cadastro manual pendente (aceitar ou descartar, com justificativa)", permitido: { admin: true, gestor: true } },
  // 0204 (fatia 5): depois de fechada, a aplicação só se corrige reabrindo; reabrir é do gestor e do administrador, com
  // justificativa gravada na trilha; o apontador corrige e fecha de novo.
  { acao: "Reabrir aplicação fechada (com justificativa)", permitido: { admin: true, gestor: true } },
  // 0189: foto de campo da aplicação (pode_anexar_foto_aplicacao). Quem escreve na obra anexa em qualquer aplicação;
  // apontador e fiscal da usina só nas que registraram. Apagar foto segue de quem escreve na obra.
  {
    acao: "Anexar foto à aplicação (apontador e fiscal da usina só nas que registraram)",
    permitido: Object.fromEntries(PAPEIS_REGISTRAR_APLICACAO.map((r) => [r, true])),
  },
  { acao: "Registrar descarga", permitido: { admin: true, gestor: true, apontador: true } },
  // T-250 fatia 6 (DECISÃO-90): pode_apontar (0127) registra, envia sem internet e informa o retorno da
  // carga recusada na pista; pode_conferir_descarga (0143) = gestor da obra ou admin.
  { acao: "Enviar descarga feita sem internet (fila do celular)", permitido: { admin: true, gestor: true, apontador: true } },
  { acao: "Informar retorno à usina da carga recusada na pista", permitido: { admin: true, gestor: true, apontador: true } },
  { acao: "Encerrar recusa na pista", permitido: { admin: true, gestor: true } },
  { acao: "Conferir descarga (pendência sem internet, cancelar descarga)", permitido: { admin: true, gestor: true } },
  // T-250 6b (DECISÃO-91): ligar_descarga_carga = pode_conferir_descarga. 0204 (P6): fechar_aplicacao_descarga =
  // pode_fechar_aplicacao: quem abriu a aplicação (apontador ou fiscal da usina), o gestor e o administrador.
  { acao: "Fechar aplicação do dia (área) na descarga (quem a abriu; gestor e administrador qualquer uma)", permitido: { admin: true, gestor: true, apontador: true, fiscal_usina: true } },
  { acao: "Ligar descarga à carga certa (carga não encontrada)", permitido: { admin: true, gestor: true } },
  // T-255 (migration 0142): dosagem aprovada ou obsoleta é só leitura para todos os papéis;
  // mudar exige nova revisão.
  { acao: "Editar dosagem aprovada ou obsoleta (crie nova revisão)", permitido: {} },
  // T-272 F3 (migration 0161, DECISÃO-112): pode_aprovar_dosagem = admin do cliente (o gestor prepara e pede);
  // aprovado só sai para obsoleto. O interruptor do gate aprovar_dosagem não vale mais.
  { acao: "Aprovar projeto de dosagem (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  // T-281 (0166/0168/0170): trechos homogêneos, divisão de obra e obra principal do acesso = admin do cliente
  // (podeAdministrar na tela e nas actions; policy obra_update / projeto_update no banco).
  // T-282 (0171): confirmar a localização de um acesso = mesma escrita de obra (policy obra_update, is_tenant_admin).
  { acao: "Recalcular trechos homogêneos, dividir obra por trecho, corrigir a obra principal de um acesso e confirmar a localização de um acesso", permitido: {}, soAdminCliente: true },
  // Superfícies topográficas (0215 a 0221): a tela é só de leitura e usa podeAdministrar; o banco só mostra o arquivo em carga ao admin do cliente.
  { acao: "Ver as superfícies topográficas, os arquivos carregados e o uso do teto de pontos", permitido: {}, soAdminCliente: true },
  // 0268: monitoração do pavimento. Campanha, carga e cancelamento = `pode_escrever_projeto` (`podeEscreverConcessao`); limite = `is_tenant_admin()` (`podeAdministrarCliente`).
  { acao: "Criar campanha de monitoração do pavimento, importar leituras e cancelar carga (com motivo)", permitido: { admin: true, gestor: true, operador: true } },
  { acao: "Cadastrar e editar limite de monitoração do pavimento (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  // DECISÃO-414: /admin/minha-empresa. salvarTenantAction e uploadLogoAction só aceitam o cliente de quem entrou.
  { acao: "Mudar o cadastro, as logos, a cor e o prazo automático das NC da empresa", permitido: {}, soAdminCliente: true },
  { acao: "Gerir usuários", permitido: {}, soAdminCliente: true },
  // T-269 (migration 0148): política de privacidade do cliente = admin do cliente (policy tpp_insert, is_tenant_admin).
  { acao: "Cadastrar política de privacidade do cliente", permitido: {}, soAdminCliente: true },
  // 0256: guarda_carga_definir (is_tenant_admin).
  { acao: "Definir o prazo de guarda das cargas", permitido: {}, soAdminCliente: true },
  // P-04 (0176): podeVerRelatorios nas telas e na exportação; pode_ver_relatorios nas políticas de leitura.
  {
    acao: "Ver relatórios (fichas de ensaio, indicadores e não conformidades)",
    permitido: Object.fromEntries(PAPEIS_VER_RELATORIOS.map((r) => [r, true])),
  },
  // Campo (0180): o fator de pagamento mora em `lote_usinagem_fp`, fechada pela mesma regra de "Ver relatórios"
  // (política so_quem_ve_relatorios). A lista e o detalhe do lote (guarda no layout de /lotes): quem vê relatórios ou o fiscal da usina; o apontador volta à tela inicial.
  {
    acao: "Ver o fator de pagamento do lote",
    permitido: Object.fromEntries(PAPEIS_VER_RELATORIOS.map((r) => [r, true])),
  },
  // 0248: a nota inteira e o PDF seguem "Ver relatórios" (políticas so_quem_ve_relatorios e anexo_nota_so_quem_ve_relatorios).
  // O fiscal da usina lê a visão vw_nota_fiscal_usina: número, datas, fornecedor, toneladas e situação.
  { acao: "Ver a nota fiscal de ligante com o preço e o PDF", permitido: papeis(PAPEIS_VER_RELATORIOS) },
  { acao: "Ver o número da nota fiscal de ligante das usinas da concessão, sem preço", permitido: { ...papeis(PAPEIS_VER_RELATORIOS), fiscal_usina: true } },
  {
    acao: "Abrir a lista e o detalhe do lote",
    permitido: { ...Object.fromEntries(PAPEIS_VER_RELATORIOS.map((r) => [r, true])), fiscal_usina: true },
  },
  // Campo (0178): a tabela de resultados da carta de controle (`ensaio`) segue a mesma regra de "Ver relatórios".
  // O fiscal da usina vê, em cada lote, só a situação do laboratório (Aprovado, Reprovado ou Aguardando), sem números.
  { acao: "Ver só a situação do laboratório de cada lote (sem números nem fichas)", permitido: { fiscal_usina: true } },
  // 0179: a trilha `auditoria` guarda a linha inteira de cada mudança. Policy so_admin_ou_historico_visivel:
  // a trilha inteira (/admin/auditoria) é do admin do cliente e do da plataforma; os demais papéis leem só o
  // histórico de uma tarefa, de um limite de aceitação e de uma fresagem que a RLS da própria tabela já deixa ver.
  { acao: "Ler a trilha de auditoria inteira (só o admin do cliente)", permitido: {}, soAdminCliente: true },
  {
    acao: "Ver o histórico de uma tarefa, de um limite de aceitação ou de uma fresagem que já enxerga",
    // O laboratório não lê tarefa, limite nem fresagem (0226): fica de fora.
    permitido: papeis(USER_ROLES.filter((r) => r !== PAPEL_LABORATORIO)),
  },
  // Campo: NC só vai para quem vê relatórios (lista de pessoas e action recusam fiscal da usina e apontador).
  {
    acao: "Receber uma NC como responsável ou apoio",
    permitido: papeis(PAPEIS_VER_RELATORIOS.filter((r) => r !== "leitor")),
  },
];

function Marca({ pode }: { pode?: boolean }) {
  return pode ? (
    <ConfereIcon role="img" aria-hidden={undefined} aria-label="permitido" className="inline text-status-ok-text" />
  ) : (
    <span className="text-mist">—</span>
  );
}

export default function AdminPermissoesPage() {
  return (
    <div>
      <h1 className="font-display text-app-h1 text-forest-ink">
        Matriz por papel
      </h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Esta tabela mostra o que cada papel faz hoje. Ela não muda permissão: o papel de cada pessoa se escolhe em Usuários.
        Administrador do cliente é uma marca da pessoa e vale em todas as concessões; os outros papéis valem em cada concessão.
      </p>

      <p className="mt-6 text-app-label text-lichen xl:hidden">Role a tabela para o lado para ver todos os papéis.</p>
      <div className="mt-2 xl:mt-6 rounded-card bg-paper elev-lattice overflow-hidden">
        {/* Rola na horizontal dentro do cartão (mesmo padrão do DataTable); a página não estoura. A coluna Ação fica fixa. */}
        <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse">
          <thead>
            <tr className="bg-cabecalho text-forest-ink">
              <th className="sticky left-0 z-10 bg-cabecalho text-left px-4 py-2.5 text-app-eyebrow font-mono">
                Ação
              </th>
              <th className="text-center px-3 py-2.5 text-app-eyebrow font-mono">Administrador do cliente</th>
              {USER_ROLES.map((r) => (
                <th
                  key={r}
                  className="text-center px-3 py-2.5 text-app-eyebrow font-mono"
                >
                  {ROLE_LABEL[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ACOES.map((linha, i) => (
              <tr
                key={linha.acao}
                className={`data-border border-t-0`}
              >
                <td className="sticky left-0 z-10 bg-paper px-4 py-2.5 text-app-cell text-forest-ink">
                  {linha.acao}
                </td>
                <td className="text-center px-3 py-2.5">
                  <Marca pode={linha.soAdminCliente || linha.permitido.admin} />
                </td>
                {USER_ROLES.map((r) => (
                  <td key={r} className="text-center px-3 py-2.5">
                    <Marca pode={linha.permitido[r]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* T-209: o Master Admin não é um papel de `user_role`; entra aqui como nota. */}
      <p data-testid="nota-master-admin" className="mt-4 text-app-body text-lichen max-w-2xl">
        <strong className="text-forest-ink">Master Admin</strong> (equipe da plataforma) fica
        fora desta matriz: dentro do cliente que assumiu, age como administrador desse
        cliente — mesmas ações da coluna Administrador do cliente, só nesse cliente. Quem tem o perfil é
        gerido em{" "}
        <a href="/admin/master-admins" className="underline">
          Master Admins
        </a>
        .
      </p>
    </div>
  );
}
