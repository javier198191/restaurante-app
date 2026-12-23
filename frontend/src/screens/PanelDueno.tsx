import React, { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '../lib/errors'
import { formatCantidad, formatCOP } from '../lib/formato'
import { supabase } from '../lib/supabase'
import MovimientosMes from '../components/panel/MovimientosMes'
import { avisoError, botonOpcion, botonSecundario, dinero, iconoMetodo, panel, type MetodoPagoUI } from '../lib/estilos'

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
/** Un solo azul para las barras (una sola serie): 6:1 sobre blanco */
const COLOR_DATOS = '#1c5cab'
/** Las barras de cada medio de pago usan su mismo color; siempre van con nombre e ícono */
const COLOR_METODO: Record<string, string> = { efectivo: '#008300', nequi: '#7e22ce', datafono: '#0284c7' }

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
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 flex flex-col gap-4 text-left text-slate-900">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-titulo font-extrabold">Panel</h1>
        <button type="button" onClick={() => { setCargando(true); setVersion((v) => v + 1) }} disabled={cargando} className={`${botonSecundario} md:order-last`}>
          {cargando ? 'Actualizando...' : 'Actualizar'}
        </button>
        <div className="grid w-full grid-cols-4 gap-2 md:ml-auto md:w-auto">
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" aria-pressed={p.id === periodo.id} onClick={() => elegir(p)} className={`${botonOpcion(p.id === periodo.id)} !px-1`}>
              {p.texto}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className={avisoError}>{error}</p>}
      {cargando && !datos && <p className="py-16 text-center text-nombre font-bold">Cargando las ventas...</p>}

      {datos && (
        <div aria-busy={cargando} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="col-span-2 lg:col-span-1 rounded-2xl border-2 border-emerald-800 bg-white p-4">
              <p className="text-cuerpo font-bold">Ventas</p>
              <p className={`text-total font-extrabold ${dinero}`}>{formatCOP(datos.ventas)}</p>
              <p className="mt-1 text-min">
                {cambio === null ? (
                  'Sin ventas anteriores para comparar'
                ) : (
                  <>
                    <strong className={`inline-block rounded-lg px-2 py-0.5 text-cuerpo ${cambio >= 0 ? 'bg-emerald-100 text-emerald-950' : 'bg-amber-200 text-slate-900'}`}>
                      {cambio >= 0 ? '▲ Subió' : '▼ Bajó'} {Math.abs(cambio).toLocaleString('es-CO', { maximumFractionDigits: 0 })}%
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
            <p className={`${panel} py-12 text-center text-nombre font-bold`}>No hay ventas en este periodo.</p>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                {periodo.dias > 1 && (
                  <Barras titulo="Ventas por día" datos={datos.por_dia.map((d) => ({ etiqueta: fechaCorta(d.dia), valor: d.total }))} />
                )}
                <Barras titulo="Horas con más ventas" detalle="Según la hora del cobro" datos={horasSeguidas.map((h) => ({ etiqueta: horaTexto(h.hora), valor: h.total }))} />
                <section className={`${panel} p-4`}>
                  <h2 className="mb-3 text-nombre font-extrabold">Cómo pagaron</h2>
                  <ul className="flex flex-col gap-4">
                    {datos.por_metodo.map((m) => (
                      <li key={m.metodo} className="text-cuerpo">
                        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <span className="font-bold">
                            {m.metodo in METODOS && <span aria-hidden="true">{iconoMetodo(m.metodo as MetodoPagoUI)} </span>}
                            {METODOS[m.metodo] ?? m.metodo}
                          </span>
                          <span className="tabular-nums">
                            <strong className={dinero}>{formatCOP(m.total)}</strong> · {Math.round((m.total / datos.ventas) * 100)}%
                          </span>
                        </span>
                        <Franja parte={m.total / datos.ventas} color={COLOR_METODO[m.metodo]} />
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <section className={`${panel} p-4`}>
                <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
                  <h2 className="text-nombre font-extrabold">Platos</h2>
                  <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-3">
                    {(
                      [
                        ['cantidad', 'Más vendidos'],
                        ['total', 'Más dinero'],
                        ['ganancia', 'Más ganancia'],
                      ] as const
                    ).map(([campo, texto]) => (
                      <button key={campo} type="button" aria-pressed={orden === campo} onClick={() => setOrden(campo)} className={botonOpcion(orden === campo)}>
                        {texto}
                      </button>
                    ))}
                  </div>
                </div>

                <div aria-hidden="true" className={`hidden md:grid ${COLUMNAS_PLATOS} border-b border-slate-500 pb-2 text-min font-bold`}>
                  <span>Plato</span>
                  <span className="text-right">Cantidad</span>
                  <span className="text-right">Vendido</span>
                  <span className="text-right">Ganancia</span>
                </div>
                <ol className="divide-y divide-slate-300 tabular-nums">
                  {(verTodos ? platos : platos.slice(0, 10)).map((p) => (
                    <li key={p.id} className={`grid grid-cols-3 gap-x-2 gap-y-1 py-3 md:items-center ${COLUMNAS_PLATOS}`}>
                      <div className="col-span-3 md:col-span-1 min-w-0">
                        <p className="break-words text-nombre font-bold">{p.nombre}</p>
                        <Franja parte={Math.max(0, p[orden] ?? 0) / maximo} />
                      </div>
                      <p className="text-cuerpo font-bold md:text-right">
                        <span className="block text-min font-normal md:sr-only">Cantidad</span>
                        {formatCantidad(p.cantidad)}
                      </p>
                      <p className="text-cuerpo font-bold md:text-right">
                        <span className="block text-min font-normal md:sr-only">Vendido</span>
                        <span className={dinero}>{formatCOP(p.total)}</span>
                      </p>
                      <p className="text-cuerpo font-bold md:text-right">
                        <span className="block text-min font-normal md:sr-only">Ganancia</span>
                        {p.ganancia === null ? <span className="font-normal">Sin receta</span> : <span className={p.ganancia < 0 ? 'text-red-800' : dinero}>{formatCOP(p.ganancia)}</span>}
                      </p>
                    </li>
                  ))}
                </ol>
                {platos.length > 10 && (
                  <button type="button" onClick={() => setVerTodos(!verTodos)} className={`${botonSecundario} mt-3 w-full`}>
                    {verTodos ? 'Ver solo 10' : `Ver los ${platos.length} platos`}
                  </button>
                )}
                <p className="mt-3 text-min">Ganancia: lo vendido menos el costo de los insumos. No descuenta sueldos, arriendo ni servicios.</p>
              </section>
            </>
          )}
        </div>
      )}

      <MovimientosMes />
    </div>
  )
}

const COLUMNAS_PLATOS = 'md:grid-cols-[minmax(0,1fr)_90px_130px_130px] md:gap-x-4'

const Tarjeta: React.FC<{ titulo: string; valor: string; detalle?: string }> = ({ titulo, valor, detalle }) => (
  <div className={`${panel} min-w-0 p-4`}>
    <p className="text-cuerpo font-bold">{titulo}</p>
    <p className="break-words text-nombre sm:text-titulo font-extrabold">{valor}</p>
    {detalle && <p className="mt-1 text-min">{detalle}</p>}
  </div>
)

const Franja: React.FC<{ parte: number; color?: string }> = ({ parte, color = COLOR_DATOS }) => (
  <span aria-hidden="true" className="mt-1 block h-2 rounded bg-slate-200">
    <span className="block h-full rounded" style={{ width: `${Math.min(100, parte * 100)}%`, backgroundColor: color }} />
  </span>
)

const Barras: React.FC<{ titulo: string; detalle?: string; datos: Array<{ etiqueta: string; valor: number }> }> = ({ titulo, detalle, datos }) => {
  const [activa, setActiva] = useState<number | null>(null)
  const max = Math.max(1, ...datos.map((d) => d.valor))
  const mejor = datos.findIndex((d) => d.valor === max)
  const elegida = activa ?? mejor
  const mostrada = datos[elegida]
  // Con muchos días las barras quedan muy delgadas para el dedo: se recorren con dos botones
  const mover = (paso: number) => setActiva(Math.min(datos.length - 1, Math.max(0, Math.max(0, elegida) + paso)))

  return (
    <section className={`${panel} min-w-0 p-4`}>
      <h2 className="text-nombre font-extrabold">{titulo}</h2>
      {detalle && <p className="text-min">{detalle}</p>}
      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label="Barra anterior" onClick={() => mover(-1)} disabled={elegida <= 0} className={`${botonSecundario} !w-12 shrink-0 !px-0`}>
          ◀
        </button>
        <p className="flex-1 text-center text-cuerpo" aria-live="polite">
          {mostrada && (
            <>
              <span className="block font-bold">
                {activa === null ? 'Mejor: ' : ''}
                {mostrada.etiqueta}
              </span>
              <strong className={`text-nombre ${dinero}`}>{formatCOP(mostrada.valor)}</strong>
            </>
          )}
        </p>
        <button type="button" aria-label="Barra siguiente" onClick={() => mover(1)} disabled={elegida >= datos.length - 1} className={`${botonSecundario} !w-12 shrink-0 !px-0`}>
          ▶
        </button>
      </div>
      <div className="mt-3 flex h-40 items-end gap-0.5 border-b-2 border-slate-500">
        {datos.map((d, i) => (
          <div key={d.etiqueta} onClick={() => setActiva(i)} onMouseEnter={() => setActiva(i)} className="flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center">
            <span
              aria-hidden="true"
              className={`w-full max-w-[32px] rounded-t ${elegida === i ? 'ring-2 ring-slate-900' : ''}`}
              style={{ height: `${(d.valor / max) * 100}%`, backgroundColor: elegida === i ? '#0d366b' : COLOR_DATOS }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between gap-2 text-min">
        <span>{datos[0]?.etiqueta}</span>
        {datos.length > 1 && <span>{datos[datos.length - 1].etiqueta}</span>}
      </div>
      {/* La misma información en texto para quien usa lector de pantalla */}
      <ul className="sr-only">
        {datos.map((d) => (
          <li key={d.etiqueta}>
            {d.etiqueta}: {formatCOP(d.valor)}
          </li>
        ))}
      </ul>
    </section>
  )
}

export default PanelDueno
