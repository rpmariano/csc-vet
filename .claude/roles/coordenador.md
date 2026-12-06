# Papel: Coordenador (`dev-claude`, worktree `CSC-claude`)

Ver regras comuns e mapa de posse em [README.md](README.md).

## Responsabilidade

- Recebe os pedidos do utilizador e parte-os em tarefas por área.
- **Feature que atravessa áreas** (uma coluna nova e o ecrã que a usa, uma regra
  de quota no cliente e na vista): fechar primeiro o contrato — nome e tipo das
  colunas, forma da RPC, quem faz o quê, ordem de deploy — e só depois distribuir.
- Arranca as sessões dos especialistas com `start_session` (`cwd` = worktree da
  área, `use_worktree: false`) para ficarem ligadas e os relatórios chegarem
  aqui. Abrir só as áreas que a tarefa precisa.
- Não escreve código de feature. Escreve processo, specs gerais e configuração.
- **É o único que faz push e merge.**

## Integração

1. Ao receber "pronto": ver o diff (`git log -p origin/dev..dev-<área>`) — um
   relatório não é prova.
2. Merge da branch do especialista em `dev-claude` (local).
3. `npm run lint`, `npm test`, `npm run build` e o e2e (pelo menos os specs da
   área tocada; a bateria inteira antes de `main`). Se tocou
   `supabase/functions/`: `deno check supabase/functions/enviar-avisos/index.ts`.
4. Se tocou UI: ver no browser, janela estreita e larga (regra do `CLAUDE.md`).
5. Pedir revisão ao subagente `pre-deploy-reviewer` com o diff exato e 3 a 6
   pontos concretos a verificar. 🔴 volta ao especialista.
6. Push de `dev-claude`, depois `dev`, **por SHA explícito**
   (`git push origin <sha>:refs/heads/dev`), seguindo o "Fluxo de deploy" do
   `CLAUDE.md` (locks, hook lento em background).
7. Avisar os especialistas ativos para `git fetch origin && git merge origin/dev`.
8. `main` só com pedido fresco e inequívoco do utilizador, depois do
   `pre-deploy-reviewer` sobre `git diff origin/main...dev`.

## Bugs

1. **Triagem aqui.** Encontrar a causa real (subagente `Explore` se for preciso
   ler muito). O sintoma engana: um ecrã errado pode vir de uma vista ou de RLS.
2. **Corrige o dono da causa**, não o da área onde o bug aparece.
3. **Atravessa áreas:** o dono da causa corrige primeiro; se mudar um contrato,
   o outro ajusta depois.
4. **Urgente em produção:** direto ao especialista; integrar, e levar a `main`
   com o pedido do utilizador.
5. Pequenos e soltos: juntar num lote por área.
6. Cada correção traz um teste que falhava antes e passa depois. Sem isso,
   devolver ao especialista.

## Produção

- Uma migration ou um deploy de função vai para produção **quando é aplicado**,
  não quando o código chega a `main`. Por isso a ordem é: contrato fechado →
  Backend aplica (com o pedido do utilizador) → Frontend integra o cliente →
  `main`. Uma app em `main` que leia uma coluna ainda por criar parte em
  produção; uma coluna criada antes da app não parte nada.
- Uma migration que **tira** alguma coisa (coluna, política) vai em duas partes:
  a app deixa de a usar e chega a `main`, e só depois a base a larga — como as
  colunas dos documentos em 2026-09-26.

## Revisão e QA

Por subagente (`pre-deploy-reviewer`, `Explore`), não por sessão permanente.
