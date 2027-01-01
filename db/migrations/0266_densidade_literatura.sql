-- Valores médios de densidade da literatura, por material e estado, em t/m³ (DECISÃO-526 e DECISÃO-527, item 16).
-- Cada linha com `fonte` foi conferida no documento citado. Linha com `fonte` nula veio do catálogo antigo
-- (`material_petreo_padrao`), sem fonte conferida: a tela diz isso a quem consulta.
-- Estado que não se aplica (ex.: brita graduada "natural") não tem linha.

with f(chave, fonte, url) as (values
  ('sicro2', 'DNIT, Manual de Custos de Infraestrutura de Transportes, volume 01 (SICRO, 2017), Tabela 02, p. 29',
   'https://www.gov.br/dnit/pt-br/assuntos/planejamento-e-pesquisa/custos-referenciais/sistemas-de-custos/sicro/manuais'),
  ('sicro3', 'DNIT, Manual de Custos de Infraestrutura de Transportes, volume 01 (SICRO, 2017), Tabela 03, p. 30',
   'https://www.gov.br/dnit/pt-br/assuntos/planejamento-e-pesquisa/custos-referenciais/sistemas-de-custos/sicro/manuais'),
  ('sicro4', 'DNIT, Manual de Custos de Infraestrutura de Transportes, volume 01 (SICRO, 2017), Tabela 04, p. 31',
   'https://www.gov.br/dnit/pt-br/assuntos/planejamento-e-pesquisa/custos-referenciais/sistemas-de-custos/sicro/manuais'),
  ('dias', 'Dias, M. N., dissertação de mestrado, COPPE/UFRJ, 2026, Tabela 17, p. 90',
   'https://pet.coppe.ufrj.br/images/Dissertao_-_MATHEUS_NEIVA_DIAS.pdf'),
  ('fhwa', 'FHWA, User Guidelines for Waste and Byproduct Materials in Pavement Construction, FHWA-RD-97-148, seção RAP em aterro',
   'https://www.fhwa.dot.gov/publications/research/infrastructure/structures/97148/rap135.cfm'),
  ('ufpr', 'UFPR, apostila TC-031 Agregados, 2020, p. 6',
   'https://dcc.ufpr.br/wp-content/uploads/2020/08/TC-031-Agregados-2020.pdf')
), v(codigo, estado, valor, minimo, maximo, chave, observacao) as (values
  -- Fresado (RAP)
  ('RECICLADO-RAP', 'natural', 2.400, null, null, 'sicro3', 'Valor do concreto asfáltico compactado na pista, usado para a camada antes da fresagem.'),
  ('RECICLADO-RAP', 'solto', 1.500, 1.445, 1.500, 'sicro4', 'A fonte não diz o estado do material fresado. Mínimo: massa unitária solta medida por Dias (COPPE/UFRJ, 2026).'),
  ('RECICLADO-RAP', 'compactado', 1.800, 1.600, 2.000, 'fhwa', 'Meio da faixa dada pela fonte.'),
  ('RECICLADO-RAP', 'graos', 2.474, 2.445, 2.560, 'dias', 'Massa específica máxima medida. Faixa: Souza (COPPE/UFRJ, 2023) e Borges (UFG, 2017).'),
  -- Britas: a fonte não separa por número
  ('PETREO-BRITA0', 'natural', 2.630, null, null, 'sicro2', 'Rocha no lugar de origem. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA0', 'solto', 1.500, 1.459, 1.500, 'sicro2', 'A fonte não separa por tamanho de brita. Mínimo: brita 0 medida por Dias (COPPE/UFRJ, 2026).'),
  ('PETREO-BRITA0', 'compactado', 2.100, null, null, 'sicro2', 'Camada compactada na pista. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA0', 'graos', 2.623, null, null, 'dias', 'Uma amostra.'),
  ('PETREO-BRITA1', 'natural', 2.630, null, null, 'sicro2', 'Rocha no lugar de origem. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA1', 'solto', 1.500, null, null, 'sicro2', 'A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA1', 'compactado', 2.100, null, null, 'sicro2', 'Camada compactada na pista. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA1', 'graos', 2.700, null, null, 'ufpr', 'Brita comum.'),
  ('PETREO-BRITA2', 'natural', 2.630, null, null, 'sicro2', 'Rocha no lugar de origem. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA2', 'solto', 1.500, null, null, 'sicro2', 'A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA2', 'compactado', 2.100, null, null, 'sicro2', 'Camada compactada na pista. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA2', 'graos', 2.700, null, null, 'ufpr', 'Brita comum.'),
  ('PETREO-BRITA3', 'natural', 2.630, null, null, 'sicro2', 'Rocha no lugar de origem. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA3', 'solto', 1.500, null, null, 'sicro2', 'A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA3', 'compactado', 2.100, null, null, 'sicro2', 'Camada compactada na pista. A fonte não separa por tamanho de brita.'),
  ('PETREO-BRITA3', 'graos', 2.700, null, null, 'ufpr', 'Brita comum.'),
  -- Outros agregados
  ('PETREO-PODEPEDRA', 'solto', 1.505, null, null, 'dias', 'Uma amostra.'),
  ('PETREO-PODEPEDRA', 'compactado', 1.670, null, null, 'dias', 'Massa unitária compactada em laboratório, não é camada na pista. Uma amostra.'),
  ('PETREO-PODEPEDRA', 'graos', 2.742, null, null, 'dias', 'Uma amostra.'),
  ('PETREO-BICACORRIDA', 'solto', 1.600, null, null, null, null),
  ('PETREO-BICACORRIDA', 'compactado', 1.950, null, null, null, null),
  ('PETREO-BICACORRIDA', 'graos', 2.680, null, null, null, null),
  ('PETREO-AREIA', 'solto', 1.500, 1.400, 1.500, 'sicro2', 'Mínimo: apostila TC-031 da UFPR (2020).'),
  ('PETREO-AREIA', 'compactado', 1.725, null, null, 'sicro2', null),
  ('PETREO-AREIA', 'graos', 2.600, null, null, 'ufpr', null),
  ('PETREO-BGS', 'solto', 1.800, null, null, null, null),
  ('PETREO-BGS', 'compactado', 2.200, null, null, 'sicro3', null),
  ('PETREO-BGS', 'graos', 2.680, null, null, null, null),
  ('PETREO-SOLOBRITA', 'solto', 1.800, null, null, null, null),
  ('PETREO-SOLOBRITA', 'compactado', 2.063, null, null, 'sicro3', null),
  ('PETREO-SOLOBRITA', 'graos', 2.670, null, null, null, null),
  ('SOLO-ARGILOSO', 'graos', 2.700, null, null, null, null),
  ('SOLO-SILTOSO', 'graos', 2.700, null, null, null, null),
  ('SOLO-ARENOSO', 'graos', 2.660, null, null, null, null),
  ('SOLO-LATERITICO', 'graos', 2.750, null, null, null, null),
  ('SOLO-SAIBRO', 'graos', 2.650, null, null, null, null)
), solos as (
  -- O SICRO traz um valor só para todos os solos
  select s.codigo, e.estado, e.valor, null::numeric as minimo, null::numeric as maximo, 'sicro2' as chave,
         'A fonte traz um valor só para todos os solos.' as observacao
    from unnest(array['SOLO-ARGILOSO', 'SOLO-SILTOSO', 'SOLO-ARENOSO', 'SOLO-LATERITICO', 'SOLO-SAIBRO']) s(codigo),
         (values ('natural', 1.875), ('solto', 1.500), ('compactado', 2.063)) e(estado, valor)
), tudo as (
  select codigo, estado, valor, minimo::numeric, maximo::numeric, chave, observacao from v
  union all select * from solos
)
insert into public.densidade_referencia (material_id, estado, valor_t_m3, minimo_t_m3, maximo_t_m3, fonte, fonte_url, observacao)
select m.id, t.estado, t.valor, t.minimo, t.maximo, f.fonte, f.url, t.observacao
  from tudo t
  join public.material_petreo_padrao m on m.codigo = t.codigo
  left join f on f.chave = t.chave;
