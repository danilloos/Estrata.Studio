## O que mudou e por quê

<!-- Em poucas frases. Para um defeito, diga a causa. -->

## Como verifiquei

<!-- Marque o que rodou. Os comandos estão em CONTRIBUTING.md. -->

- [ ] `npm run typecheck` (em `app/`) sem erro
- [ ] `npx vitest run --pool=forks` (em `app/`) todos passam
- [ ] `npm run build` (em `app/`) compila
- [ ] Suíte de acesso entre clientes (`db/tests/rls_isolation_test.sql`) passa, se mexi em tabela, política, função, papel ou migration
- [ ] Vi a mudança na tela (celular e computador), se ela aparece na tela

## Lista de conferência

- [ ] Escrevi o teste antes e o vi falhar (bug ou funcionalidade nova)
- [ ] Não apaguei nem enfraqueci teste existente (se adaptei um, expliquei o motivo acima)
- [ ] Migration nova segue a numeração (`0176` em diante, sem lacuna) e não edita migration já aplicada
- [ ] Tabela nova de cliente tem `tenant_id`, RLS e casos novos na suíte de acesso
- [ ] Mudei papel ou regra de acesso? Atualizei `app/lib/auth.ts`, a matriz de `/admin/permissoes` e o teste de acesso
- [ ] Variável de ambiente nova está em `docs/configuracao.md` e nos arquivos de exemplo
- [ ] Atualizei a documentação e o `CHANGELOG.md` quando a mudança exige ação de quem atualiza
- [ ] Não há segredo, dado de cliente real nem material de terceiros no que enviei

Ao enviar, concordo que a contribuição é licenciada sob a Apache-2.0, a licença do projeto.
