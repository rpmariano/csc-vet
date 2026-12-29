import React, { useMemo, useState } from 'react'
import { Check, Shield } from 'lucide-react'
import { toast } from '../../context/ToastContext'
import { useClub } from '../../context/ClubContext'
import { mensagemDeErro } from '../../lib/erros'
import { calcularClassificacao, equipaDoTorneio, type JogoDaSerie } from '../../lib/classificacao'
import { calendarioTodosContraTodos, jogosEmFalta, type VoltasDaFase } from '../../lib/segundaFase'
import { gravarSegundaFase, marcarSegundaFaseCriada } from '../../lib/criarSegundaFase'
import { triggerHaptic } from '../../utils/haptics'
import { useAlteracoesPorGravar } from '../../hooks/useAlteracoesPorGravar'
import { EcraDetalhe } from '../EcraDetalhe'
import { UnsavedChangesModal } from '../UnsavedChangesModal'
import { Botao, Pastilha } from '../ui'
import { CLASSE_CAMPO, CLASSE_ETIQUETA_CAMPO } from '../ui/formulario'

const VOLTAS: { valor: VoltasDaFase; rotulo: string }[] = [
  { valor: 1, rotulo: 'Uma volta' },
  { valor: 2, rotulo: 'Duas voltas' },
  { valor: 0, rotulo: 'Lanço eu os jogos' },
]

interface EquipaInscrita {
  id: string
  group_id?: string | null
  opponent_id: string | null
  points_carryover?: number | null
  opponent?: { name?: string; initials?: string | null; logo_url?: string | null } | null
}

interface SegundaFaseProps {
  torneio: { id: string; name: string; rules?: any }
  grupos: { id: string; name: string }[]
  equipas: EquipaInscrita[]
  jogos: JogoDaSerie[]
  /** Quantos passam de cada grupo: vêm marcados os primeiros. */
  lugares: number
  aoFechar: () => void
  aoCriar: () => void
}

/**
 * Criar a segunda fase: os apurados de cada grupo numa série única, todos
 * contra todos.
 *
 * Os apurados vêm marcados pela classificação — os primeiros de cada grupo,
 * tantos quantos as regras da prova dizem —, mas quem manda é a direção: um desempate decidido pela
 * organização, ou resultados que não estão na app, corrigem-se com um toque.
 *
 * As equipas entram como inscrições novas, no grupo novo. As da primeira fase
 * ficam como estão, com os jogos e os pontos delas.
 */
export const SegundaFase: React.FC<SegundaFaseProps> = ({ torneio, grupos, equipas, jogos, lugares, aoFechar, aoCriar }) => {
  const { clubSettings } = useClub()

  const tabelas = useMemo(
    () => grupos.map(g => ({ grupo: g, linhas: calcularClassificacao(equipas, jogos, g.id, torneio.rules) })),
    [grupos, equipas, jogos, torneio.rules],
  )

  const [nome, setNome] = useState('Fase Final')
  const [escolhidas, setEscolhidas] = useState<string[]>(() =>
    tabelas.flatMap(t => t.linhas.slice(0, lugares).map(l => l.team.id)))
  const [voltas, setVoltas] = useState<VoltasDaFase>(1)
  const [aGravar, setAGravar] = useState(false)

  const guarda = useAlteracoesPorGravar({
    aberto: true,
    ecraDeFormulario: true,
    valores: [nome, [...escolhidas].sort(), voltas],
    aoGravar: () => criar(),
    aoSair: aoFechar,
    descricao: 'A segunda fase ainda não foi criada. Se saíres agora, perdem-se as escolhas.',
  })

  const porRealizar = grupos.reduce((n, g) => n + jogosEmFalta(equipas, jogos, g.id), 0)

  const calendario = calendarioTodosContraTodos(escolhidas, voltas)
  const jornadas = new Set(calendario.map(j => j.matchday)).size

  const alternar = (id: string) => {
    triggerHaptic('selection')
    setEscolhidas(prev => prev.includes(id) ? prev.filter(e => e !== id) : [...prev, id])
  }

  const criar = async () => {
    if (aGravar) return
    if (escolhidas.length < 2 || !nome.trim()) {
      toast.warning('Escolhe pelo menos duas equipas e dá um nome à fase.')
      return
    }
    setAGravar(true)

    try {
      await gravarSegundaFase({
        torneioId: torneio.id,
        nome: nome.trim(),
        equipas: escolhidas.map(id => ({ id, opponent_id: equipas.find(e => e.id === id)?.opponent_id ?? null })),
        voltas,
      })
      await marcarSegundaFaseCriada(torneio.id, lugares)
      toast.success('Segunda fase criada.')
      aoCriar()
    } catch (err) {
      toast.error('Não foi possível criar a segunda fase: ' + mensagemDeErro(err))
      setAGravar(false)
    }
  }

  return (
    <>
      <EcraDetalhe
        aberto
        voltarPara="Classificações"
        aoVoltar={() => { if (!aGravar) guarda.tentarFechar() }}
        sobrancelha={torneio.name}
        titulo="Criar 2.ª fase"
      >
        <div className="space-y-4">
          {porRealizar > 0 && (
            <p className="text-[11.5px] leading-relaxed text-white/80 bg-csc-gold/10 rounded-xl px-3.5 py-2.5">
              A primeira fase ainda tem {porRealizar} {porRealizar === 1 ? 'jogo sem resultado' : 'jogos sem resultado'} na app. Confirma os apurados antes de criar.
            </p>
          )}

          {tabelas.map(({ grupo, linhas }) => (
            <section key={grupo.id} aria-label={grupo.name} className="cartao-simples overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white/5">
                <h3 className="font-display font-bold text-[9.5px] tracking-[0.16em] uppercase text-white/70">{grupo.name}</h3>
                <span className="text-[10.5px] font-bold text-white/62">
                  {(n => `${n} ${n === 1 ? 'apurado' : 'apurados'}`)(linhas.filter(l => escolhidas.includes(l.team.id)).length)}
                </span>
              </div>
              {linhas.map((l, i) => {
                const { sigla, logo, eOClube } = equipaDoTorneio(l.team, clubSettings)
                const marcada = escolhidas.includes(l.team.id)
                return (
                  <button
                    key={l.team.id}
                    type="button"
                    role="checkbox"
                    aria-checked={marcada}
                    onClick={() => alternar(l.team.id)}
                    className="linha-leve w-full min-h-12 flex items-center gap-3 px-4 py-2 text-left cursor-pointer
                      focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-csc-gold"
                  >
                    <span className="w-4 text-center font-display font-black text-[11px] text-white/62 tabular-nums">{i + 1}</span>
                    <span className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center overflow-hidden shrink-0">
                      {logo
                        ? <img src={logo} alt="" className="w-full h-full object-contain bg-white" />
                        : <Shield size={12} className="text-white/30" aria-hidden />}
                    </span>
                    <span className={`flex-1 min-w-0 truncate font-display font-bold text-[12.5px] ${eOClube ? 'text-csc-gold' : 'text-white'}`}>
                      {sigla}
                    </span>
                    <span className="text-[11px] font-bold text-white/62 tabular-nums">{l.p} pts</span>
                    <span
                      aria-hidden
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        marcada ? 'bg-csc-gold text-csc-tinta' : 'bg-white/10'
                      }`}
                    >
                      {marcada && <Check size={14} />}
                    </span>
                  </button>
                )
              })}
              {linhas.length === 0 && (
                <p className="px-4 py-3 text-[11.5px] text-white/62">Sem equipas neste grupo.</p>
              )}
            </section>
          ))}

          <div className="cartao-simples p-4 space-y-4">
            <div>
              <label className={CLASSE_ETIQUETA_CAMPO} htmlFor="segunda-fase-nome">Nome da fase</label>
              <input
                id="segunda-fase-nome"
                type="text"
                value={nome}
                onChange={e => setNome(e.target.value)}
                className={CLASSE_CAMPO}
              />
            </div>
            <div role="group" aria-label="Calendário">
              <span className={CLASSE_ETIQUETA_CAMPO}>Calendário, todos contra todos</span>
              <div className="flex flex-wrap gap-2">
                {VOLTAS.map(v => (
                  <Pastilha
                    key={v.valor}
                    ativa={voltas === v.valor}
                    onClick={() => { triggerHaptic('selection'); setVoltas(v.valor) }}
                    className="flex-none"
                  >
                    {v.rotulo}
                  </Pastilha>
                ))}
              </div>
            </div>
            <p className="text-[11.5px] leading-relaxed text-white/70">
              <strong className="text-white">
                {escolhidas.length} equipas
                {calendario.length > 0 && ` · ${jornadas} ${jornadas === 1 ? 'jornada' : 'jornadas'} · ${calendario.length} ${calendario.length === 1 ? 'jogo' : 'jogos'}`}
              </strong>
              {'. '}
              Começam todas com 0 pontos.
              {calendario.length > 0
                ? ' Os jogos ficam sem data: a dos nossos vem do evento na Agenda, a dos outros acerta-se na classificação. Se a organização já tem calendário, escolhe "Lanço eu os jogos".'
                : ' Os jogos criam-se depois, em "Nova jornada".'}
            </p>
          </div>

          <Botao largo onClick={criar} disabled={aGravar || escolhidas.length < 2 || !nome.trim()}>
            {aGravar ? 'A criar…' : 'Criar 2.ª fase'}
          </Botao>
        </div>
      </EcraDetalhe>
      <UnsavedChangesModal {...guarda.props} />
    </>
  )
}
