import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError } from '../lib/errors'
import { useMenu } from '../hooks/useMenu'
import {
  avisoAtencion, avisoError, avisoOk, botonElegido, botonMetodo, botonOpcion, botonPeligro, botonPeligroLleno,
  botonPrincipal, botonSecundario, campo, cantidadPlato, dinero, iconoMetodo, marcaNota, marcaParaLlevar, panel,
} from '../lib/estilos'
import Dialogo from '../components/ui/Dialogo'
import CategoryTabs from '../components/pedido/CategoryTabs'
import SearchBar from '../components/pedido/SearchBar'
import ProductGrid from '../components/pedido/ProductGrid'
import { useMasPedidos } from '../hooks/useMasPedidos'
import { hayPedidoSinEnviar, getRecargoEnvaseProducto } from '../hooks/useCart'
import { downloadCsvReport, getFechaArchivoStamp } from '../lib/csvExport'
import type { VentaRapida, VentaRapidaItem } from '../types/database'

export interface Mesa {
  id: number
  numero: string | number
  zona?: string
  capacidad: number
  estado: 'libre' | 'ocupada' | string
  activa?: boolean
}

export interface MapaMesasProps {
  onSelectMesa?: (mesaId: number, estado: string, numero: string | number) => void
}

interface ItemCarritoRapido {
  producto_id: number
  cantidad: number
  es_para_llevar: boolean
}

type MetodoPagoRapido = 'efectivo' | 'nequi' | 'datafono'
type SeccionMapa = 'mesas' | 'venta-rapida' | 'admin-mesas'

const ZONAS_SUGERIDAS = ['Salón', 'Terraza', 'Barra', 'VIP', 'Segundo Piso']
const MOTIVOS_ANULACION_RAPIDA = [
  'Error al digitar producto',
  'Cliente canceló la compra',
  'Venta registrada duplicada',
  'Otro',
]
const METODOS_RAPIDOS: Array<{ id: MetodoPagoRapido; texto: string; marca: string }> = [
  { id: 'efectivo', texto: 'Efectivo', marca: 'border-emerald-800 bg-emerald-50 text-emerald-900' },
  { id: 'nequi', texto: 'Nequi', marca: 'border-purple-900 bg-purple-50 text-purple-900' },
  { id: 'datafono', texto: 'Datáfono', marca: 'border-sky-900 bg-sky-50 text-sky-900' },
]
const metodoRapido = (id: string) => METODOS_RAPIDOS.find((m) => m.id === id) ?? METODOS_RAPIDOS[0]
const nombreMesa = (numero: string | number) => String(numero).replace(/^mesa\s*/i, '')

/** Confirmación o error que queda a la vista aunque se haya bajado en la pantalla */
const AvisoFlotante: React.FC<{ tipo: 'success' | 'error'; texto: string; onCerrar: () => void }> = ({ tipo, texto, onCerrar }) => (
  <div
    role={tipo === 'error' ? 'alert' : 'status'}
    className={`${tipo === 'success' ? avisoOk : avisoError} fixed inset-x-3 top-3 lg:top-[84px] z-50 mx-auto flex max-w-xl items-center justify-between gap-3 shadow-lg`}
  >
    <span>
      {tipo === 'success' ? '✓ ' : '⚠ '}
      {texto}
    </span>
    <button type="button" onClick={onCerrar} className={botonSecundario}>
      Cerrar
    </button>
  </div>
)

const formatCOP = (valor: number | string | undefined | null): string => {
  const num = Number(valor) || 0
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(num)
}

const formatHora = (fechaStr?: string): string => {
  if (!fechaStr) return '—'
  try {
    return new Date(fechaStr).toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  } catch {
    return fechaStr
  }
}

export const MapaMesas: React.FC<MapaMesasProps> = ({ onSelectMesa }) => {
  const { user, role } = useAuth()
  const isAdmin = role === 'admin'
  const puedeRegistrarVentaRapida = role === 'cajero' || role === 'admin'

  // Sección activa dentro de Mapa de Mesas
  const [seccionActiva, setSeccionActiva] = useState<SeccionMapa>('mesas')

  // Estados de Mesas
  const [mesas, setMesas] = useState<Mesa[]>([])
  const [filtroZonaSalon, setFiltroZonaSalon] = useState<string>('todas')
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [cajaAbierta, setCajaAbierta] = useState<boolean | null>(null)
  const [turnoActivoId, setTurnoActivoId] = useState<number | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const navTimerRef = useRef<number | null>(null)

  // Estados de Administración de Mesas (Solo Admin)
  const [filtroEstadoAdminMesas, setFiltroEstadoAdminMesas] = useState<
    'activas' | 'inactivas' | 'todas'
  >('todas')
  const [modalMesaOpen, setModalMesaOpen] = useState<boolean>(false)
  const [mesaEditando, setMesaEditando] = useState<Mesa | null>(null)
  const [formMesaNumero, setFormMesaNumero] = useState<string>('')
  const [formMesaZona, setFormMesaZona] = useState<string>('Salón')
  const [formMesaCapacidad, setFormMesaCapacidad] = useState<string>('4')
  const [formMesaActiva, setFormMesaActiva] = useState<boolean>(true)
  const [guardandoMesa, setGuardandoMesa] = useState<boolean>(false)
  const [feedbackMesaAdmin, setFeedbackMesaAdmin] = useState<{
    tipo: 'success' | 'error'
    texto: string
  } | null>(null)

  // Menú en caché para Venta Rápida
  const { productos, categorias, loading: loadingMenu } = useMenu()

  // Estados de Venta Rápida
  const [ventasRapidas, setVentasRapidas] = useState<VentaRapida[]>([])
  const [loadingVentasRapidas, setLoadingVentasRapidas] = useState<boolean>(false)
  const [busquedaRapida, setBusquedaRapida] = useState<string>('')
  const [categoriaRapidaId, setCategoriaRapidaId] = useState<number | null>(null)
  const masPedidos = useMasPedidos()
  const [carritoRapido, setCarritoRapido] = useState<ItemCarritoRapido[]>([])
  const [metodoPagoRapido, setMetodoPagoRapido] = useState<MetodoPagoRapido>('efectivo')
  // En el celular la venta se abre desde la barra de abajo
  const [ventaAbierta, setVentaAbierta] = useState<boolean>(false)
  const [notaRapida, setNotaRapida] = useState<string>('')
  const [guardandoVentaRapida, setGuardandoVentaRapida] = useState<boolean>(false)
  const [feedbackVentaRapida, setFeedbackVentaRapida] = useState<{
    tipo: 'success' | 'error'
    texto: string
  } | null>(null)

  // Estados de Corrección de Método de Pago y Anulación de Venta Rápida
  const [ventaCambiandoMetodoId, setVentaCambiandoMetodoId] = useState<number | null>(null)
  const [procesandoCambioMetodo, setProcesandoCambioMetodo] = useState<boolean>(false)
  const [modalAnularVentaOpen, setModalAnularVentaOpen] = useState<boolean>(false)
  const [ventaAAnular, setVentaAAnular] = useState<VentaRapida | null>(null)
  const [motivoAnularOpcion, setMotivoAnularOpcion] = useState<string>(MOTIVOS_ANULACION_RAPIDA[0])
  const [motivoAnularLibre, setMotivoAnularLibre] = useState<string>('')
  const [anulandoVentaRapida, setAnulandoVentaRapida] = useState<boolean>(false)
  const [errorAnularVenta, setErrorAnularVenta] = useState<string | null>(null)

  // Hora en que se abrió el pedido de cada mesa ocupada, para mostrar cuánto lleva
  const [aperturas, setAperturas] = useState<Map<number, number>>(new Map())
  const [ahora, setAhora] = useState<number>(() => Date.now())
  useEffect(() => {
    const reloj = window.setInterval(() => setAhora(Date.now()), 30_000)
    return () => clearInterval(reloj)
  }, [])

  const cargarAperturas = useCallback(async () => {
    const { data } = await supabase
      .from('pedidos')
      .select('mesa_id, fecha_apertura')
      .neq('estado', 'cerrado')
      .neq('estado', 'pagado')
      .order('id', { ascending: false })
      .limit(300)
    const porMesa = new Map<number, number>()
    for (const p of (data ?? []) as Array<{ mesa_id: number; fecha_apertura?: string }>) {
      // El primero es el pedido más reciente de la mesa
      if (p.fecha_apertura && !porMesa.has(p.mesa_id)) porMesa.set(p.mesa_id, new Date(p.fecha_apertura).getTime())
    }
    setAperturas(porMesa)
    setAhora(Date.now())
  }, [])

  // 1. Carga de mesas (incluyendo zona y activa)
  const cargarMesas = useCallback(async () => {
    void cargarAperturas()
    try {
      setError(null)
      const { data, error: err } = await supabase
        .from('mesas')
        .select('id, numero, zona, capacidad, estado, activa')
        .order('id', { ascending: true })

      if (err) {
        const fallback = await supabase
          .from('mesas')
          .select('id, numero, zona, capacidad, estado')
          .order('id', { ascending: true })
        if (fallback.error) throw fallback.error
        setMesas(
          ((fallback.data as Mesa[]) || []).map((m) => ({
            ...m,
            activa: true,
          }))
        )
      } else {
        setMesas(
          ((data as Mesa[]) || []).map((m) => ({
            ...m,
            activa: m.activa !== false,
          }))
        )
      }
      setLastUpdated(new Date())
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error al cargar las mesas')
      console.error('Error al cargar mesas:', msg)
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [cargarAperturas])

  // 2. Cargar lista de ventas rápidas del turno activo
  const cargarVentasRapidas = useCallback(async (turnoIdParam?: number | null) => {
    const tId = turnoIdParam
    if (!tId) {
      setVentasRapidas([])
      return
    }

    setLoadingVentasRapidas(true)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error: err } = await (supabase as any)
        .from('ventas_rapidas')
        .select('*')
        .eq('turno_id', tId)
        .order('id', { ascending: false })

      if (err) {
        throw err
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const normalizadas: VentaRapida[] = ((data as any[]) || []).map((row) => ({
        id: row.id,
        turno_id: row.turno_id,
        movimiento_caja_id: row.movimiento_caja_id,
        usuario_id: row.usuario_id,
        cajero_nombre: row.cajero_nombre,
        metodo_pago: row.metodo_pago,
        subtotal_productos: Number(row.subtotal_productos) || 0,
        total_envases: Number(row.total_envases) || 0,
        total: Number(row.total) || 0,
        nota: row.nota,
        items: Array.isArray(row.items) ? (row.items as VentaRapidaItem[]) : [],
        anulada: Boolean(row.anulada),
        motivo_anulacion: row.motivo_anulacion,
        anulada_por_nombre: row.anulada_por_nombre,
        anulada_at: row.anulada_at,
        created_at: row.created_at,
      }))
      setVentasRapidas(normalizadas)
    } catch (err) {
      console.warn('Aviso al cargar ventas rápidas:', err)
    } finally {
      setLoadingVentasRapidas(false)
    }
  }, [])

  // Verificar si hay turno de caja abierto
  const verificarEstadoCaja = useCallback(async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error: err } = await (supabase as any)
        .from('turnos_caja')
        .select('id, estado')
        .eq('estado', 'abierto')
        .maybeSingle()

      if (err) {
        console.warn('Error al verificar turno de caja:', err.message)
        return
      }

      const abierto = data !== null
      const nuevoTurnoId = abierto ? Number(data.id) : null
      setCajaAbierta(abierto)
      setTurnoActivoId(nuevoTurnoId)
      await cargarVentasRapidas(nuevoTurnoId)
    } catch (err) {
      console.warn('Error al consultar estado de turnos_caja:', err)
    }
  }, [cargarVentasRapidas])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargarMesas()
    void verificarEstadoCaja()

    const channelMesas = supabase
      .channel('mesas_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mesas' },
        () => {
          void cargarMesas()
        }
      )
      .subscribe()

    const channelCaja = supabase
      .channel('mapa_turnos_caja')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'turnos_caja' },
        () => {
          void verificarEstadoCaja()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ventas_rapidas' },
        () => {
          void verificarEstadoCaja()
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channelMesas)
      void supabase.removeChannel(channelCaja)
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current)
      }
    }
  }, [cargarMesas, verificarEstadoCaja])

  // 3. Manejo de interacción táctil con cada mesa activa del salón
  const handleMesaClick = (mesa: Mesa) => {
    if (mesa.estado === 'libre') {
      if (cajaAbierta === false) {
        setToast('⚠️ La caja aún no ha iniciado turno. Recuerda que no se podrán enviar comandas hasta abrir caja.')
        sessionStorage.setItem('aviso_caja_cerrada', '1')

        if (navTimerRef.current) {
          clearTimeout(navTimerRef.current)
          navTimerRef.current = null
          if (onSelectMesa) {
            onSelectMesa(mesa.id, 'libre', mesa.numero)
          }
          return
        }

        navTimerRef.current = window.setTimeout(() => {
          navTimerRef.current = null
          if (onSelectMesa) {
            onSelectMesa(mesa.id, 'libre', mesa.numero)
          }
        }, 800)
        return
      }

      if (onSelectMesa) {
        onSelectMesa(mesa.id, 'libre', mesa.numero)
      }
    } else {
      if (onSelectMesa) {
        onSelectMesa(mesa.id, 'ocupada', mesa.numero)
      }
    }
  }

  // =========================================================================
  // ADMINISTRACIÓN DE MESAS (CREAR / EDITAR / ACTIVAR / DESACTIVAR)
  // =========================================================================
  const abrirModalCrearMesa = () => {
    const siguienteNum = mesas.length + 1
    setMesaEditando(null)
    setFormMesaNumero(String(siguienteNum))
    setFormMesaZona('Salón')
    setFormMesaCapacidad('4')
    setFormMesaActiva(true)
    setFeedbackMesaAdmin(null)
    setModalMesaOpen(true)
  }

  const abrirModalEditarMesa = (mesa: Mesa) => {
    setMesaEditando(mesa)
    setFormMesaNumero(String(mesa.numero))
    setFormMesaZona(mesa.zona || 'Salón')
    setFormMesaCapacidad(String(mesa.capacidad || 4))
    setFormMesaActiva(mesa.activa !== false)
    setFeedbackMesaAdmin(null)
    setModalMesaOpen(true)
  }

  const handleGuardarMesaAdmin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isAdmin) return

    const numero = formMesaNumero.trim()
    const zona = formMesaZona.trim() || 'Salón'
    const capacidad = Number(formMesaCapacidad)

    if (!numero) {
      setFeedbackMesaAdmin({ tipo: 'error', texto: 'Escribe el número o nombre de la mesa.' })
      return
    }
    if (isNaN(capacidad) || capacidad < 1 || capacidad > 100) {
      setFeedbackMesaAdmin({
        tipo: 'error',
        texto: 'Los puestos van de 1 a 100.',
      })
      return
    }

    setGuardandoMesa(true)
    setFeedbackMesaAdmin(null)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('guardar_mesa_admin', {
        p_id: mesaEditando ? mesaEditando.id : null,
        p_numero: numero,
        p_zona: zona,
        p_capacidad: Math.round(capacidad),
        p_activa: formMesaActiva,
      })

      if (rpcErr) throw rpcErr

      setModalMesaOpen(false)
      setFeedbackMesaAdmin({
        tipo: 'success',
        texto: mesaEditando ? `Mesa ${nombreMesa(numero)} guardada.` : `Mesa ${nombreMesa(numero)} creada.`,
      })
      await cargarMesas()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo guardar la mesa')
      setFeedbackMesaAdmin({ tipo: 'error', texto: msg })
    } finally {
      setGuardandoMesa(false)
    }
  }

  const handleToggleActivaMesa = async (mesa: Mesa) => {
    if (!isAdmin) return
    if (mesa.activa !== false && mesa.estado === 'ocupada') {
      setFeedbackMesaAdmin({
        tipo: 'error',
        texto: `La mesa ${nombreMesa(mesa.numero)} está ocupada. Cóbrala antes de desactivarla.`,
      })
      return
    }

    const nuevoEstadoActiva = mesa.activa === false
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('guardar_mesa_admin', {
        p_id: mesa.id,
        p_numero: String(mesa.numero),
        p_zona: mesa.zona || 'Salón',
        p_capacidad: mesa.capacidad || 4,
        p_activa: nuevoEstadoActiva,
      })

      if (rpcErr) throw rpcErr

      setFeedbackMesaAdmin({
        tipo: 'success',
        texto: `Mesa ${nombreMesa(mesa.numero)} ${nuevoEstadoActiva ? 'activada' : 'desactivada'}.`,
      })
      await cargarMesas()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cambiar el estado de la mesa')
      setFeedbackMesaAdmin({ tipo: 'error', texto: msg })
    }
  }

  // =========================================================================
  // LÓGICA DE VENTA RÁPIDA, CORRECCIÓN DE PAGO, ANULACIÓN Y EXPORTACIÓN CSV
  // =========================================================================
  const productosMap = useMemo(() => {
    const map = new Map<number, (typeof productos)[number]>()
    productos.forEach((p) => map.set(p.id, p))
    return map
  }, [productos])

  const productosFiltradosRapida = useMemo(() => {
    return productos.filter((p) => {
      if (!p.disponible) return false
      if (categoriaRapidaId !== null && p.categoria_id !== categoriaRapidaId) {
        return false
      }
      if (busquedaRapida.trim() !== '') {
        const q = busquedaRapida.toLowerCase().trim()
        return p.nombre.toLowerCase().includes(q)
      }
      return true
    })
  }, [productos, categoriaRapidaId, busquedaRapida])

  const agregarAlCarritoRapido = (productoId: number) => {
    const prod = productosMap.get(productoId)
    if (!prod || prod.disponible === false) return
    const tieneEnvaseDefault = getRecargoEnvaseProducto(prod) > 0

    setCarritoRapido((prev) => {
      const idx = prev.findIndex((i) => i.producto_id === productoId)
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, cantidad: i.cantidad + 1 } : i))
      }
      return [
        ...prev,
        {
          producto_id: productoId,
          cantidad: 1,
          es_para_llevar: tieneEnvaseDefault,
        },
      ]
    })
  }

  const restarDelCarritoRapido = (productoId: number) => {
    setCarritoRapido((prev) =>
      prev
        .map((i) => (i.producto_id === productoId ? { ...i, cantidad: i.cantidad - 1 } : i))
        .filter((i) => i.cantidad > 0)
    )
  }

  const toggleEnvaseCarritoRapido = (productoId: number) => {
    setCarritoRapido((prev) =>
      prev.map((i) =>
        i.producto_id === productoId ? { ...i, es_para_llevar: !i.es_para_llevar } : i
      )
    )
  }

  const { subtotalRapido, envasesRapido, totalRapido } = useMemo(() => {
    let sub = 0
    let env = 0
    for (const item of carritoRapido) {
      const prod = productosMap.get(item.producto_id)
      const precio = prod?.precio || 0
      const recargo = item.es_para_llevar ? getRecargoEnvaseProducto(prod) : 0
      sub += precio * item.cantidad
      env += recargo * item.cantidad
    }
    return {
      subtotalRapido: sub,
      envasesRapido: env,
      totalRapido: sub + env,
    }
  }, [carritoRapido, productosMap])

  const ventasRapidasValidas = useMemo(
    () => ventasRapidas.filter((v) => !v.anulada),
    [ventasRapidas]
  )

  const totalAcumuladoVentasRapidas = useMemo(() => {
    return ventasRapidasValidas.reduce((acc, v) => acc + (Number(v.total) || 0), 0)
  }, [ventasRapidasValidas])

  const handleRegistrarVentaRapida = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!puedeRegistrarVentaRapida) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'Solo el cajero o el administrador pueden cobrar ventas rápidas.',
      })
      return
    }
    if (carritoRapido.length === 0) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'Toca al menos un producto.',
      })
      return
    }
    if (cajaAbierta === false || !turnoActivoId) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'La caja está cerrada. Abre el turno en la sección Caja.',
      })
      return
    }
    if (!navigator.onLine) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'No hay internet. Cobra cuando vuelva la señal.',
      })
      return
    }

    setGuardandoVentaRapida(true)
    setFeedbackVentaRapida(null)

    try {
      const payloadItems = carritoRapido.map((it) => ({
        producto_id: it.producto_id,
        cantidad: it.cantidad,
        es_para_llevar: it.es_para_llevar,
      }))

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcError } = await (supabase.rpc as any)('registrar_venta_rapida', {
        p_items: payloadItems,
        p_metodo_pago: metodoPagoRapido,
        p_nota: notaRapida.trim() || null,
        p_cajero_nombre: user?.email || null,
      })

      if (rpcError) throw rpcError

      const montoCobrado = totalRapido
      setCarritoRapido([])
      setNotaRapida('')
      setMetodoPagoRapido('efectivo')
      setVentaAbierta(false)
      setFeedbackVentaRapida({
        tipo: 'success',
        texto: `Venta cobrada: ${formatCOP(montoCobrado)} (${metodoRapido(metodoPagoRapido).texto}).`,
      })

      await cargarVentasRapidas(turnoActivoId)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cobrar la venta')
      setFeedbackVentaRapida({ tipo: 'error', texto: msg })
    } finally {
      setGuardandoVentaRapida(false)
    }
  }

  // Corregir método de pago en 1 clic
  const handleCambiarMetodoPagoRapida = async (
    venta: VentaRapida,
    nuevoMetodo: MetodoPagoRapido
  ) => {
    if (venta.metodo_pago === nuevoMetodo) {
      setVentaCambiandoMetodoId(null)
      return
    }
    setProcesandoCambioMetodo(true)
    setFeedbackVentaRapida(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)(
        'cambiar_metodo_pago_venta_rapida',
        {
          p_venta_id: venta.id,
          p_nuevo_metodo: nuevoMetodo,
        }
      )
      if (rpcErr) throw rpcErr

      setVentaCambiandoMetodoId(null)
      setFeedbackVentaRapida({
        tipo: 'success',
        texto: `La venta de ${formatCOP(venta.total)} quedó pagada con ${metodoRapido(nuevoMetodo).texto}.`,
      })
      await cargarVentasRapidas(turnoActivoId)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cambiar el método de pago')
      setFeedbackVentaRapida({ tipo: 'error', texto: msg })
    } finally {
      setProcesandoCambioMetodo(false)
    }
  }

  // Abrir modal de anulación de venta rápida
  const abrirModalAnularVentaRapida = (venta: VentaRapida) => {
    setVentaAAnular(venta)
    setMotivoAnularOpcion(MOTIVOS_ANULACION_RAPIDA[0])
    setMotivoAnularLibre('')
    setErrorAnularVenta(null)
    setModalAnularVentaOpen(true)
  }

  const handleConfirmarAnularVentaRapida = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ventaAAnular) return

    const motivoFinal =
      motivoAnularOpcion === 'Otro' ? motivoAnularLibre.trim() : motivoAnularOpcion.trim()

    if (motivoFinal.length < 3) {
      setErrorAnularVenta('Escribe el motivo (mínimo 3 letras).')
      return
    }

    setAnulandoVentaRapida(true)
    setErrorAnularVenta(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('anular_venta_rapida', {
        p_venta_id: ventaAAnular.id,
        p_motivo: motivoFinal,
      })
      if (rpcErr) throw rpcErr

      setModalAnularVentaOpen(false)
      setFeedbackVentaRapida({
        tipo: 'success',
        texto: `Venta de ${formatCOP(ventaAAnular.total)} anulada.`,
      })
      setVentaAAnular(null)
      await cargarVentasRapidas(turnoActivoId)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo anular la venta')
      setErrorAnularVenta(msg)
    } finally {
      setAnulandoVentaRapida(false)
    }
  }

  const handleExportarVentasRapidasCsv = () => {
    if (ventasRapidas.length === 0) return
    downloadCsvReport({
      filename: `ventas_rapidas_turno_${turnoActivoId ?? 'actual'}_${getFechaArchivoStamp()}.csv`,
      headers: [
        'ID Venta',
        'Turno ID',
        'Fecha y Hora',
        'Estado',
        'Método de Pago',
        'Productos',
        'Subtotal Productos (COP)',
        'Total Envases (COP)',
        'Total Venta (COP)',
        'Cajero',
        'Nota',
        'Motivo Anulación',
        'Anulada Por',
      ],
      rows: ventasRapidas.map((v) => [
        v.id,
        v.turno_id,
        v.created_at ? new Date(v.created_at).toLocaleString('es-CO') : '',
        v.anulada ? 'ANULADA' : 'VÁLIDA',
        v.metodo_pago,
        (v.items || []).map((i) => `${i.cantidad}x ${i.nombre}`).join(' + '),
        v.subtotal_productos,
        v.total_envases,
        v.total,
        v.cajero_nombre || '',
        v.nota || '',
        v.motivo_anulacion || '',
        v.anulada_por_nombre || '',
      ]),
    })
  }

  // Métricas rápidas para el salón (solo mesas activas)
  const mesasActivas = useMemo(() => mesas.filter((m) => m.activa !== false), [mesas])
  const zonasDisponiblesSalon = useMemo(() => {
    const setZ = new Set<string>()
    mesasActivas.forEach((m) => {
      if (m.zona) setZ.add(m.zona)
    })
    return Array.from(setZ)
  }, [mesasActivas])

  const mesasSalonFiltradas = useMemo(() => {
    if (filtroZonaSalon === 'todas') return mesasActivas
    return mesasActivas.filter((m) => (m.zona || 'Salón') === filtroZonaSalon)
  }, [mesasActivas, filtroZonaSalon])

  const mesasAdminFiltradas = useMemo(() => {
    if (filtroEstadoAdminMesas === 'activas') return mesas.filter((m) => m.activa !== false)
    if (filtroEstadoAdminMesas === 'inactivas') return mesas.filter((m) => m.activa === false)
    return mesas
  }, [mesas, filtroEstadoAdminMesas])

  const totalMesasActivas = mesasActivas.length
  const mesasLibres = mesasActivas.filter((m) => m.estado === 'libre').length
  const mesasOcupadas = totalMesasActivas - mesasLibres

  const secciones: Array<{ id: SeccionMapa; texto: string }> = [
    { id: 'mesas', texto: 'Mesas' },
    ...(puedeRegistrarVentaRapida ? [{ id: 'venta-rapida' as const, texto: 'Venta rápida' }] : []),
    ...(isAdmin ? [{ id: 'admin-mesas' as const, texto: 'Editar mesas' }] : []),
  ]

  // Si se quitó todo, la ventana de la venta no debe volver a abrirse sola
  if (ventaAbierta && carritoRapido.length === 0) setVentaAbierta(false)

  const unidadesRapidas = carritoRapido.reduce((acc, i) => acc + i.cantidad, 0)
  const cobroDeshabilitado = guardandoVentaRapida || carritoRapido.length === 0 || cajaAbierta === false
  const textoCobrarRapido = guardandoVentaRapida ? 'Cobrando...' : `Cobrar ${formatCOP(totalRapido)}`

  const botonVaciar = carritoRapido.length > 0 && (
    <button type="button" onClick={() => { setCarritoRapido([]); setMetodoPagoRapido('efectivo') }} disabled={guardandoVentaRapida} className={botonPeligro}>
      Vaciar
    </button>
  )

  const lineasVenta = carritoRapido.map((item) => {
    const prod = productosMap.get(item.producto_id)
    const nombre = prod?.nombre || 'Producto'
    const recargo = getRecargoEnvaseProducto(prod)
    const unitario = (prod?.precio || 0) + (item.es_para_llevar ? recargo : 0)

    return (
      <li key={item.producto_id} className="flex flex-col gap-2 py-3">
        <div className="flex items-start gap-3">
          <span className={cantidadPlato}>{item.cantidad}</span>
          <p className="min-w-0 flex-1 break-words text-nombre font-bold">{nombre}</p>
          <p className={`whitespace-nowrap text-nombre font-bold ${dinero}`}>{formatCOP(unitario * item.cantidad)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => restarDelCarritoRapido(item.producto_id)} aria-label={`Quitar uno de ${nombre}`} className={`${botonSecundario} !w-14 !text-titulo`}>
            –
          </button>
          <button type="button" onClick={() => agregarAlCarritoRapido(item.producto_id)} aria-label={`Agregar uno de ${nombre}`} className={`${botonSecundario} !w-14 !text-titulo`}>
            +
          </button>
          {recargo > 0 && (
            <button type="button" aria-pressed={item.es_para_llevar} onClick={() => toggleEnvaseCarritoRapido(item.producto_id)} className={botonOpcion(item.es_para_llevar)}>
              {item.es_para_llevar ? '✓ ' : ''}Para llevar
            </button>
          )}
        </div>
      </li>
    )
  })

  const notaDeVenta = (
    <input type="text" value={notaRapida} onChange={(e) => setNotaRapida(e.target.value)} aria-label="Nota" placeholder="Nota (opcional)" className={`${campo} shrink-0`} />
  )

  const medios = (
    <fieldset>
      <legend className="sr-only">¿Cómo paga?</legend>
      <div className="grid grid-cols-3 gap-2">
        {METODOS_RAPIDOS.map((m) => (
          <button key={m.id} type="button" aria-pressed={metodoPagoRapido === m.id} onClick={() => setMetodoPagoRapido(m.id)} className={`${botonMetodo(m.id, metodoPagoRapido === m.id)} !min-h-[64px] !flex-col !gap-0 !px-1`}>
            <span aria-hidden="true">{metodoPagoRapido === m.id ? '✓' : iconoMetodo(m.id)}</span>
            {m.texto}
          </button>
        ))}
      </div>
    </fieldset>
  )

  const totalVenta = (
    <div className="flex flex-col gap-1">
      {envasesRapido > 0 && (
        <p className="flex justify-between gap-2 text-min">
          <span>Productos {formatCOP(subtotalRapido)}</span>
          <span>Envases {formatCOP(envasesRapido)}</span>
        </p>
      )}
      <p className="flex items-baseline justify-between gap-2">
        <span className="text-nombre font-bold">Total</span>
        <span className={`text-total font-extrabold ${dinero}`}>{formatCOP(totalRapido)}</span>
      </p>
    </div>
  )

  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 text-left flex flex-col gap-4 text-slate-900">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-titulo font-extrabold">
            {seccionActiva === 'mesas' ? 'Mesas' : seccionActiva === 'venta-rapida' ? 'Venta rápida' : 'Editar mesas'}
          </h1>
          {seccionActiva === 'mesas' && mesas.length > 0 && (
            <p className="mt-1 flex gap-2 text-cuerpo font-bold">
              <span className="rounded-lg bg-indigo-900 px-2 py-0.5 text-white">
                {mesasOcupadas} {mesasOcupadas === 1 ? 'ocupada' : 'ocupadas'}
              </span>
              <span className="rounded-lg bg-emerald-200 px-2 py-0.5 text-emerald-950">
                {mesasLibres} {mesasLibres === 1 ? 'libre' : 'libres'}
              </span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            void cargarMesas()
            void verificarEstadoCaja()
          }}
          title={`Última actualización: ${lastUpdated.toLocaleTimeString()}`}
          className={`${botonSecundario} ml-auto`}
        >
          Actualizar
        </button>
        <div className="order-last flex w-full gap-2 flex-wrap sm:w-auto">
          {secciones.length > 1 &&
            secciones.map((sec) => (
              <button key={sec.id} type="button" aria-pressed={seccionActiva === sec.id} onClick={() => setSeccionActiva(sec.id)} className={botonOpcion(seccionActiva === sec.id)}>
                {sec.texto}
              </button>
            ))}
        </div>
      </div>

      {cajaAbierta === false && seccionActiva !== 'admin-mesas' && (
        <p role="alert" className={avisoAtencion}>
          ⚠ La caja está cerrada.{' '}
          {role === 'mesero' ? 'Pide al cajero que abra el turno para enviar pedidos.' : 'Abre el turno en la sección Caja para vender.'}
        </p>
      )}

      {toast && (
        <div role="status" className={`${avisoAtencion} fixed bottom-24 lg:bottom-6 inset-x-3 max-w-lg mx-auto z-50 flex items-center justify-between gap-3`}>
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className={botonSecundario}>
            Cerrar
          </button>
        </div>
      )}

      {seccionActiva === 'mesas' ? (
        <>
          {zonasDisponiblesSalon.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {['todas', ...zonasDisponiblesSalon].map((z) => (
                <button key={z} type="button" aria-pressed={filtroZonaSalon === z} onClick={() => setFiltroZonaSalon(z)} className={`${botonOpcion(filtroZonaSalon === z)} shrink-0`}>
                  {z === 'todas' ? 'Todas las zonas' : z}
                </button>
              ))}
            </div>
          )}

          {loading && mesas.length === 0 ? (
            <p className="py-24 text-center text-nombre font-bold">Cargando las mesas...</p>
          ) : error && mesas.length === 0 ? (
            <div className="mx-auto flex max-w-md flex-col gap-3 py-10">
              <p className={avisoError}>No se pudieron cargar las mesas. {error}</p>
              <button type="button" onClick={() => void cargarMesas()} className={botonSecundario}>
                Volver a intentar
              </button>
            </div>
          ) : mesasSalonFiltradas.length === 0 ? (
            <div className="mx-auto flex max-w-md flex-col gap-3 py-10 text-center">
              <p className="text-nombre font-bold">
                {isAdmin ? 'Todavía no hay mesas.' : 'Todavía no hay mesas. Pide al administrador que las cree.'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setSeccionActiva('admin-mesas')
                    abrirModalCrearMesa()
                  }}
                  className={botonPrincipal}
                >
                  Crear la primera mesa
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {mesasSalonFiltradas.map((mesa) => {
                const esLibre = mesa.estado === 'libre'
                const apertura = esLibre ? undefined : aperturas.get(mesa.id)
                const minutos = apertura ? Math.max(0, Math.floor((ahora - apertura) / 60_000)) : null
                const tiempo = minutos === null ? null : minutos >= 60 ? `${Math.floor(minutos / 60)} h ${minutos % 60} min` : `${minutos} min`
                const sinEnviar = hayPedidoSinEnviar(mesa.id)
                const demorada = minutos !== null && minutos >= 120
                const color = esLibre
                  ? 'border-emerald-800 bg-emerald-100 text-emerald-950'
                  : demorada
                    ? 'border-amber-800 bg-amber-300 text-slate-900'
                    : 'border-indigo-900 bg-indigo-900 text-white'

                return (
                  <button
                    key={mesa.id}
                    type="button"
                    onClick={() => handleMesaClick(mesa)}
                    className={`flex min-h-[168px] flex-col items-center justify-between gap-1 rounded-2xl border-2 p-3 text-center select-none active:scale-[0.98] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-800 ${color}`}
                  >
                    <span className="text-cuerpo font-bold">{esLibre ? '✓ Libre' : 'Ocupada'}</span>
                    <span className="text-[40px] leading-tight font-extrabold break-words">
                      <span className="block text-nombre font-bold">Mesa</span>
                      {String(mesa.numero).replace(/^mesa\s*/i, '')}
                    </span>
                    {tiempo ? (
                      <span
                        className={`rounded-lg px-2 py-0.5 text-cuerpo font-bold ${
                          demorada ? 'bg-white text-slate-900' : minutos! >= 60 ? 'bg-amber-300 text-slate-900' : ''
                        }`}
                      >
                        {demorada && <span className="block">⚠ Demorada</span>}
                        {tiempo}
                      </span>
                    ) : (
                      <span className="text-min">
                        {mesa.capacidad} puestos{zonasDisponiblesSalon.length > 1 && mesa.zona ? `, ${mesa.zona}` : ''}
                      </span>
                    )}
                    {sinEnviar && <span className="rounded-lg bg-amber-300 px-2 py-0.5 text-min font-bold text-slate-900">Pedido sin enviar</span>}
                  </button>
                )
              })}
            </div>
          )}
        </>
      ) : seccionActiva === 'admin-mesas' && isAdmin ? (
        <>
          {feedbackMesaAdmin && !modalMesaOpen && (
            <AvisoFlotante {...feedbackMesaAdmin} onCerrar={() => setFeedbackMesaAdmin(null)} />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['todas', 'Todas', mesas.length],
                  ['activas', 'Activas', mesasActivas.length],
                  ['inactivas', 'Desactivadas', mesas.length - mesasActivas.length],
                ] as const
              ).map(([valor, texto, cuantas]) => (
                <button key={valor} type="button" aria-pressed={filtroEstadoAdminMesas === valor} onClick={() => setFiltroEstadoAdminMesas(valor)} className={botonOpcion(filtroEstadoAdminMesas === valor)}>
                  {texto} ({cuantas})
                </button>
              ))}
            </div>
            <button type="button" onClick={abrirModalCrearMesa} className={`${botonElegido} w-full sm:w-auto`}>
              + Nueva mesa
            </button>
          </div>

          {mesasAdminFiltradas.length === 0 ? (
            <p className="py-16 text-center text-nombre font-bold">No hay mesas aquí.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {mesasAdminFiltradas.map((m) => {
                const estaActiva = m.activa !== false
                const estaOcupada = m.estado === 'ocupada'
                return (
                  <li key={m.id} className={`flex flex-col justify-between gap-3 rounded-2xl border p-3 ${estaActiva ? 'border-slate-300 bg-white' : 'border-slate-500 bg-slate-200'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-nombre font-extrabold">Mesa {nombreMesa(m.numero)}</p>
                        <p className="text-cuerpo">
                          {m.zona || 'Salón'}, {m.capacidad} puestos
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className={`rounded-lg px-2 py-0.5 text-min font-bold ${estaOcupada ? 'bg-indigo-900 text-white' : 'bg-emerald-200 text-emerald-950'}`}>
                          {estaOcupada ? 'Ocupada' : '✓ Libre'}
                        </span>
                        {!estaActiva && <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-min font-bold text-white">Desactivada</span>}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => abrirModalEditarMesa(m)} className={botonSecundario}>
                        Editar
                      </button>
                      <button type="button" disabled={estaActiva && estaOcupada} onClick={() => void handleToggleActivaMesa(m)} className={botonSecundario}>
                        {estaActiva ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      ) : (
        /* Venta rápida: se cobra sin mesa y sin comanda */
        <div className={`flex flex-col gap-4 ${carritoRapido.length > 0 ? 'pb-20 lg:pb-0' : ''}`}>
          {feedbackVentaRapida && !(ventaAbierta && feedbackVentaRapida.tipo === 'error') && (
            <AvisoFlotante {...feedbackVentaRapida} onCerrar={() => setFeedbackVentaRapida(null)} />
          )}

          {puedeRegistrarVentaRapida && (
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_420px] lg:gap-4">
              <div className="flex min-w-0 flex-col gap-2">
                <div>
                  <SearchBar searchQuery={busquedaRapida} onSearchChange={setBusquedaRapida} placeholder="Buscar producto" />
                  <CategoryTabs categorias={categorias} selectedCategoriaId={categoriaRapidaId} onSelectCategoria={setCategoriaRapidaId} />
                </div>
                {loadingMenu && productos.length === 0 ? (
                  <p className="py-16 text-center text-nombre font-bold">Cargando la carta...</p>
                ) : (
                  <div className="[&>div]:!pb-0">
                    <ProductGrid productos={productosFiltradosRapida} onAddToCart={agregarAlCarritoRapido} cartItems={carritoRapido.map((i) => ({ ...i, clave: String(i.producto_id), opciones: [] }))} destacados={categoriaRapidaId === null && !busquedaRapida.trim() ? masPedidos : []} />
                  </div>
                )}
              </div>

              {/* En el computador la venta queda fija a la derecha */}
              <form onSubmit={handleRegistrarVentaRapida} className={`${panel} sticky top-[84px] hidden h-[calc(100dvh-168px)] min-h-[540px] flex-col gap-3 self-start p-4 lg:flex`}>
                <div className="flex min-h-[48px] items-center justify-between gap-2">
                  <h2 className="text-nombre font-extrabold">Venta</h2>
                  {botonVaciar}
                </div>
                {carritoRapido.length === 0 ? (
                  <p className="flex-1 pt-8 text-center text-cuerpo text-slate-700">Toca un producto para agregarlo</p>
                ) : (
                  <div className="min-h-0 flex-1 overflow-y-auto border-t border-slate-300">
                    <ul className="divide-y divide-slate-300">{lineasVenta}</ul>
                    {notaDeVenta}
                  </div>
                )}
                <div className="flex flex-col gap-3 border-t-2 border-dashed border-slate-500 pt-3">
                  {medios}
                  {totalVenta}
                  <button type="submit" disabled={cobroDeshabilitado} className={botonPrincipal}>
                    {textoCobrarRapido}
                  </button>
                </div>
              </form>
            </div>
          )}

          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 p-4">
              <div>
                <h2 className="text-nombre font-extrabold">Ventas rápidas del turno</h2>
                {ventasRapidas.length > 0 && (
                  <p className="text-cuerpo">
                    {ventasRapidasValidas.length} {ventasRapidasValidas.length === 1 ? 'venta' : 'ventas'}:{' '}
                    <strong className={`text-nombre ${dinero}`}>{formatCOP(totalAcumuladoVentasRapidas)}</strong>
                    {ventasRapidas.length > ventasRapidasValidas.length &&
                      `, ${ventasRapidas.length - ventasRapidasValidas.length} anulada${ventasRapidas.length - ventasRapidasValidas.length !== 1 ? 's' : ''}`}
                  </p>
                )}
              </div>
              {ventasRapidas.length > 0 && puedeRegistrarVentaRapida && (
                <button type="button" onClick={handleExportarVentasRapidasCsv} className={botonSecundario}>
                  Descargar en Excel
                </button>
              )}
            </div>

            {loadingVentasRapidas ? (
              <p className="py-10 text-center text-cuerpo font-bold">Cargando las ventas...</p>
            ) : !turnoActivoId ? (
              <p className="px-4 py-10 text-center text-cuerpo font-bold">No hay turno de caja abierto.</p>
            ) : ventasRapidas.length === 0 ? (
              <p className="px-4 py-10 text-center text-cuerpo font-bold">Todavía no hay ventas rápidas en este turno.</p>
            ) : (
              <ul className="divide-y divide-slate-300">
                {ventasRapidas.map((venta) => {
                  const esAnulada = Boolean(venta.anulada)
                  const cambiandoEsteMetodo = ventaCambiandoMetodoId === venta.id
                  const metodo = metodoRapido(venta.metodo_pago)

                  return (
                    <li key={venta.id} className={`flex flex-col gap-3 p-4 ${esAnulada ? 'bg-slate-100' : ''}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-col items-start gap-1">
                          <p className="flex flex-wrap items-center gap-2 text-cuerpo font-bold">
                            {formatHora(venta.created_at)}
                            <span className={`rounded-lg border-2 px-2 py-0.5 text-min ${metodo.marca}`}>
                              <span aria-hidden="true">{iconoMetodo(metodo.id)}</span> {metodo.texto}
                            </span>
                            {esAnulada && <span className="rounded-lg bg-red-800 px-2 py-0.5 text-min text-white">✕ Anulada</span>}
                          </p>
                          {(venta.items || []).map((it, idx) => (
                            <p key={idx} className={`break-words text-cuerpo ${esAnulada ? 'line-through' : ''}`}>
                              <strong>{it.cantidad} ×</strong> {it.nombre}
                              {it.recargo_envase > 0 && <span className={`${marcaParaLlevar} ml-2`}>🥡 {formatCOP(it.recargo_envase)}</span>}
                            </p>
                          ))}
                          {venta.nota && <p className={marcaNota}>{venta.nota}</p>}
                          {esAnulada && venta.motivo_anulacion && (
                            <p className="text-cuerpo font-bold text-red-800">
                              {venta.motivo_anulacion}
                              {venta.anulada_por_nombre ? ` (${venta.anulada_por_nombre})` : ''}
                            </p>
                          )}
                          {venta.cajero_nombre && <p className="break-all text-min text-slate-700">Cobró {venta.cajero_nombre}</p>}
                        </div>
                        <p className={`whitespace-nowrap text-nombre font-extrabold ${esAnulada ? 'text-slate-700 line-through' : dinero}`}>
                          {formatCOP(venta.total)}
                        </p>
                      </div>

                      {puedeRegistrarVentaRapida && !esAnulada && (
                        <div className="flex flex-wrap justify-between gap-4 sm:justify-end">
                          <button
                            type="button"
                            aria-expanded={cambiandoEsteMetodo}
                            onClick={() => setVentaCambiandoMetodoId(cambiandoEsteMetodo ? null : venta.id)}
                            className={cambiandoEsteMetodo ? botonElegido : botonSecundario}
                          >
                            Cambiar pago
                          </button>
                          <button type="button" onClick={() => abrirModalAnularVentaRapida(venta)} className={botonPeligro}>
                            ✕ Anular
                          </button>
                        </div>
                      )}

                      {cambiandoEsteMetodo && !esAnulada && (
                        <fieldset className="rounded-xl bg-slate-100 p-3">
                          <legend className="sr-only">¿Cómo pagó?</legend>
                          <p aria-hidden="true" className="mb-2 text-cuerpo font-bold">¿Cómo pagó?</p>
                          <div className="grid grid-cols-3 gap-2">
                            {METODOS_RAPIDOS.map((m) => (
                              <button key={m.id} type="button" aria-pressed={venta.metodo_pago === m.id} disabled={procesandoCambioMetodo} onClick={() => void handleCambiarMetodoPagoRapida(venta, m.id)} className={`${botonMetodo(m.id, venta.metodo_pago === m.id)} !flex-col !gap-0 !px-1`}>
                                <span aria-hidden="true">{venta.metodo_pago === m.id ? '✓' : iconoMetodo(m.id)}</span>
                                {m.texto}
                              </button>
                            ))}
                          </div>
                        </fieldset>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {/* Celular: la venta queda como barra encima del menú de secciones */}
          {puedeRegistrarVentaRapida && carritoRapido.length > 0 && (
            <div className="fixed inset-x-0 bottom-[calc(66px+env(safe-area-inset-bottom))] z-30 border-t-2 border-slate-500 bg-white p-2 lg:hidden">
              <button type="button" onClick={() => setVentaAbierta(true)} className={botonPrincipal}>
                Cobrar {formatCOP(totalRapido)} · {unidadesRapidas} {unidadesRapidas === 1 ? 'producto' : 'productos'}
              </button>
            </div>
          )}

          {ventaAbierta && carritoRapido.length > 0 && (
            <Dialogo
              titulo="Venta rápida"
              bloqueado={guardandoVentaRapida}
              onCerrar={() => setVentaAbierta(false)}
              pie={
                <>
                  {feedbackVentaRapida?.tipo === 'error' && <p role="alert" className={avisoError}>{feedbackVentaRapida.texto}</p>}
                  {cajaAbierta === false && <p className={avisoAtencion}>⚠ La caja está cerrada.</p>}
                  {totalVenta}
                  <button type="submit" form="venta-rapida-celular" disabled={cobroDeshabilitado} className={botonPrincipal}>
                    {textoCobrarRapido}
                  </button>
                </>
              }
            >
              <form id="venta-rapida-celular" onSubmit={handleRegistrarVentaRapida} className="flex flex-col gap-4">
                <ul className="divide-y divide-slate-300 border-b border-slate-300">{lineasVenta}</ul>
                {medios}
                {notaDeVenta}
                <div className="flex justify-end">{botonVaciar}</div>
              </form>
            </Dialogo>
          )}
        </div>
      )}

      {modalMesaOpen && isAdmin && (
        <Dialogo
          titulo={mesaEditando ? `Editar mesa ${nombreMesa(mesaEditando.numero)}` : 'Nueva mesa'}
          bloqueado={guardandoMesa}
          onCerrar={() => setModalMesaOpen(false)}
          pie={
            <>
              {feedbackMesaAdmin?.tipo === 'error' && <p role="alert" className={avisoError}>{feedbackMesaAdmin.texto}</p>}
              <button type="submit" form="form-mesa" disabled={guardandoMesa} className={botonPrincipal}>
                {guardandoMesa ? 'Guardando...' : mesaEditando ? 'Guardar mesa' : 'Crear mesa'}
              </button>
            </>
          }
        >
          <form id="form-mesa" onSubmit={handleGuardarMesaAdmin} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-cuerpo font-bold">
              Número o nombre
              <input type="text" required value={formMesaNumero} onChange={(e) => setFormMesaNumero(e.target.value)} className={campo} />
            </label>

            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-cuerpo font-bold">
                Zona
                <input type="text" required value={formMesaZona} onChange={(e) => setFormMesaZona(e.target.value)} className={campo} />
              </label>
              <div className="flex flex-wrap gap-2">
                {ZONAS_SUGERIDAS.map((z) => (
                  <button key={z} type="button" aria-pressed={formMesaZona === z} onClick={() => setFormMesaZona(z)} className={botonOpcion(formMesaZona === z)}>
                    {z}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-cuerpo font-bold">
                Puestos
                <input type="number" inputMode="numeric" min="1" max="100" required value={formMesaCapacidad} onChange={(e) => setFormMesaCapacidad(e.target.value)} className={campo} />
              </label>
              <div className="grid grid-cols-5 gap-2">
                {[2, 4, 6, 8, 10].map((cap) => (
                  <button key={cap} type="button" aria-pressed={Number(formMesaCapacidad) === cap} onClick={() => setFormMesaCapacidad(String(cap))} className={`${botonOpcion(Number(formMesaCapacidad) === cap)} !px-1`}>
                    {cap}
                  </button>
                ))}
              </div>
            </div>

            {mesaEditando && (
              <div className="flex flex-col gap-2">
                <button type="button" aria-pressed={formMesaActiva} disabled={mesaEditando.estado === 'ocupada'} onClick={() => setFormMesaActiva(!formMesaActiva)} className={botonOpcion(formMesaActiva)}>
                  {formMesaActiva ? '✓ Se ve en las mesas' : 'Desactivada'}
                </button>
                {mesaEditando.estado === 'ocupada' && <p className={avisoAtencion}>Está ocupada: no se puede desactivar.</p>}
              </div>
            )}
          </form>
        </Dialogo>
      )}

      {modalAnularVentaOpen && ventaAAnular && (
        <Dialogo
          peligro
          titulo="¿Anular esta venta?"
          bloqueado={anulandoVentaRapida}
          onCerrar={() => setModalAnularVentaOpen(false)}
          pie={
            <>
              {errorAnularVenta && <p role="alert" className={avisoError}>{errorAnularVenta}</p>}
              <button type="button" onClick={() => setModalAnularVentaOpen(false)} disabled={anulandoVentaRapida} className={botonSecundario}>
                No, volver
              </button>
              <button type="submit" form="form-anular-venta" disabled={anulandoVentaRapida} className={botonPeligroLleno}>
                {anulandoVentaRapida ? 'Anulando...' : `Sí, anular ${formatCOP(ventaAAnular.total)}`}
              </button>
            </>
          }
        >
          <div>
            <p className="text-center text-total font-extrabold text-red-800">{formatCOP(ventaAAnular.total)}</p>
            <p className="text-center text-cuerpo font-bold">{metodoRapido(ventaAAnular.metodo_pago).texto}</p>
            <p className="text-cuerpo">{(ventaAAnular.items || []).map((it) => `${it.cantidad} × ${it.nombre}`).join(', ')}</p>
          </div>
          <p className={avisoAtencion}>El dinero se descuenta de la caja y los insumos vuelven al inventario.</p>
          <form id="form-anular-venta" onSubmit={handleConfirmarAnularVentaRapida}>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-cuerpo font-bold">¿Por qué?</legend>
              {MOTIVOS_ANULACION_RAPIDA.map((m) => (
                <button key={m} type="button" aria-pressed={motivoAnularOpcion === m} onClick={() => setMotivoAnularOpcion(m)} className={botonOpcion(motivoAnularOpcion === m)}>
                  {motivoAnularOpcion === m ? '✓ ' : ''}
                  {m}
                </button>
              ))}
              {motivoAnularOpcion === 'Otro' && (
                <input type="text" required aria-label="Motivo" placeholder="Escribe el motivo" value={motivoAnularLibre} onChange={(e) => setMotivoAnularLibre(e.target.value)} className={campo} />
              )}
            </fieldset>
          </form>
        </Dialogo>
      )}
    </div>
  )
}

export default MapaMesas
