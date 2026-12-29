import { supabase } from './supabaseClient'
import { EQUIPAS_OFICIAIS, correspondeEquipaOficial } from './sincronizarEquipas'
import { CALENDARIO_LIGA_GOLD, EQUIPAS_LIGA_GOLD, jogoOficialEntre } from './ligaGoldCalendario'

export interface EquipaComNome {
  id: string
  opponent_id: string | null
  opponent?: { name?: string | null; initials?: string | null } | null
}

/** O nome oficial de uma equipa inscrita. A sigla ganha ao nome, que é mais ambíguo. */
export const nomeOficial = (e: EquipaComNome | null | undefined): string | null => {
  if (!e) return null
  if (!e.opponent_id) return 'Cascais'
  const sigla = (e.opponent?.initials ?? '').trim().toLowerCase()
  /* Os Veteranos do Sul por último: "veteranos" e "santa cruz" cabem no nome
     de mais do que um clube, e quem tiver outra correspondência fica com ela. */
  const outras = EQUIPAS_OFICIAIS.filter(eq => eq.nome !== 'Cascais')
    .sort((a, b) => Number(a.nome === 'Veteranos Sul') - Number(b.nome === 'Veteranos Sul'))
  return (outras.find(eq => eq.sigla.toLowerCase() === sigla)
    ?? outras.find(eq => correspondeEquipaOficial(eq, e.opponent?.name ?? '')))?.nome ?? null
}

/** As 8 equipas da Liga Gold entre as inscritas, ou `null` se não estiverem lá, uma e uma só vez cada. */
export const equipasDaLigaGold = <T extends EquipaComNome>(equipas: T[]): Map<string, T> | null => {
  const porNome = new Map<string, T>()
  for (const e of equipas) {
    const nome = nomeOficial(e)
    if (!nome || !EQUIPAS_LIGA_GOLD.includes(nome)) continue
    if (porNome.has(nome)) return null
    porNome.set(nome, e)
  }
  return porNome.size === EQUIPAS_LIGA_GOLD.length ? porNome : null
}

/**
 * A hora oficial de um jogo da Liga Gold. Vem do calendário e não da base:
 * lançar um resultado grava só o dia. Um jogo adiado para outro dia já não é à
 * hora que lá está, e fica sem ela.
 */
export const horaOficial = (
  casa: EquipaComNome | undefined, fora: EquipaComNome | undefined, matchDate: string | null | undefined,
): string | null => {
  const oficial = jogoOficialEntre(nomeOficial(casa), nomeOficial(fora))
  return oficial?.data && oficial.data === matchDate?.slice(0, 10) ? oficial.hora : null
}

const idDoJogo = (grupoId: string, numero: number) => grupoId.slice(0, 24) + String(numero).padStart(12, '0')

/**
 * Põe os jogos da fase final a par do calendário oficial: jornada, quem recebe
 * e o dia. Os que faltarem criam-se; nenhum se apaga e nenhum resultado se
 * perde — se a visitada for a outra, os golos trocam com ela.
 *
 * Uma vez por fase: a marca nas regras é o id do grupo, e só se põe no fim.
 * Depois disso, um jogo adiado à mão fica como a direção o deixou; uma fase
 * eliminada e refeita é outro grupo, e recebe o calendário outra vez.
 *
 * **Pode correr em dois telemóveis ao mesmo tempo.** O id de cada jogo novo
 * sai do grupo e do número oficial, e o segundo a chegar não insere nada.
 */
export const aplicarCalendarioLigaGold = async (torneioId: string): Promise<'aplicado' | 'nada' | 'outras-equipas'> => {
  const [torneio, grupos, equipas, jogos] = await Promise.all([
    supabase.from('tournaments').select('season, rules').eq('id', torneioId).maybeSingle(),
    supabase.from('tournament_groups').select('id, name, phase').eq('tournament_id', torneioId),
    supabase.from('tournament_teams').select('id, group_id, opponent_id, opponent:opponents(name, initials)').eq('tournament_id', torneioId),
    supabase.from('tournament_matches').select('id, group_id, matchday, home_team_id, away_team_id, home_score, away_score, match_date, event_id').eq('tournament_id', torneioId),
  ])
  const erro = torneio.error ?? grupos.error ?? equipas.error ?? jogos.error
  if (erro) throw erro
  if (!/2026\D+(20)?27/.test(torneio.data?.season ?? '')) return 'nada'

  const finais = (grupos.data ?? []).filter(g => (g.phase ?? 1) > 1)
  if (finais.length !== 1) return 'nada'
  const final = finais[0]
  if (torneio.data?.rules?.calendario_oficial_aplicado === final.id) return 'nada'

  const doGrupo = ((equipas.data ?? []) as unknown as (EquipaComNome & { group_id: string })[]).filter(e => e.group_id === final.id)
  const porNome = equipasDaLigaGold(doGrupo)
  if (!porNome || doGrupo.length !== EQUIPAS_LIGA_GOLD.length) return 'outras-equipas'

  const existentes = (jogos.data ?? []).filter(m => m.group_id === final.id)
  const novos: object[] = []
  const alteracoes: { id: string; valores: object }[] = []

  for (const oficial of CALENDARIO_LIGA_GOLD) {
    const casa = porNome.get(oficial.casa)!.id
    const fora = porNome.get(oficial.fora)!.id
    const atual = existentes.find(m =>
      (m.home_team_id === casa && m.away_team_id === fora) || (m.home_team_id === fora && m.away_team_id === casa))
    if (!atual) {
      novos.push({
        id: idDoJogo(final.id, oficial.numero),
        tournament_id: torneioId, group_id: final.id, matchday: oficial.matchday,
        home_team_id: casa, away_team_id: fora, match_date: oficial.data, status: 'scheduled',
      })
      continue
    }
    const trocada = atual.home_team_id !== casa
    alteracoes.push({
      id: atual.id,
      valores: {
        matchday: oficial.matchday,
        home_team_id: casa,
        away_team_id: fora,
        ...(trocada ? { home_score: atual.away_score, away_score: atual.home_score } : {}),
        /* O dia de um jogo com evento é o da Agenda; o de um já feito, o que lá está. */
        ...(oficial.data && !atual.event_id && atual.home_score === null ? { match_date: oficial.data } : {}),
      },
    })
  }

  const respostas = await Promise.all([
    ...alteracoes.map(a => supabase.from('tournament_matches').update(a.valores).eq('id', a.id)),
    ...(novos.length > 0 ? [supabase.from('tournament_matches').upsert(novos, { onConflict: 'id', ignoreDuplicates: true })] : []),
  ])
  const falhou = respostas.find(r => r.error)
  if (falhou?.error) throw falhou.error

  if (final.name === 'Fase Final') {
    await supabase.from('tournament_groups').update({ name: 'Liga Gold' }).eq('id', final.id)
  }

  const { data: atual, error: erroRegras } = await supabase.from('tournaments').select('rules').eq('id', torneioId).maybeSingle()
  if (erroRegras) throw erroRegras
  const { error: erroMarca } = await supabase
    .from('tournaments').update({ rules: { ...atual?.rules, calendario_oficial_aplicado: final.id } }).eq('id', torneioId)
  if (erroMarca) throw erroMarca
  return 'aplicado'
}
