import React, { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '../lib/errors'
import { formatCantidad, formatCOP } from '../lib/formato'
import { supabase } from '../lib/supabase'

interface DatosPanel {
  ventas: number
  ventas_antes: number
  cuentas: number
  propinas: number
  egresos: number
  por_metodo: Array<{ metodo: string; total: number }>
  por_dia: Array<{ dia: string; total: number }>
  por_hora: Array<{ hora: number; total: number }>
  platos: Array<{ id: number; nombre: string; cantidad: number; total: number; ganancia: number | null }>
}

const PERIODOS = [
  { id: 'hoy', texto: 'Hoy', dias: 1, atras: 0, antes: 7, compara: 'al mismo día de la semana pasada' },
  { id: 'ayer', texto: 'Ayer', dias: 1, atras: 1, antes: 7, compara: 'al mismo día de la semana anterior' },
  { id: '7', texto: '7 días', dias: 7, atras: 0, antes: 7, compara: 'a los 7 días anteriores' },
  { id: '30', texto: '30 días', dias: 30, atras: 0, antes: 30, compara: 'a los 30 días anteriores' },
] as const
type Periodo = (typeof PERIODOS)[number]

const METODOS: Record<string, string> = { efectivo: 'Efectivo', nequi: 'Nequi', datafono: 'Datáfono' }
const COLOR_DATOS = '#3987e5'

/** Fecha en Colombia, N días atrás, como AAAA-MM-DD */
const fechaAtras = (dias: number): string => {
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
  const d = new Date(`${hoy}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - dias)
  return d.toISOString().slice(0, 10)
}
const fechaCorta = (dia: string) =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const horaTexto = (h: number) => `${h % 12 || 12} ${h < 12 ? 'a. m.' : 'p. m.'}`

export const PanelDueno: React.FC = () => {
  const [periodo, setPeriodo] = useState<Periodo>(PERIODOS[0])
  const [datos, setDatos] = useState<DatosPanel | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [orden, setOrden] = useState<'cantidad' | 'total' | 'ganancia'>('cantidad')
  const [verTodos, setVerTodos] = useState(false)
  const [version, setVersion] = useState(0)

  const consultar = useCallback(async (p: Periodo) => {
    const desde = p.atras + p.dias - 1
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error: err } = await (supabase as any).rpc('panel_dueno', {
      p_desde: fechaAtras(desde),
      p_hasta: fechaAtras(p.atras),
      p_antes_desde: fechaAtras(desde + p.antes),
      p_antes_hasta: fechaAtras(p.atras + p.antes),
    })
    if (err) throw err
    return data as DatosPanel
  }, [])

  useEffect(() => {
    let vigente = true
    consultar(periodo)
      .then((d) => {
        if (!vigente) return
        setDatos(d)
        setError(null)
      })
      .catch((err: unknown) => {
        if (vigente) setError(mensajeDeError(err, 'No se pudieron cargar las estadísticas'))
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [periodo, version, consultar])

  const elegir = (p: Periodo) => {
    if (p.id === periodo.id) return
    setCargando(true)
    setDatos(null)
    setPeriodo(p)
  }

  const platos = [...(datos?.platos ?? [])].sort((a, b) => (b[orden] ?? -Infinity) - (a[orden] ?? -Infinity))
  const maximo = Math.max(1, ...platos.map((p) => p[orden] ?? 0))
  const cambio = datos && datos.ventas_antes > 0 ? ((datos.ventas - datos.ventas_antes) / datos.ventas_antes) * 100 : null
  const horas = datos?.por_hora ?? []
  const horaMin = Math.min(...horas.map((h) => h.hora))
  const horaMax = Math.max(...horas.map((h) => h.hora))
  const horasSeguidas = horas.length
    ? Array.from({ length: horaMax - horaMin + 1 }, (_, i) => horas.find((h) => h.hora === horaMin + i) ?? { hora: horaMin + i, total: 0 })
    : []

  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-5 flex flex-col gap-5 text-left">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-black text-white">Panel del negocio</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" aria-pressed={p.id === periodo.id} onClick={() => elegir(p)} className={`min-h-[44px] px-4 rounded-xl text-sm font-bold border ${p.id === periodo.id ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-200'}`}>
              {p.texto}
            </button>
          ))}
          <button type="button" aria-label="Actualizar" onClick={() => { setCargando(true); setVersion((v) => v + 1) }} className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700">🔄</button>
        </div>
      </div>

      {error && <p role="alert" className="p-4 rounded-2xl bg-rose-950 border border-rose-600 text-rose-200 text-sm font-semibold">{error}</p>}
      {cargando && !datos && <p className="py-16 text-center text-slate-300">Cargando estadísticas...</p>}

      {datos && (
        <div className={`flex flex-col gap-5 ${cargando ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="col-span-2 lg:col-span-1 p-4 rounded-2xl bg-slate-800 border border-slate-700">
              <p className="text-sm text-slate-300">Ventas</p>
              <p className="text-3xl font-black text-white">{formatCOP(datos.ventas)}</p>
              <p className="text-xs text-slate-300 mt-1">
                {cambio === null ? (
                  'Sin ventas anteriores para comparar'
                ) : (
                  <>
                    <strong className={cambio >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                      {cambio >= 0 ? '▲' : '▼'} {Math.abs(cambio).toLocaleString('es-CO', { maximumFractionDigits: 0 })}%
                    </strong>{' '}
                    frente {periodo.compara}{periodo.atras === 0 ? ', a esta misma hora' : ''}
                  </>
                )}
              </p>
            </div>
            <Tarjeta titulo="Cuenta promedio" valor={formatCOP(datos.cuentas ? datos.ventas / datos.cuentas : 0)} detalle={`${datos.cuentas} cuentas`} />
            <Tarjeta titulo="Egresos de caja" valor={formatCOP(datos.egresos)} />
            <Tarjeta titulo="Servicio voluntario" valor={formatCOP(datos.propinas)} detalle="No está sumado en ventas" />
          </div>

          {datos.ventas === 0 ? (
            <p className="py-12 text-center text-slate-300 rounded-2xl bg-slate-800 border border-slate-700">No hay ventas en este periodo.</p>
          ) : (
            <>
              <div className="grid gap-5 lg:grid-cols-2">
                {periodo.dias > 1 && (
                  <Barras titulo="Ventas por día" datos={datos.por_dia.map((d) => ({ etiqueta: fechaCorta(d.dia), valor: d.total }))} />
                )}
                <Barras titulo="Horas con más ventas" detalle="Según la hora en que se cobró" datos={horasSeguidas.map((h) => ({ etiqueta: horaTexto(h.hora), valor: h.total }))} />
                <section className="p-4 rounded-2xl bg-slate-800 border border-slate-700">
                  <h2 className="font-bold text-white mb-3">Cómo pagaron</h2>
                  <ul className="flex flex-col gap-3">
                    {datos.por_metodo.map((m) => (
                      <li key={m.metodo} className="text-sm text-slate-200">
                        <span className="flex justify-between">
                          <span>{METODOS[m.metodo] ?? m.metodo}</span>
                          <span className="tabular-nums">{formatCOP(m.total)} · {Math.round((m.total / datos.ventas) * 100)}%</span>
                        </span>
                        <Franja parte={m.total / datos.ventas} />
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <section className="p-4 rounded-2xl bg-slate-800 border border-slate-700">
                <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
                  <h2 className="font-bold text-white">Platos</h2>
                  <div className="flex gap-2 flex-wrap">
                    {(
                      [
                        ['cantidad', 'Más vendidos'],
                        ['total', 'Más dinero'],
                        ['ganancia', 'Más ganancia'],
                      ] as const
                    ).map(([campo, texto]) => (
                      <button key={campo} type="button" aria-pressed={orden === campo} onClick={() => setOrden(campo)} className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border ${orden === campo ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-200'}`}>
                        {texto}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-slate-200 tabular-nums">
                    <thead className="text-xs text-slate-400">
                      <tr>
                        <th className="text-left py-2 font-semibold">Plato</th>
                        <th className="text-right font-semibold pl-3">Cant.</th>
                        <th className="text-right font-semibold pl-3">Vendido</th>
                        <th className="text-right font-semibold pl-3">Ganancia</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(verTodos ? platos : platos.slice(0, 10)).map((p) => (
                        <tr key={p.id} className="border-t border-slate-700">
                          <td className="py-2 min-w-[130px]">
                            {p.nombre}
                            <Franja parte={Math.max(0, p[orden] ?? 0) / maximo} />
                          </td>
                          <td className="text-right pl-3">{formatCantidad(p.cantidad)}</td>
                          <td className="text-right pl-3">{formatCOP(p.total)}</td>
                          <td className="text-right pl-3">{p.ganancia === null ? <span className="text-slate-400">Sin receta</span> : formatCOP(p.ganancia)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {platos.length > 10 && (
                  <button type="button" onClick={() => setVerTodos(!verTodos)} className="mt-3 min-h-[40px] text-sm font-bold text-blue-300">
                    {verTodos ? 'Ver solo 10' : `Ver los ${platos.length} platos`}
                  </button>
                )}
                <p className="text-xs text-slate-400 mt-3">
                  Ganancia = vendido menos el costo actual de los insumos de la receta. No descuenta sueldos, arriendo ni servicios.
                </p>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  )
}

const Tarjeta: React.FC<{ titulo: string; valor: string; detalle?: string }> = ({ titulo, valor, detalle }) => (
  <div className="p-4 rounded-2xl bg-slate-800 border border-slate-700">
    <p className="text-sm text-slate-300">{titulo}</p>
    <p className="text-xl sm:text-2xl font-black text-white">{valor}</p>
    {detalle && <p className="text-xs text-slate-400 mt-1">{detalle}</p>}
  </div>
)

const Franja: React.FC<{ parte: number }> = ({ parte }) => (
  <span aria-hidden="true" className="block h-1.5 mt-1">
    <span className="block h-full rounded-r" style={{ width: `${Math.min(100, parte * 100)}%`, backgroundColor: COLOR_DATOS }} />
  </span>
)

const Barras: React.FC<{ titulo: string; detalle?: string; datos: Array<{ etiqueta: string; valor: number }> }> = ({ titulo, detalle, datos }) => {
  const [activa, setActiva] = useState<number | null>(null)
  const max = Math.max(1, ...datos.map((d) => d.valor))
  const mejor = datos.findIndex((d) => d.valor === max)
  const mostrada = datos[activa ?? mejor]

  return (
    <section className="p-4 rounded-2xl bg-slate-800 border border-slate-700 min-w-0">
      <h2 className="font-bold text-white">{titulo}</h2>
      {detalle && <p className="text-xs text-slate-400">{detalle}</p>}
      <p className="text-sm text-slate-200 mt-2 min-h-[20px]" aria-live="polite">
        {mostrada && (
          <>
            {activa === null ? 'Mejor: ' : ''}
            {mostrada.etiqueta}, <strong>{formatCOP(mostrada.valor)}</strong>
          </>
        )}
      </p>
      <div className="flex items-end gap-0.5 h-40 mt-2 border-b border-slate-600" onMouseLeave={() => setActiva(null)}>
        {datos.map((d, i) => (
          <button
            key={d.etiqueta}
            type="button"
            aria-label={`${d.etiqueta}: ${formatCOP(d.valor)}`}
            onMouseEnter={() => setActiva(i)}
            onFocus={() => setActiva(i)}
            onBlur={() => setActiva(null)}
            onClick={() => setActiva(i)}
            className="flex-1 min-w-0 h-full flex items-end justify-center"
          >
            <span
              className="w-full max-w-[32px] rounded-t"
              style={{ height: `${(d.valor / max) * 100}%`, backgroundColor: COLOR_DATOS, opacity: activa === null || activa === i ? 1 : 0.5 }}
            />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-slate-400 mt-1">
        <span>{datos[0]?.etiqueta}</span>
        {datos.length > 1 && <span>{datos[datos.length - 1].etiqueta}</span>}
      </div>
    </section>
  )
}

export default PanelDueno
