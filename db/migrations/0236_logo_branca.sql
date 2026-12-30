-- 0236 — logo branca do cliente (DECISÃO-391): versão para fundo escuro, mostrada na barra esquerda da plataforma.
--
-- O que muda: coluna `tenant.logo_branca_url`, vazia para todos os clientes. Vazia, a barra mostra a logo padrão em placa branca.
-- Quem escreve: só a ação de envio de logo do aplicativo, pela conexão do dono; por isso não há GRANT de UPDATE (caso C1492).
-- Quem lê: quem já lê a linha do cliente (GRANT SELECT da tabela e política da 0001).
-- Janela entre banco e aplicativo: aplicar ANTES do aplicativo novo; o aplicativo antigo ignora a coluna.
-- Desfazer: `alter table public.tenant drop column logo_branca_url;` (o aplicativo novo não abre sem ela).

alter table public.tenant add column logo_branca_url text;

comment on column public.tenant.logo_branca_url is
  'Endereço da logo branca, PNG com fundo transparente, para a barra esquerda escura. Vazio = logo padrão em placa branca. 0236.';
