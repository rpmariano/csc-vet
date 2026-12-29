import { supabase } from './supabaseClient'
import { calcularClassificacao, type EquipaDoGrupo, type JogoDaSerie } from './classificacao'
import { calendarioTodosContraTodos, jogosEmFalta, type VoltasDaFase } from './segundaFase'

/** O regulamento da Sideline 2026/27: passam quatro de cada grupo. */
export const APURADOS_SIDELINE = 4

/**
 * Quantos se apuram em cada grupo. É o que está nas regras da prova.
 *
 * A Sideline nasceu com 2 por omissão da app, que nunca foi o regulamento: aí
 * o 2 lê-se como 4, até a criação da segunda fase gravar o número certo.
 */
export const apuradosPorGrupo = (
  rules: { promotion_spots?: number; format?: string } | null | undefined,
  eSideline: boolean,
): number => {
  const definidos = rules?.promotion_spots
  if (eSideline && (definidos ?? 2) === 2) return APURADOS_SIDELINE
  return definidos ?? (rules?.format === 'two_phases' ? 2 : 0)
}

/**
 * Escreve a segunda fase: o grupo, uma inscrição nova por apurado e os jogos.
 * Se alguma parte falhar, desfaz tudo — uma fase a meio ficava na
 * classificação e tapava o botão de a criar — e lança o erro.
 */
export const gravarSegundaFase = async (fase: {
  torneioId: string
  nome: string
  equipas: { id: string; opponent_id: string | null }[]
  voltas: VoltasDaFase
}): Promise<void> => {
  const { data: jaExiste, error: erroLeitura } = await supabase
    .from('tournament_groups').select('id, phase').eq('tournament_id', fase.torneioId)
  if (erroLeitura) throw erroLeitura
  if ((jaExiste ?? []).some(g => (g.phase ?? 1) > 1)) throw new Error('A segunda fase já foi criada.')

  const { data: grupo, error: erroGrupo } = await supabase
    .from('tournament_groups')
    .insert([{ tournament_id: fase.torneioId, name: fase.nome, phase: 2 }])
    .select('id')
    .single()
  if (erroGrupo) throw erroGrupo

  try {
    /* O id da inscrição nova de cada apurado. */
    const novoId = new Map(fase.equipas.map(e => [e.id, crypto.randomUUID() as string]))
    const { error: erroEquipas } = await supabase.from('tournament_teams').insert(
      fase.equipas.map(e => ({
        id: novoId.get(e.id),
        tournament_id: fase.torneioId,
        group_id: grupo.id,
        opponent_id: e.opponent_id,
      })),
    )
    if (erroEquipas) throw erroEquipas

    const calendario = calendarioTodosContraTodos(fase.equipas.map(e => e.id), fase.voltas)
    if (calendario.length > 0) {
      const { error: erroJogos } = await supabase.from('tournament_matches').insert(
        calendario.map(j => ({
          tournament_id: fase.torneioId,
          group_id: grupo.id,
          matchday: j.matchday,
          home_team_id: novoId.get(j.home),
          away_team_id: novoId.get(j.away),
          status: 'scheduled',
        })),
      )
      if (erroJogos) throw erroJogos
    }
  } catch (err) {
    /* Tirar o grupo leva as equipas e os jogos atrás (ON DELETE CASCADE). */
    const { error } = await supabase.from('tournament_groups').delete().eq('id', grupo.id)
    if (error) console.error('A segunda fase ficou a meio:', error)
    throw err
  }
}

/**
 * A segunda fase da Sideline cria-se sozinha: quando os dois grupos têm todos
 * os resultados, os quatro primeiros de cada um passam a uma série de oito.
 *
 * **Só com tudo lançado.** Com um resultado em falta os apurados podiam sair
 * errados, e aí fica o botão, onde a direção os confirma.
 *
 * **Uma vez só.** A marca nas regras da prova é posta antes de criar, num
 * UPDATE condicional: dois telemóveis abertos ao mesmo tempo não criam duas
 * fases, e uma fase que a direção elimine não volta a nascer.
 */
export const garantirSegundaFaseSideline = async (torneioId: string): Promise<boolean> => {
  const [torneio, grupos, equipas, jogos] = await Promise.all([
    supabase.from('tournaments').select('id, season, status, rules').eq('id', torneioId).maybeSingle(),
    supabase.from('tournament_groups').select('id, name, phase').eq('tournament_id', torneioId).order('name'),
    supabase.from('tournament_teams').select('id, group_id, opponent_id, points_carryover').eq('tournament_id', torneioId),
    supabase.from('tournament_matches').select('group_id, status, home_team_id, away_team_id, home_score, away_score').eq('tournament_id', torneioId),
  ])
  if (torneio.error || grupos.error || equipas.error || jogos.error || !torneio.data) return false

  const { season, status, rules } = torneio.data
  if (!(season ?? '').includes('2026') || status === 'terminado' || rules?.segunda_fase_criada) return false

  const series = grupos.data ?? []
  const inscritas = (equipas.data ?? []) as EquipaDoGrupo[]
  const lista = (jogos.data ?? []) as JogoDaSerie[]
  const lugares = apuradosPorGrupo(rules, true)
  if (series.length !== 2 || series.some(g => (g.phase ?? 1) !== 1)) return false
  if (series.some(g =>
    inscritas.filter(e => e.group_id === g.id).length < lugares || jogosEmFalta(inscritas, lista, g.id) > 0)) return false

  const apurados = series.flatMap(g =>
    calcularClassificacao(inscritas, lista, g.id, rules).slice(0, lugares).map(l => l.team))

  const { data: reservada, error: erroReserva } = await supabase
    .from('tournaments')
    .update({ rules: { ...rules, promotion_spots: lugares, segunda_fase_criada: true } })
    .eq('id', torneioId)
    .is('rules->>segunda_fase_criada', null)
    .select('id')
  if (erroReserva || !reservada?.length) return false

  try {
    await gravarSegundaFase({ torneioId, nome: 'Fase Final', equipas: apurados, voltas: 1 })
    return true
  } catch (err) {
    await supabase.from('tournaments').update({ rules }).eq('id', torneioId)
    throw err
  }
}
