import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { traerTodasLasFilas } from '../lib/paginacion'
import { descargarReporteTurno } from '../lib/reporteTurno'
import { mensajeDeError } from '../lib/errors'
import { downloadCsvReport, getFechaArchivoStamp } from '../lib/csvExport'
import Dialogo from '../components/ui/Dialogo'
import {
  avisoAtencion, avisoError, avisoOk, botonMetodo, botonOpcion, botonPrincipal, botonSecundario,
  campo, dinero, iconoMetodo, marcaNota, panel, type MetodoPagoUI,
} from '../lib/estilos'

// Cliente Supabase tipado flexible para acceder a tablas y RPCs de caja
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export interface TurnoCaja {
  id: number
  estado: string
  fecha_apertura?: string
  created_at?: string
  fecha?: string
  base_inicial?: number
  base?: number
  cerrado_at?: string
  [key: string]: unknown
}

export interface MovimientoCaja {
  id: number
  turno_id: number
  tipo: 'ingreso' | 'egreso'
  categoria: string
  concepto: string
  monto: number
  metodo_pago: 'efectivo' | 'nequi' | 'datafono'
  created_at?: string
  fecha?: string
  [key: string]: unknown
}

export interface PropinaPorMesero {
  mesero_id?: string | number | null
  mesero: string
  total: number
  en_efectivo: number
  digital: number
}

export interface ResumenTurnoData {
  ingresos_total?: number
  ingresos_efectivo?: number
  ingresos_nequi?: number
  ingresos_datafono?: number
  cuentas_mixtas?: number
  monto_mixtas?: number
  mesas_cobradas?: number
  egresos_total?: number
  egresos_efectivo?: number
  base_inicial?: number
  total_propinas?: number
  propinas_por_mesero?: PropinaPorMesero[]
  [key: string]: unknown
}

export interface CierreResultado {
  turnoId: number
  esperado: number
  contado: number
  diferencia: number
  detalles?: unknown
}

export interface TurnoCajaCerrado {
  id: number
  estado: string
  fecha_apertura?: string
  fecha_cierre?: string
  cerrado_at?: string
  created_at?: string
  fecha?: string
  base_inicial?: number
  base?: number
  efectivo_esperado?: number
  esperado?: number
  efectivo_contado?: number
  contado?: number
  diferencia?: number
  total_vendido?: number
  ingresos_total?: number
  [key: string]: unknown
}

export interface LiberacionMesa {
  id?: number
  mesa_id: number
  motivo: string
  monto_no_cobrado: number
  liberada_por_nombre: string
  fecha: string
  mesas?: {
    numero: string | number
  } | null
}

// Formateador de moneda colombiana
const formatCOP = (valor: number | string | undefined | null): string => {
  const num = Number(valor) || 0
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(num)
}

// Formateador amigable de fecha y hora
const formatFecha = (fechaStr?: string): string => {
  if (!fechaStr) return '—'
  try {
    const d = new Date(fechaStr)
    return d.toLocaleString('es-CO', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  } catch {
    return fechaStr
  }
}

// Categorías según requerimientos
const CATEGORIAS_INGRESO = [
  { value: 'venta_rapida', label: 'Venta rápida' },
  { value: 'otro_ingreso', label: 'Otro ingreso' },
]

const CATEGORIAS_EGRESO = [
  { value: 'insumos', label: 'Insumos' },
  { value: 'proveedor', label: 'Proveedor' },
  { value: 'nomina', label: 'Nómina' },
  { value: 'servicios', label: 'Servicios' },
  { value: 'pago_propinas', label: 'Pago de propinas' },
  { value: 'otro_egreso', label: 'Otro egreso' },
]

const METODOS_PAGO = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'nequi', label: 'Nequi' },
  { value: 'datafono', label: 'Datáfono' },
]

const SIN_INTERNET = 'No hay internet. Revisa la conexión e inténtalo de nuevo.'

// --- Solo presentación (los CSV siguen usando formatFecha) ---

const fechaPantalla = (fechaStr?: string): string => {
  if (!fechaStr) return '—'
  const fecha = new Date(fechaStr)
  return fecha.toLocaleString('es-CO', {
    day: 'numeric',
    month: 'short',
    // El año solo hace falta cuando no es el actual
    year: fecha.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

const nombreCategoria = (categoria: string): string => {
  if (categoria === 'venta_mesa') return 'Venta de mesa'
  if (categoria === 'propina') return 'Propina'
  const conocida = [...CATEGORIAS_INGRESO, ...CATEGORIAS_EGRESO].find((c) => c.value === categoria)
  return conocida?.label ?? categoria.replace('_', ' ')
}

const COLOR_METODO: Record<MetodoPagoUI, string> = {
  efectivo: 'bg-emerald-50 border-emerald-800 text-emerald-900',
  nequi: 'bg-purple-50 border-purple-900 text-purple-900',
  datafono: 'bg-sky-50 border-sky-900 text-sky-900',
  mixto: 'bg-orange-50 border-orange-900 text-orange-900',
}

const MarcaMetodo: React.FC<{ metodo: string }> = ({ metodo }) => {
  const conocido = metodo in COLOR_METODO ? (metodo as MetodoPagoUI) : null
  const texto = METODOS_PAGO.find((m) => m.value === metodo)?.label ?? metodo
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border-2 px-2 text-min font-bold ${
        conocido ? COLOR_METODO[conocido] : 'bg-white border-slate-500 text-slate-900'
      }`}
    >
      {conocido && <span aria-hidden="true">{iconoMetodo(conocido)}</span>}
      {texto}
    </span>
  )
}

/** Un dato del resumen: el nombre a la izquierda y el valor a la derecha */
const Dato: React.FC<{ nombre: string; nota?: string; valor: React.ReactNode; color?: string }> = ({
  nombre,
  nota,
  valor,
  color = 'bg-white border-slate-300 text-slate-900',
}) => (
  <div className={`flex min-h-[72px] flex-wrap items-center justify-between gap-x-3 rounded-xl border-2 p-3 ${color}`}>
    <div>
      <p className="text-cuerpo font-bold">{nombre}</p>
      {nota && <p className="text-min">{nota}</p>}
    </div>
    <p className="ml-auto text-titulo font-extrabold whitespace-nowrap">{valor}</p>
  </div>
)

/** Renglón compacto: etiqueta y valor */
const Renglon: React.FC<{ nombre: string; valor: React.ReactNode; color?: string }> = ({
  nombre,
  valor,
  color = 'text-slate-900',
}) => (
  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
    <span className="text-cuerpo">{nombre}</span>
    <span className={`ml-auto text-nombre font-extrabold ${color}`}>{valor}</span>
  </div>
)

const campoDinero = `${campo} !min-h-[64px] !pl-10 !text-titulo font-extrabold`

const ControlCaja: React.FC = () => {
  const { role } = useAuth()

  // Estado principal del turno
  const [turnoActivo, setTurnoActivo] = useState<TurnoCaja | null>(null)
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>([])
  const [resumenTurno, setResumenTurno] = useState<ResumenTurnoData | null>(null)
  const [liberaciones, setLiberaciones] = useState<LiberacionMesa[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)

  // Mensajes de error y éxito
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Estado para apertura de turno
  const [baseInicialInput, setBaseInicialInput] = useState<string>('')
  const [abriendoTurno, setAbriendoTurno] = useState<boolean>(false)

  // Estado para modal de movimiento rápido
  const [modalMovimientoOpen, setModalMovimientoOpen] = useState<boolean>(false)
  const [movTipo, setMovTipo] = useState<'ingreso' | 'egreso'>('ingreso')
  const [movConcepto, setMovConcepto] = useState<string>('')
  const [movMonto, setMovMonto] = useState<string>('')
  const [movCategoria, setMovCategoria] = useState<string>('venta_rapida')
  const [movMetodoPago, setMovMetodoPago] = useState<'efectivo' | 'nequi' | 'datafono'>('efectivo')
  const [confirmandoMovimiento, setConfirmandoMovimiento] = useState<boolean>(false)
  const [guardandoMovimiento, setGuardandoMovimiento] = useState<boolean>(false)

  // Estado para modal de cierre de turno (conteo ciego)
  const [modalCerrarOpen, setModalCerrarOpen] = useState<boolean>(false)
  const [efectivoContadoInput, setEfectivoContadoInput] = useState<string>('')
  const [cerrandoTurno, setCerrandoTurno] = useState<boolean>(false)
  const [resultadoCierre, setResultadoCierre] = useState<CierreResultado | null>(null)

  // Excel del turno: id del turno que se está generando y resultado de la última descarga
  const [generandoExcelId, setGenerandoExcelId] = useState<number | null>(null)
  const [avisoExcel, setAvisoExcel] = useState<{ turnoId: number; ok: boolean; texto: string } | null>(null)

  // Estados para pestañas (Turno Activo / Histórico de Cajas)
  // El histórico (con faltantes y sobrantes de cada cajero) es exclusivo del administrador
  const puedeVerHistorico = role === 'admin'
  const [tabSeleccionada, setActiveTab] = useState<'activo' | 'historico'>('activo')
  const activeTab = puedeVerHistorico ? tabSeleccionada : 'activo'
  const [historicoTurnos, setHistoricoTurnos] = useState<TurnoCajaCerrado[]>([])
  const [movimientosPorTurnoHist, setMovimientosPorTurnoHist] = useState<
    Record<number, MovimientoCaja[]>
  >({})
  const [loadingHistorico, setLoadingHistorico] = useState<boolean>(false)
  const [errorHistorico, setErrorHistorico] = useState<string | null>(null)

  // Monitorear conectividad de red
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Traductor y manejador de errores centralizado
  const procesarError = useCallback((err: unknown): string => {
    if (!navigator.onLine) {
      return SIN_INTERNET
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pgError = err as any
    if (pgError?.code === '42501') {
      return 'Tu usuario no tiene permiso para esta acción'
    }
    if (pgError?.code === '23505') {
      return 'Ya hay un turno abierto'
    }

    const mensaje = pgError?.message || (typeof err === 'string' ? err : 'Algo falló. Inténtalo de nuevo.')
    if (
      mensaje.includes('Failed to fetch') ||
      mensaje.includes('NetworkError') ||
      mensaje.includes('Failed to send a request')
    ) {
      return SIN_INTERNET
    }

    return mensaje
  }, [])

  // Cargar contadores de resumen del turno (supabase.rpc('resumen_turno'))
  const cargarResumenTurno = useCallback(async () => {
    try {
      const { data, error } = await db.rpc('resumen_turno')
      if (error) {
        console.warn('Error al consultar resumen_turno:', error.message)
        return
      }
      if (data) {
        const res = Array.isArray(data) ? data[0] : data
        setResumenTurno(res as ResumenTurnoData)
      } else {
        setResumenTurno(null)
      }
    } catch (err: unknown) {
      console.warn('Fallo en llamada resumen_turno:', err)
    }
  }, [])

  // Cargar movimientos del turno (incluyendo cobros de mesa venta_mesa)
  const cargarMovimientos = useCallback(async (turnoId: number) => {
    try {
      const { data, error } = await db
        .from('movimientos_caja')
        .select('*')
        .eq('turno_id', turnoId)
        .order('id', { ascending: false })

      if (error) {
        throw error
      }
      setMovimientos((data as MovimientoCaja[]) || [])
    } catch (err: unknown) {
      setErrorMsg(procesarError(err))
    }
  }, [procesarError])

  // Cargar liberaciones de mesa sin cobro del turno activo (fecha >= fecha_apertura)
  const cargarLiberaciones = useCallback(async (fechaApertura?: string) => {
    if (!fechaApertura) return
    try {
      const { data, error } = await db
        .from('liberaciones_mesa')
        .select('mesa_id, motivo, monto_no_cobrado, liberada_por_nombre, fecha, mesas(numero)')
        .gte('fecha', fechaApertura)
        .order('fecha', { ascending: false })

      if (error) {
        console.warn('Error al consultar liberaciones_mesa:', error.message)
        return
      }
      setLiberaciones((data as LiberacionMesa[]) || [])
    } catch (err: unknown) {
      console.warn('Fallo al cargar liberaciones_mesa:', err)
    }
  }, [])

  // 1. Al montar, consulta el turno abierto con maybeSingle()
  const consultarTurnoActivo = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)

    if (!navigator.onLine) {
      setErrorMsg(SIN_INTERNET)
      setLoading(false)
      return
    }

    try {
      const { data, error } = await db
        .from('turnos_caja')
        .select('*')
        .eq('estado', 'abierto')
        .maybeSingle()

      if (error) {
        throw error
      }

      if (data) {
        setTurnoActivo(data as TurnoCaja)
        const fApertura = data.fecha_apertura || data.created_at || data.fecha
        await Promise.all([
          cargarMovimientos(data.id),
          cargarResumenTurno(),
          cargarLiberaciones(fApertura),
        ])
      } else {
        setTurnoActivo(null)
        setMovimientos([])
        setResumenTurno(null)
        setLiberaciones([])
      }
    } catch (err: unknown) {
      setErrorMsg(procesarError(err))
    } finally {
      setLoading(false)
    }
  }, [cargarMovimientos, cargarResumenTurno, cargarLiberaciones, procesarError])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void consultarTurnoActivo()
  }, [consultarTurnoActivo])

  // Cargar histórico de turnos cerrados
  const cargarHistorico = useCallback(async () => {
    setLoadingHistorico(true)
    setErrorHistorico(null)
    try {
      const { data, error } = await supabase
        .from('turnos_caja')
        .select('*')
        .eq('estado', 'cerrado')
        .order('fecha_cierre', { ascending: false })

      let turnosLista: TurnoCajaCerrado[] = []
      if (error) {
        console.warn('Aviso al ordenar turnos cerrados por fecha_cierre, reintentando por id:', error.message)
        const { data: fallbackData, error: fallbackError } = await supabase
          .from('turnos_caja')
          .select('*')
          .eq('estado', 'cerrado')
          .order('id', { ascending: false })

        if (fallbackError) {
          throw fallbackError
        }
        turnosLista = (fallbackData as TurnoCajaCerrado[]) || []
      } else {
        turnosLista = (data as TurnoCajaCerrado[]) || []
      }

      setHistoricoTurnos(turnosLista)

      // Cargar movimientos asociados para calcular ventas reales y permitir exportación CSV por turno
      const ids = turnosLista.map((t) => t.id).filter(Boolean)
      if (ids.length > 0) {
        const movsHist = await traerTodasLasFilas<MovimientoCaja>((desde, hasta) =>
          db
            .from('movimientos_caja')
            .select('*')
            .in('turno_id', ids)
            .order('id', { ascending: false })
            .range(desde, hasta)
        )

        const agrupados: Record<number, MovimientoCaja[]> = {}
        for (const m of movsHist) {
          if (!agrupados[m.turno_id]) agrupados[m.turno_id] = []
          agrupados[m.turno_id].push(m)
        }
        setMovimientosPorTurnoHist(agrupados)
      } else {
        setMovimientosPorTurnoHist({})
      }
    } catch (err: unknown) {
      console.error('Error al cargar histórico de cajas:', err)
      setErrorHistorico('No se pudieron cargar las cajas anteriores.')
    } finally {
      setLoadingHistorico(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'historico') {
      void cargarHistorico()
    }
  }, [activeTab, cargarHistorico])

  // 2. Actualizar contadores, liberaciones y movimientos con Realtime y respaldo cada 15 segundos
  useEffect(() => {
    if (!turnoActivo) return

    const fApertura = turnoActivo.fecha_apertura || turnoActivo.created_at || turnoActivo.fecha

    // Cargar contadores y liberaciones inicialmente
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargarResumenTurno()
    void cargarLiberaciones(fApertura)

    // Suscripción Realtime ante INSERT en movimientos_caja y liberaciones_mesa
    const channel = supabase
      .channel('control_caja_movimientos_rt')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'movimientos_caja' },
        () => {
          void cargarResumenTurno()
          if (turnoActivo.id) {
            void cargarMovimientos(turnoActivo.id)
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'liberaciones_mesa' },
        () => {
          void cargarLiberaciones(fApertura)
        }
      )
      .subscribe()

    // Intervalo de respaldo cada 15 segundos
    const intervalId = setInterval(() => {
      void cargarResumenTurno()
      if (turnoActivo.id) {
        void cargarMovimientos(turnoActivo.id)
      }
      void cargarLiberaciones(fApertura)
    }, 15000)

    // Limpieza con clearInterval y supabase.removeChannel
    return () => {
      clearInterval(intervalId)
      void supabase.removeChannel(channel)
    }
  }, [turnoActivo, cargarResumenTurno, cargarMovimientos, cargarLiberaciones])

  // Abrir turno con supabase.rpc('abrir_turno', { p_base })
  const handleAbrirTurno = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSuccessMsg(null)

    if (!navigator.onLine) {
      setErrorMsg(SIN_INTERNET)
      return
    }

    const baseNum = Number(baseInicialInput)
    if (isNaN(baseNum) || baseNum < 0) {
      setErrorMsg('Escribe con cuánto empieza la caja. Puede ser 0.')
      return
    }

    setAbriendoTurno(true)
    try {
      const { error } = await db.rpc('abrir_turno', { p_base: Math.round(baseNum) })

      if (error) {
        if (error.code === '23505') {
          setErrorMsg('Ya hay un turno abierto')
        } else if (error.code === '42501') {
          setErrorMsg('Tu usuario no tiene permiso para esta acción')
        } else {
          setErrorMsg(procesarError(error))
        }
        return
      }

      setSuccessMsg('Turno abierto.')
      setBaseInicialInput('')
      await consultarTurnoActivo()
    } catch (err: unknown) {
      setErrorMsg(procesarError(err))
    } finally {
      setAbriendoTurno(false)
    }
  }

  // Abrir modal de movimiento rápido
  const handleOpenModalMovimiento = (tipo: 'ingreso' | 'egreso') => {
    setMovTipo(tipo)
    setMovConcepto('')
    setMovMonto('')
    setMovCategoria(tipo === 'ingreso' ? 'venta_rapida' : 'insumos')
    setMovMetodoPago('efectivo')
    setConfirmandoMovimiento(false)
    setErrorMsg(null)
    setModalMovimientoOpen(true)
  }

  // Validar y pasar a confirmación del movimiento
  const handlePrepararConfirmacion = (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!movConcepto.trim()) {
      setErrorMsg('Escribe para qué fue la plata.')
      return
    }

    const montoNum = Number(movMonto)
    if (!montoNum || isNaN(montoNum) || montoNum <= 0 || !Number.isInteger(montoNum)) {
      setErrorMsg('Escribe el valor en pesos, sin decimales y mayor que 0.')
      return
    }

    setConfirmandoMovimiento(true)
  }

  // Guardar movimiento con ANTI-DUPLICADOS
  const handleGuardarMovimiento = async () => {
    if (!turnoActivo) return
    setErrorMsg(null)
    setSuccessMsg(null)

    if (!navigator.onLine) {
      setErrorMsg(SIN_INTERNET)
      return
    }

    setGuardandoMovimiento(true)
    try {
      const { error } = await db.from('movimientos_caja').insert({
        turno_id: turnoActivo.id,
        tipo: movTipo,
        categoria: movCategoria,
        concepto: movConcepto.trim(),
        monto: Math.round(Number(movMonto)),
        metodo_pago: movMetodoPago,
      })

      if (error) {
        throw error
      }

      const tipoEtiqueta = movTipo === 'ingreso' ? 'Ingreso' : 'Egreso'
      setSuccessMsg(`${tipoEtiqueta} de ${formatCOP(movMonto)} guardado.`)
      setModalMovimientoOpen(false)
      setConfirmandoMovimiento(false)

      // Actualizar movimientos y contadores tras inserción
      await Promise.all([cargarMovimientos(turnoActivo.id), cargarResumenTurno()])
    } catch (err: unknown) {
      setErrorMsg(procesarError(err))
    } finally {
      setGuardandoMovimiento(false)
    }
  }

  // Descargar el Excel del turno (ventas, inventario y egresos)
  const handleDescargarExcelTurno = async (turnoId: number) => {
    setGenerandoExcelId(turnoId)
    setAvisoExcel(null)
    try {
      await descargarReporteTurno(turnoId)
      setAvisoExcel({ turnoId, ok: true, texto: 'Excel del turno descargado.' })
    } catch (err: unknown) {
      console.error('Error al generar el Excel del turno:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setAvisoExcel({ turnoId, ok: false, texto: `No se pudo generar el Excel: ${msg}` })
    } finally {
      setGenerandoExcelId(null)
    }
  }

  // Cerrar turno con supabase.rpc('cerrar_turno', { p_efectivo_contado })
  const handleConfirmarCierreTurno = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSuccessMsg(null)

    if (!navigator.onLine) {
      setErrorMsg(SIN_INTERNET)
      return
    }

    if (!turnoActivo) return
    const turnoId = turnoActivo.id

    const contadoNum = Number(efectivoContadoInput)
    if (isNaN(contadoNum) || contadoNum < 0) {
      setErrorMsg('Escribe cuánto efectivo contaste. Puede ser 0.')
      return
    }

    setCerrandoTurno(true)
    try {
      const { data, error } = await db.rpc('cerrar_turno', {
        p_efectivo_contado: Math.round(contadoNum),
      })

      if (error) {
        throw error
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = data as any
      const esperado = Number(res?.esperado ?? res?.efectivo_esperado ?? res?.[0]?.esperado ?? 0)
      const contado = Number(
        res?.contado ?? res?.efectivo_contado ?? res?.[0]?.contado ?? contadoNum
      )
      const diferencia = Number(
        res?.diferencia ?? res?.[0]?.diferencia ?? (contado - esperado)
      )

      setResultadoCierre({
        turnoId,
        esperado,
        contado,
        diferencia,
        detalles: res,
      })
      setModalCerrarOpen(false)
    } catch (err: unknown) {
      setErrorMsg(procesarError(err))
    } finally {
      setCerrandoTurno(false)
    }
  }

  // Finalizar el cierre y volver a la vista de abrir turno
  const handleFinalizarCierre = () => {
    setResultadoCierre(null)
    setAvisoExcel(null)
    setTurnoActivo(null)
    setMovimientos([])
    setResumenTurno(null)
    setLiberaciones([])
    setEfectivoContadoInput('')
    void consultarTurnoActivo()
  }

  // Cálculos de efectivo esperado en caja para administradores
  const baseInicial = Number(
    turnoActivo?.base_inicial ?? turnoActivo?.base ?? resumenTurno?.base_inicial ?? 0
  )
  const ingresosEfectivo = Number(resumenTurno?.ingresos_efectivo ?? 0)
  const egresosEfectivo =
    resumenTurno?.egresos_efectivo !== undefined
      ? Number(resumenTurno.egresos_efectivo)
      : movimientos
          .filter((m) => m.tipo === 'egreso' && m.metodo_pago === 'efectivo')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)

  const efectivoEsperadoEnCaja = baseInicial + ingresosEfectivo - egresosEfectivo

  // Propinas del turno (recibidas de supabase.rpc('resumen_turno'))
  const totalPropinas = Number(resumenTurno?.total_propinas ?? 0)
  const propinasPorMesero = useMemo<PropinaPorMesero[]>(() => {
    const raw = resumenTurno?.propinas_por_mesero
    if (!raw) return []
    if (Array.isArray(raw)) return raw
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }
    return []
  }, [resumenTurno?.propinas_por_mesero])

  // Total vendido: ingresos_total - total_propinas (directo de resumen_turno)
  const ingresosTotal = Number(resumenTurno?.ingresos_total ?? 0)
  const totalVendido = Math.max(0, ingresosTotal - totalPropinas)

  // Métricas de mesas liberadas sin cobro (Tarea 4)
  const totalMesasLiberadas = liberaciones.length
  const totalMontoNoCobrado = liberaciones.reduce(
    (acc, l) => acc + Number(l.monto_no_cobrado || 0),
    0
  )

  // =========================================================================
  // EXPORTACIONES CSV / EXCEL PARA CONTABILIDAD Y AUDITORÍA
  // =========================================================================
  const exportarMovimientosTurnoCsv = (
    turnoId: number,
    listaMovs: MovimientoCaja[],
    etiqueta = 'activo'
  ) => {
    if (listaMovs.length === 0) return
    downloadCsvReport({
      filename: `movimientos_caja_turno_${turnoId}_${etiqueta}_${getFechaArchivoStamp()}.csv`,
      headers: [
        'ID Movimiento',
        'Turno ID',
        'Fecha y Hora',
        'Tipo',
        'Categoría',
        'Concepto',
        'Método de Pago',
        'Monto (COP)',
        'Signo Contable (COP)',
      ],
      rows: listaMovs.map((m) => {
        const monto = Number(m.monto || 0)
        const esIngreso = m.tipo === 'ingreso'
        return [
          m.id,
          m.turno_id,
          formatFecha(m.created_at || m.fecha),
          esIngreso ? 'INGRESO' : 'EGRESO',
          m.categoria,
          m.concepto,
          m.metodo_pago,
          monto,
          esIngreso ? monto : -monto,
        ]
      }),
    })
  }

  const exportarPropinasTurnoCsv = () => {
    if (!turnoActivo || propinasPorMesero.length === 0) return
    downloadCsvReport({
      filename: `propinas_meseros_turno_${turnoActivo.id}_${getFechaArchivoStamp()}.csv`,
      headers: [
        'Turno ID',
        'Mesero',
        'Propinas en Efectivo (COP)',
        'Propinas Digitales Nequi/Datáfono (COP)',
        'Total Propinas (COP)',
      ],
      rows: propinasPorMesero.map((p) => [
        turnoActivo.id,
        p.mesero || 'Sin asignar',
        Number(p.en_efectivo || 0),
        Number(p.digital || 0),
        Number(p.total || 0),
      ]),
    })
  }

  const exportarLiberacionesCsv = () => {
    if (!turnoActivo || liberaciones.length === 0) return
    downloadCsvReport({
      filename: `mesas_liberadas_sin_cobro_turno_${turnoActivo.id}_${getFechaArchivoStamp()}.csv`,
      headers: ['Turno ID', 'Fecha y Hora', 'Mesa', 'Motivo', 'Liberada Por', 'Monto No Cobrado (COP)'],
      rows: liberaciones.map((lib) => [
        turnoActivo.id,
        formatFecha(lib.fecha),
        `Mesa ${lib.mesas?.numero ?? lib.mesa_id}`,
        lib.motivo,
        lib.liberada_por_nombre || 'Desconocido',
        Number(lib.monto_no_cobrado || 0),
      ]),
    })
  }

  const exportarHistoricoCajasCsv = () => {
    if (historicoTurnos.length === 0) return
    downloadCsvReport({
      filename: `historico_cierres_caja_${getFechaArchivoStamp()}.csv`,
      headers: [
        'Turno ID',
        'Fecha Apertura',
        'Fecha Cierre',
        'Base Inicial (COP)',
        'Ventas Netas Sin Propina (COP)',
        'Propinas Recaudadas (COP)',
        'Ingresos Efectivo (COP)',
        'Ingresos Nequi (COP)',
        'Ingresos Datáfono (COP)',
        'Egresos / Gastos (COP)',
        'Efectivo Esperado (COP)',
        'Efectivo Contado (COP)',
        'Diferencia Arqueo (COP)',
      ],
      rows: historicoTurnos.map((t) => {
        const movs = movimientosPorTurnoHist[t.id] || []
        const ingTotal = movs
          .filter((m) => m.tipo === 'ingreso')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)
        const props = movs
          .filter((m) => m.tipo === 'ingreso' && m.categoria === 'propina')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)
        const ingEf = movs
          .filter((m) => m.tipo === 'ingreso' && m.metodo_pago === 'efectivo')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)
        const ingNeq = movs
          .filter((m) => m.tipo === 'ingreso' && m.metodo_pago === 'nequi')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)
        const ingDat = movs
          .filter((m) => m.tipo === 'ingreso' && m.metodo_pago === 'datafono')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)
        const egrTotal = movs
          .filter((m) => m.tipo === 'egreso')
          .reduce((acc, m) => acc + Number(m.monto || 0), 0)
        const ventasCalc =
          movs.length > 0
            ? Math.max(0, ingTotal - props)
            : Number(t.total_vendido ?? t.ingresos_total ?? 0)
        const base = Number(t.base_inicial ?? t.base ?? 0)
        const esperado = Number(t.efectivo_esperado ?? t.esperado ?? 0)
        const contado = Number(t.efectivo_contado ?? t.contado ?? 0)
        const dif =
          t.diferencia !== undefined && t.diferencia !== null
            ? Number(t.diferencia)
            : contado - esperado

        return [
          t.id,
          formatFecha(
            t.fecha_apertura ||
              t.created_at ||
              ((t as Record<string, unknown>).fecha as string | undefined)
          ),
          formatFecha(
            t.fecha_cierre ||
              t.cerrado_at ||
              ((t as Record<string, unknown>).updated_at as string | undefined)
          ),
          base,
          ventasCalc,
          props,
          ingEf,
          ingNeq,
          ingDat,
          egrTotal,
          esperado,
          contado,
          dif,
        ]
      }),
    })
  }

  // Control de acceso: solo visible para cajero y admin (Tarea 4)
  if (role && role !== 'cajero' && role !== 'admin') {
    return (
      <div className="w-full max-w-xl mx-auto px-4 py-16 text-center text-slate-900">
        <div className={`${panel} p-6`}>
          <p className="text-nombre font-extrabold">🚫 Tu usuario no puede ver la caja.</p>
        </div>
      </div>
    )
  }

  const actualizando = activeTab === 'activo' ? loading : loadingHistorico
  const categoriasMovimiento = movTipo === 'ingreso' ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO
  const nombreTipo = movTipo === 'ingreso' ? 'ingreso' : 'egreso'
  const hayDialogo = modalMovimientoOpen || modalCerrarOpen
  const baseEscrita = baseInicialInput !== '' && Number(baseInicialInput) >= 0
  const contadoEscrito = efectivoContadoInput !== '' && Number(efectivoContadoInput) >= 0

  return (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-4 text-left flex flex-col gap-4 text-slate-900">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-titulo font-extrabold">Caja</h1>
        <button
          type="button"
          onClick={() => {
            if (activeTab === 'activo') {
              void consultarTurnoActivo()
            } else {
              void cargarHistorico()
            }
          }}
          disabled={actualizando}
          className={botonSecundario}
        >
          <span aria-hidden="true">🔄</span> {actualizando ? 'Actualizando...' : 'Actualizar'}
        </button>
      </div>

      {!isOnline && (
        <p role="alert" className={avisoAtencion}>
          ⚠ No hay internet. La caja necesita internet para guardar.
        </p>
      )}

      {errorMsg && !hayDialogo && (
        <div role="alert" className={`${avisoError} flex items-center justify-between gap-3`}>
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className={`${botonSecundario} shrink-0`} aria-label="Cerrar error">
            ✕ Cerrar
          </button>
        </div>
      )}

      {successMsg && (
        <div role="status" className={`${avisoOk} flex items-center justify-between gap-3`}>
          <span>✓ {successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className={`${botonSecundario} shrink-0`} aria-label="Cerrar mensaje">
            ✕ Cerrar
          </button>
        </div>
      )}

      {/* Las cajas anteriores (con faltantes y sobrantes) son solo del administrador */}
      {puedeVerHistorico && (
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button type="button" aria-pressed={activeTab === 'activo'} onClick={() => setActiveTab('activo')} className={botonOpcion(activeTab === 'activo')}>
            Turno actual
          </button>
          <button type="button" aria-pressed={activeTab === 'historico'} onClick={() => setActiveTab('historico')} className={botonOpcion(activeTab === 'historico')}>
            Cajas anteriores
          </button>
        </div>
      )}

      {activeTab === 'activo' ? (
        loading ? (
          <p className="py-24 text-center text-nombre font-bold">Cargando la caja...</p>
        ) : !turnoActivo ? (
          /* SIN TURNO ABIERTO */
          <form onSubmit={handleAbrirTurno} className={`${panel} mx-auto flex w-full max-w-xl flex-col gap-4 p-4 sm:p-6`}>
            <h2 className="text-titulo font-extrabold">La caja está cerrada</h2>

            <div className="flex flex-col gap-2">
              <label htmlFor="base-inicial-input" className="text-cuerpo font-bold">
                ¿Con cuánto efectivo empieza? (base)
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-titulo font-extrabold">$</span>
                <input
                  id="base-inicial-input"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  value={baseInicialInput}
                  onChange={(e) => setBaseInicialInput(e.target.value)}
                  required
                  className={campoDinero}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[50000, 100000, 150000, 200000, 300000].map((val) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={baseInicialInput === String(val)}
                  onClick={() => setBaseInicialInput(String(val))}
                  className={botonOpcion(baseInicialInput === String(val))}
                >
                  {formatCOP(val)}
                </button>
              ))}
            </div>

            <button type="submit" disabled={abriendoTurno || !isOnline} className={botonPrincipal}>
              {abriendoTurno
                ? 'Abriendo turno...'
                : baseEscrita
                  ? `Abrir turno con ${formatCOP(baseInicialInput)}`
                  : 'Abrir turno'}
            </button>
          </form>
        ) : (
          /* CON TURNO ABIERTO */
          <>
            <section className={`${panel} flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between`}>
              <div>
                <p className="inline-block rounded-lg bg-emerald-200 px-2 py-0.5 text-nombre font-extrabold text-emerald-950">
                  ✓ Turno abierto
                </p>
                <p className="mt-1 text-cuerpo">
                  Desde {fechaPantalla(turnoActivo.fecha_apertura || turnoActivo.created_at || turnoActivo.fecha)}
                </p>
                {turnoActivo.base_inicial !== undefined && (
                  <p className="text-cuerpo">
                    Base: <strong>{formatCOP(turnoActivo.base_inicial || turnoActivo.base)}</strong>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <button type="button" onClick={() => handleOpenModalMovimiento('ingreso')} className={`${botonSecundario} !min-h-[64px]`}>
                  <span aria-hidden="true">➕</span> Ingreso
                </button>
                <button type="button" onClick={() => handleOpenModalMovimiento('egreso')} className={`${botonSecundario} !min-h-[64px]`}>
                  <span aria-hidden="true">➖</span> Egreso
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null)
                    setEfectivoContadoInput('')
                    setModalCerrarOpen(true)
                  }}
                  className={`${botonSecundario} col-span-2 !min-h-[64px] sm:ml-4`}
                >
                  <span aria-hidden="true">🔒</span> Cerrar turno
                </button>
              </div>
            </section>

            <section className="flex flex-col gap-2" aria-labelledby="titulo-resumen">
              <h2 id="titulo-resumen" className="text-nombre font-extrabold">Resumen del turno</h2>

              {/* Lo que debe haber en la caja: solo administrador */}
              {role === 'admin' && (
                <div className={`${panel} !border-2 !border-emerald-800 p-4`}>
                  <div className="flex flex-wrap items-center justify-between gap-x-3">
                    <p className="text-nombre font-extrabold">Debe haber en efectivo</p>
                    <p className={`ml-auto text-total font-extrabold ${dinero}`}>{formatCOP(efectivoEsperadoEnCaja)}</p>
                  </div>
                  <p className="text-cuerpo">
                    Base {formatCOP(baseInicial)} + ventas en efectivo {formatCOP(ingresosEfectivo)} − egresos en efectivo {formatCOP(egresosEfectivo)}
                  </p>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <Dato nombre="Vendido" nota="Sin propinas" valor={<span className={dinero}>{formatCOP(totalVendido)}</span>} />
                <Dato nombre="💵 Efectivo" color={COLOR_METODO.efectivo} valor={formatCOP(resumenTurno?.ingresos_efectivo)} />
                <Dato nombre="📱 Nequi" color={COLOR_METODO.nequi} valor={formatCOP(resumenTurno?.ingresos_nequi)} />
                <Dato nombre="💳 Datáfono" color={COLOR_METODO.datafono} valor={formatCOP(resumenTurno?.ingresos_datafono)} />
                <Dato
                  nombre={`🔀 Mixtas: ${resumenTurno?.cuentas_mixtas ?? 0}`}
                  nota="Ya incluidas"
                  color={COLOR_METODO.mixto}
                  valor={formatCOP(resumenTurno?.monto_mixtas)}
                />
                <Dato nombre="Propinas" nota="Son del personal" valor={<span className={dinero}>{formatCOP(totalPropinas)}</span>} />
                <Dato nombre="Egresos" valor={formatCOP(resumenTurno?.egresos_total)} />
                <Dato nombre="Mesas cobradas" valor={resumenTurno?.mesas_cobradas ?? 0} />
                <Dato
                  nombre="Sin cobrar"
                  nota={`${totalMesasLiberadas} mesa${totalMesasLiberadas !== 1 ? 's' : ''} liberada${totalMesasLiberadas !== 1 ? 's' : ''}`}
                  color={totalMesasLiberadas > 0 ? 'bg-red-50 border-red-800 text-red-900' : undefined}
                  valor={formatCOP(totalMontoNoCobrado)}
                />
              </div>
            </section>

            {/* Movimientos (incluye venta_mesa) */}
            <section className={`${panel} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 p-3">
                <h2 className="text-nombre font-extrabold">Movimientos ({movimientos.length})</h2>
                {movimientos.length > 0 && (
                  <button type="button" onClick={() => exportarMovimientosTurnoCsv(turnoActivo.id, movimientos, 'activo')} className={botonSecundario}>
                    <span aria-hidden="true">📥</span> Descargar CSV
                  </button>
                )}
              </div>

              {movimientos.length === 0 ? (
                <p className="p-6 text-center text-cuerpo">Todavía no hay movimientos.</p>
              ) : (
                <ul className="divide-y divide-slate-300">
                  {movimientos.map((m) => {
                    const esIngreso = m.tipo === 'ingreso'
                    return (
                      <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3">
                        <div className="min-w-0 flex-1 basis-56">
                          <p className="break-words text-cuerpo font-bold">{m.concepto}</p>
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-min">
                            <span>{fechaPantalla(m.created_at || m.fecha)}</span>
                            <span>· {nombreCategoria(m.categoria)}</span>
                            <MarcaMetodo metodo={m.metodo_pago} />
                          </p>
                        </div>
                        <div className="ml-auto flex items-center gap-2">
                          <span className={`rounded-lg px-2 py-0.5 text-min font-bold ${esIngreso ? 'bg-emerald-200 text-emerald-950' : 'bg-slate-800 text-white'}`}>
                            {esIngreso ? 'Ingreso' : 'Egreso'}
                          </span>
                          <span className={`text-nombre font-extrabold whitespace-nowrap ${esIngreso ? dinero : 'text-slate-900'}`}>
                            {esIngreso ? '+' : '−'} {formatCOP(m.monto)}
                          </span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            {/* Propinas por mesero */}
            {(role === 'cajero' || role === 'admin' || !role) && (
              <section className={`${panel} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 p-3">
                  <h2 className="text-nombre font-extrabold">Propinas por mesero</h2>
                  {propinasPorMesero.length > 0 && (
                    <button type="button" onClick={exportarPropinasTurnoCsv} className={botonSecundario}>
                      <span aria-hidden="true">📥</span> Descargar CSV
                    </button>
                  )}
                </div>

                {propinasPorMesero.length === 0 ? (
                  <p className="p-6 text-center text-cuerpo">Todavía no hay propinas.</p>
                ) : (
                  <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
                    {propinasPorMesero.map((p, idx) => {
                      const esSinAsignar = p.mesero?.trim().toLowerCase() === 'sin asignar' || !p.mesero
                      return (
                        <div
                          key={p.mesero_id ?? idx}
                          className={`rounded-xl border-2 p-3 ${esSinAsignar ? 'border-amber-700 bg-amber-100' : 'border-slate-300 bg-white'}`}
                        >
                          <h3 className="break-words text-nombre font-extrabold">
                            {esSinAsignar && <span aria-hidden="true">⚠ </span>}
                            {p.mesero || 'Sin asignar'}
                          </h3>
                          <p className={`text-titulo font-extrabold ${esSinAsignar ? 'text-slate-900' : dinero}`}>{formatCOP(p.total)}</p>
                          <Renglon nombre="💵 En efectivo" valor={formatCOP(p.en_efectivo)} />
                          <Renglon nombre="📱 Nequi o datáfono" valor={formatCOP(p.digital)} />
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="border-t border-slate-300 p-3">
                  <Renglon nombre="Total de propinas" valor={formatCOP(totalPropinas)} color={dinero} />
                </div>
              </section>
            )}

            {/* Mesas liberadas sin cobro */}
            <section className={`${panel} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 p-3">
                <h2 className="text-nombre font-extrabold">Mesas liberadas sin cobrar ({liberaciones.length})</h2>
                {liberaciones.length > 0 && (
                  <button type="button" onClick={exportarLiberacionesCsv} className={botonSecundario}>
                    <span aria-hidden="true">📥</span> Descargar CSV
                  </button>
                )}
              </div>

              {liberaciones.length === 0 ? (
                <p className="p-6 text-center text-cuerpo">✓ Ninguna en este turno.</p>
              ) : (
                <ul className="divide-y divide-slate-300">
                  {liberaciones.map((lib, idx) => {
                    const horaStr = lib.fecha
                      ? new Date(lib.fecha).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true })
                      : '—'
                    const numMesa = lib.mesas?.numero ?? lib.mesa_id
                    return (
                      <li key={lib.id ?? idx} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3">
                        <div className="min-w-0 flex-1 basis-56">
                          <p className="text-nombre font-extrabold">Mesa {numMesa}</p>
                          <p className={`${marcaNota} break-words`}>{lib.motivo}</p>
                          <p className="text-min">
                            {horaStr} · {lib.liberada_por_nombre || 'Desconocido'}
                          </p>
                        </div>
                        <span className="ml-auto text-nombre font-extrabold whitespace-nowrap text-red-800">
                          {formatCOP(lib.monto_no_cobrado)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </>
        )
      ) : (
        /* CAJAS ANTERIORES (solo admin) */
        <>
          {historicoTurnos.length > 0 && (
            <button type="button" onClick={exportarHistoricoCajasCsv} className={`${botonSecundario} sm:self-end`}>
              <span aria-hidden="true">📥</span> Descargar todas (CSV)
            </button>
          )}

          {errorHistorico && (
            <div role="alert" className={`${avisoError} flex flex-wrap items-center justify-between gap-3`}>
              <span>{errorHistorico}</span>
              <button type="button" onClick={() => void cargarHistorico()} className={botonSecundario}>
                Reintentar
              </button>
            </div>
          )}

          {loadingHistorico ? (
            <p className="py-24 text-center text-nombre font-bold">Cargando las cajas...</p>
          ) : historicoTurnos.length === 0 ? (
            <p className={`${panel} p-6 text-center text-nombre font-bold`}>Todavía no hay cajas cerradas.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {historicoTurnos.map((t) => {
                const apertura = t.fecha_apertura || t.created_at || ((t as Record<string, unknown>).fecha as string | undefined)
                const cierre = t.fecha_cierre || t.cerrado_at || ((t as Record<string, unknown>).updated_at as string | undefined)
                const base = Number(t.base_inicial ?? t.base ?? 0)
                const esperado = Number(t.efectivo_esperado ?? t.esperado ?? 0)
                const contado = Number(t.efectivo_contado ?? t.contado ?? 0)
                const diferencia =
                  t.diferencia !== undefined && t.diferencia !== null
                    ? Number(t.diferencia)
                    : contado - esperado
                const movsTurno = movimientosPorTurnoHist[t.id] || []
                const ingresosHist = movsTurno
                  .filter((m) => m.tipo === 'ingreso')
                  .reduce((acc, m) => acc + Number(m.monto || 0), 0)
                const propinasHist = movsTurno
                  .filter((m) => m.tipo === 'ingreso' && m.categoria === 'propina')
                  .reduce((acc, m) => acc + Number(m.monto || 0), 0)
                const totalVendido =
                  movsTurno.length > 0
                    ? Math.max(0, ingresosHist - propinasHist)
                    : Number(t.total_vendido ?? t.ingresos_total ?? 0)

                return (
                  <article key={t.id} className={`${panel} flex flex-col gap-3 p-4`}>
                    <div>
                      <h2 className="text-nombre font-extrabold">Abrió {fechaPantalla(apertura)}</h2>
                      <p className="text-cuerpo">Cerró {fechaPantalla(cierre)}</p>
                    </div>

                    <p className={diferencia === 0 ? avisoOk : diferencia > 0 ? avisoAtencion : avisoError}>
                      {diferencia === 0
                        ? '✓ La caja cuadró'
                        : diferencia > 0
                          ? `⚠ Sobraron ${formatCOP(diferencia)}`
                          : `✕ Faltaron ${formatCOP(Math.abs(diferencia))}`}
                    </p>

                    <div className="flex flex-col gap-1">
                      <Renglon nombre="Vendido" valor={formatCOP(totalVendido)} color={dinero} />
                      {propinasHist > 0 && <Renglon nombre="Propinas" valor={formatCOP(propinasHist)} />}
                      <Renglon nombre="Base" valor={formatCOP(base)} />
                      <Renglon nombre="Debía haber en efectivo" valor={formatCOP(esperado)} />
                      <Renglon nombre="Se contó" valor={formatCOP(contado)} />
                    </div>

                    <div className="mt-auto flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDescargarExcelTurno(t.id)}
                        disabled={generandoExcelId !== null}
                        className={botonSecundario}
                      >
                        {generandoExcelId === t.id ? 'Generando Excel...' : '📥 Excel del turno'}
                      </button>
                      {avisoExcel?.turnoId === t.id && (
                        <p role="status" className={avisoExcel.ok ? avisoOk : avisoError}>
                          {avisoExcel.texto}
                        </p>
                      )}
                      {movsTurno.length > 0 && (
                        <button type="button" onClick={() => exportarMovimientosTurnoCsv(t.id, movsTurno, 'historico')} className={botonSecundario}>
                          📥 Movimientos (CSV)
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* REGISTRAR INGRESO O EGRESO */}
      {modalMovimientoOpen && (
        <Dialogo
          titulo={movTipo === 'ingreso' ? '➕ Nuevo ingreso' : '➖ Nuevo egreso'}
          onCerrar={() => {
            if (!guardandoMovimiento) {
              setModalMovimientoOpen(false)
              setConfirmandoMovimiento(false)
            }
          }}
          bloqueado={guardandoMovimiento}
          pie={
            <>
              {errorMsg && <p role="alert" className={avisoError}>{errorMsg}</p>}
              {/* Cada botón lleva su key: así tocar uno no dispara el que aparece en su lugar */}
              {confirmandoMovimiento ? (
                <>
                  <button
                    key="guardar"
                    type="button"
                    onClick={handleGuardarMovimiento}
                    disabled={guardandoMovimiento || !isOnline}
                    className={botonPrincipal}
                  >
                    {guardandoMovimiento ? 'Guardando...' : `Sí, guardar ${nombreTipo} de ${formatCOP(movMonto)}`}
                  </button>
                  <button
                    key="corregir"
                    type="button"
                    onClick={() => setConfirmandoMovimiento(false)}
                    disabled={guardandoMovimiento}
                    className={botonSecundario}
                  >
                    No, corregir
                  </button>
                </>
              ) : (
                <button key="continuar" type="submit" form="form-movimiento" className={botonPrincipal}>
                  Continuar
                </button>
              )}
            </>
          }
        >
          {confirmandoMovimiento ? (
            <>
              <p className="text-nombre font-bold">¿Guardar este {nombreTipo}?</p>
              <p className="text-total font-extrabold">{formatCOP(movMonto)}</p>
              <p className="break-words text-nombre font-bold">{movConcepto.trim()}</p>
              <p className="flex flex-wrap items-center gap-2 text-cuerpo">
                {nombreCategoria(movCategoria)} <MarcaMetodo metodo={movMetodoPago} />
              </p>
              <p className={avisoAtencion}>⚠ Después de guardar no se puede cambiar ni borrar.</p>
            </>
          ) : (
            <form id="form-movimiento" onSubmit={handlePrepararConfirmacion} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="mov-monto" className="text-cuerpo font-bold">Valor</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-titulo font-extrabold">$</span>
                  <input
                    id="mov-monto"
                    type="number"
                    inputMode="numeric"
                    step="1"
                    min="1"
                    required
                    value={movMonto}
                    onChange={(e) => setMovMonto(e.target.value)}
                    className={campoDinero}
                  />
                </div>
                {movMonto && !isNaN(Number(movMonto)) && (
                  <p className={`text-nombre font-extrabold ${dinero}`}>{formatCOP(movMonto)}</p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="mov-concepto" className="text-cuerpo font-bold">¿Para qué fue?</label>
                <input
                  id="mov-concepto"
                  type="text"
                  required
                  placeholder={movTipo === 'ingreso' ? 'Ej. venta de gaseosas' : 'Ej. bolsa de hielo'}
                  value={movConcepto}
                  onChange={(e) => setMovConcepto(e.target.value)}
                  className={campo}
                />
              </div>

              <div role="group" aria-labelledby="mov-categoria" className="flex flex-col gap-1">
                <p id="mov-categoria" className="text-cuerpo font-bold">Tipo</p>
                <div className="grid grid-cols-2 gap-2">
                  {categoriasMovimiento.map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      aria-pressed={movCategoria === cat.value}
                      onClick={() => setMovCategoria(cat.value)}
                      className={botonOpcion(movCategoria === cat.value)}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div role="group" aria-labelledby="mov-metodo-pago" className="flex flex-col gap-1">
                <p id="mov-metodo-pago" className="text-cuerpo font-bold">
                  {movTipo === 'ingreso' ? '¿Cómo entró?' : '¿Cómo se pagó?'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {METODOS_PAGO.map((m) => {
                    const valor = m.value as 'efectivo' | 'nequi' | 'datafono'
                    const elegido = movMetodoPago === valor
                    return (
                      <button
                        key={valor}
                        type="button"
                        aria-pressed={elegido}
                        onClick={() => setMovMetodoPago(valor)}
                        className={botonMetodo(valor, elegido)}
                      >
                        <span aria-hidden="true">{elegido ? '✓' : iconoMetodo(valor)}</span> {m.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </form>
          )}
        </Dialogo>
      )}

      {/* CERRAR TURNO (arqueo a ciegas) */}
      {modalCerrarOpen && (
        <Dialogo
          titulo="🔒 Cerrar turno"
          onCerrar={() => {
            if (!cerrandoTurno) setModalCerrarOpen(false)
          }}
          bloqueado={cerrandoTurno}
          pie={
            <>
              {errorMsg && <p role="alert" className={avisoError}>{errorMsg}</p>}
              <button type="submit" form="form-cierre" disabled={cerrandoTurno || !isOnline} className={botonPrincipal}>
                {cerrandoTurno
                  ? 'Cerrando...'
                  : contadoEscrito
                    ? `Cerrar turno con ${formatCOP(efectivoContadoInput)}`
                    : 'Cerrar turno'}
              </button>
            </>
          }
        >
          <form id="form-cierre" onSubmit={handleConfirmarCierreTurno} className="flex flex-col gap-3">
            <label htmlFor="efectivo-contado-input" className="text-nombre font-bold">
              Cuenta los billetes y monedas de la caja. ¿Cuánto hay?
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-titulo font-extrabold">$</span>
              <input
                id="efectivo-contado-input"
                type="number"
                inputMode="numeric"
                step="1"
                min="0"
                required
                value={efectivoContadoInput}
                onChange={(e) => setEfectivoContadoInput(e.target.value)}
                className={campoDinero}
              />
            </div>
            <p className={avisoAtencion}>⚠ Después de cerrar no se puede corregir.</p>
          </form>
        </Dialogo>
      )}

      {/* RESULTADO DEL CIERRE */}
      {resultadoCierre && (
        <Dialogo
          titulo="✓ Turno cerrado"
          onCerrar={handleFinalizarCierre}
          bloqueado={generandoExcelId !== null}
          pie={
            <button type="button" onClick={handleFinalizarCierre} disabled={generandoExcelId !== null} className={botonPrincipal}>
              Volver a la caja
            </button>
          }
        >
          <p
            className={`${
              resultadoCierre.diferencia === 0 ? avisoOk : resultadoCierre.diferencia > 0 ? avisoAtencion : avisoError
            } !text-titulo text-center`}
          >
            {resultadoCierre.diferencia === 0
              ? '✓ La caja cuadra'
              : resultadoCierre.diferencia > 0
                ? `⚠ Sobran ${formatCOP(resultadoCierre.diferencia)}`
                : `✕ Faltan ${formatCOP(Math.abs(resultadoCierre.diferencia))}`}
          </p>

          <div className="flex flex-col gap-2">
            <Renglon nombre="Debía haber" valor={formatCOP(resultadoCierre.esperado)} />
            <Renglon nombre="Se contó" valor={formatCOP(resultadoCierre.contado)} />
            <Renglon
              nombre="Diferencia"
              valor={`${resultadoCierre.diferencia > 0 ? '+' : ''}${formatCOP(resultadoCierre.diferencia)}`}
            />
          </div>

          <button
            type="button"
            onClick={() => void handleDescargarExcelTurno(resultadoCierre.turnoId)}
            disabled={generandoExcelId !== null}
            className={botonSecundario}
          >
            {generandoExcelId !== null ? 'Generando Excel...' : '📥 Descargar Excel del turno'}
          </button>
          {avisoExcel && (
            <p role="status" className={avisoExcel.ok ? avisoOk : avisoError}>
              {avisoExcel.texto}
            </p>
          )}
        </Dialogo>
      )}
    </div>
  )
}

export default ControlCaja
