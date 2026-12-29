import { supabase } from './supabaseClient'
import { calcularClassificacao, type EquipaDoGrupo, type JogoDaSerie } from './classificacao'
import { equipasDaLigaGold, type EquipaComNome } from './ligaGoldSideline'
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
  rules: { promotion_spots?: number; format?: string; segunda_fase_criada?: boolean } | null | undefined,
  eSideline: boolean,
): number => {
  const definidos = rules?.promotion_spots
  if (eSideline && !rules?.segunda_fase_criada && (definidos ?? 2) === 2) return APURADOS_SIDELINE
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
 * Marca a prova como já tendo tido segunda fase, para a automática não a criar
 * outra vez se a direção eliminar a que fez à mão. Grava também quantos
 * passaram de cada grupo, que é o que a tabela da primeira fase mostra. A fase já existe quando
 * isto corre, por isso uma falha aqui não a desfaz.
 */
export const marcarSegundaFaseCriada = async (torneioId: string, lugares: number): Promise<void> => {
  const { data, error } = await supabase.from('tournaments').select('rules').eq('id', torneioId).maybeSingle()
  if (error || !data) return
  const { error: erroMarca } = await supabase
    .from('tournaments').update({ rules: { ...data.rules, promotion_spots: lugares, segunda_fase_criada: true } }).eq('id', torneioId)
  if (erroMarca) console.error('A prova ficou sem a marca da segunda fase:', erroMarca)
}

/**
 * Os apurados de um grupo, ou `null` se o último lugar estiver empatado de
 * maneira que a tabela não decide. O desempate é feito par a par: com três ou
 * mais equipas iguais, ou duas iguais em tudo, a ordem é a da consulta — e uma
 * vaga na fase final não se dá à sorte.
 */
export const apuradosSemDuvida = (
  equipas: EquipaDoGrupo[],
  jogos: JogoDaSerie[],
  grupoId: string,
  rules: Parameters<typeof calcularClassificacao>[3],
  lugares: number,
): EquipaDoGrupo[] | null => {
  const linhas = calcularClassificacao(equipas, jogos, grupoId, rules)
  const passam = linhas.slice(0, lugares).map(l => l.team)
  const corte = linhas[lugares - 1]?.p
  if (linhas[lugares]?.p !== corte) return passam
  if (linhas.filter(l => l.p === corte).length > 2) return null
  const aoContrario = calcularClassificacao([...equipas].reverse(), jogos, grupoId, rules).slice(0, lugares)
  return aoContrario.every(l => passam.some(e => e.id === l.team.id)) ? passam : null
}

/**
 * A segunda fase da Sideline cria-se sozinha, com as oito equipas do
 * calendário oficial da Liga Gold; os jogos põe-nos o
 * `aplicarCalendarioLigaGold`.
 *
 * Se as fichas dos adversários não deixarem reconhecer as oito, vale a
 * tabela: os quatro primeiros de cada grupo, **só com tudo lançado.** Com um resultado em falta os apurados podiam sair
 * errados, e aí fica o botão, onde a direção os confirma. O mesmo com um
 * empate no último lugar de apuramento que a tabela não decide.
 *
 * **Uma vez só.** A marca nas regras da prova é posta antes de criar, num
 * UPDATE condicional: dois telemóveis abertos ao mesmo tempo não criam duas
 * fases, e uma fase que a direção elimine não volta a nascer.
 */
export const garantirSegundaFaseSideline = async (torneioId: string): Promise<boolean> => {
  const [torneio, grupos, equipas, jogos] = await Promise.all([
    supabase.from('tournaments').select('id, season, status, rules').eq('id', torneioId).maybeSingle(),
    supabase.from('tournament_groups').select('id, name, phase').eq('tournament_id', torneioId).order('name'),
    supabase.from('tournament_teams').select('id, group_id, opponent_id, points_carryover, opponent:opponents(name, initials)').eq('tournament_id', torneioId),
    supabase.from('tournament_matches').select('group_id, status, home_team_id, away_team_id, home_score, away_score').eq('tournament_id', torneioId),
  ])
  if (torneio.error || grupos.error || equipas.error || jogos.error || !torneio.data) return false

  const { season, status, rules } = torneio.data
  if (!/2026\D+(20)?27/.test(season ?? '') || rules?.format === 'knockout' || status === 'terminado' || rules?.segunda_fase_criada) return false

  const series = grupos.data ?? []
  const inscritas = (equipas.data ?? []) as unknown as (EquipaDoGrupo & EquipaComNome)[]
  const lista = (jogos.data ?? []) as JogoDaSerie[]
  const lugares = apuradosPorGrupo(rules, true)
  if (lugares < 1 || series.length !== 2 || series.some(g => (g.phase ?? 1) !== 1)) return false
  const oficiais = equipasDaLigaGold(inscritas)
  if (!oficiais && series.some(g =>
    inscritas.filter(e => e.group_id === g.id).length < lugares || jogosEmFalta(inscritas, lista, g.id) > 0)) return false

  const porGrupo = oficiais ? [[...oficiais.values()]] : series.map(g => apuradosSemDuvida(inscritas, lista, g.id, rules, lugares))
  if (porGrupo.some(p => p === null)) return false
  const apurados = porGrupo.flatMap(p => p ?? [])

  const { data: reservada, error: erroReserva } = await supabase
    .from('tournaments')
    .update({ rules: { ...rules, promotion_spots: lugares, segunda_fase_criada: true } })
    .eq('id', torneioId)
    .is('rules->>segunda_fase_criada', null)
    .select('id')
  if (erroReserva || !reservada?.length) return false

  try {
    await gravarSegundaFase({ torneioId, nome: oficiais ? 'Liga Gold' : 'Fase Final', equipas: apurados, voltas: oficiais ? 0 : 1 })
    return true
  } catch (err) {
    await supabase.from('tournaments').update({ rules }).eq('id', torneioId)
    throw err
  }
}
