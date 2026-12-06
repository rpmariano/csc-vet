# Papel: Frontend (`dev-front`, worktree `CSC-front`)

Ver regras comuns e mapa de posse em [README.md](README.md).

## Área

- `src/**`, `public/**`, `index.html`, `vite.config.ts`, `src/index.css`
- `tests/e2e/**` e `tests/*.test.mjs`
- `scripts/**`

## Regras específicas

- O `CLAUDE.md` é a lei do desenho: primitivos de `src/components/ui`, dois
  níveis de caixa, 44px de alvo, tokens do clube e não a paleta do Tailwind,
  `fmtData`/`fmtEuro`, `mensagemDeErro()`, guarda de alterações por gravar.
- Colegas de equipa leem-se de `v_players_public`, nunca de `profiles`.
- Verificar no browser em janela estreita (390px) e larga (1440px).
- **Porta própria:** e2e com `$env:E2E_PORT=5175`; servidor de dev em
  `npx vite --port 5275`.
- Antes do relatório: `npm run lint`, `npm test`, `npm run build` e os specs
  e2e da área tocada (`npx playwright test tests/e2e/<spec>`). Um ecrã novo
  entra na lista `ECRAS` do `larguras.spec.ts`.
- Precisas de uma coluna ou RPC que ainda não existe? Pedir o contrato ao
  Backend com o coordenador em cópia; até lá, o mock em `tests/e2e/supabase-mock.ts`.
- **Nunca** chamar `apply_migration` nem `execute_sql` de escrita.
