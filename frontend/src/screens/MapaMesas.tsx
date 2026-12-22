import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError } from '../lib/errors'
import { useMenu } from '../hooks/useMenu'
import { avisoAtencion, avisoError, botonOpcion, botonPrincipal, botonSecundario } from '../lib/estilos'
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
  const [carritoRapido, setCarritoRapido] = useState<ItemCarritoRapido[]>([])
  const [metodoPagoRapido, setMetodoPagoRapido] = useState<MetodoPagoRapido>('efectivo')
  const [efectivoRecibidoRapido, setEfectivoRecibidoRapido] = useState<string>('')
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
      setFeedbackMesaAdmin({ tipo: 'error', texto: 'El identificador de la mesa es obligatorio.' })
      return
    }
    if (isNaN(capacidad) || capacidad < 1 || capacidad > 100) {
      setFeedbackMesaAdmin({
        tipo: 'error',
        texto: 'La capacidad debe ser un número entre 1 y 100 personas.',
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
        texto: mesaEditando
          ? `✅ Mesa "${numero}" actualizada correctamente.`
          : `✅ Mesa "${numero}" (${zona}, ${capacidad} pax) creada con éxito.`,
      })
      await cargarMesas()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error al guardar la mesa')
      setFeedbackMesaAdmin({ tipo: 'error', texto: `❌ ${msg}` })
    } finally {
      setGuardandoMesa(false)
    }
  }

  const handleToggleActivaMesa = async (mesa: Mesa) => {
    if (!isAdmin) return
    if (mesa.activa !== false && mesa.estado === 'ocupada') {
      setFeedbackMesaAdmin({
        tipo: 'error',
        texto: `⚠️ No puedes desactivar la Mesa ${mesa.numero} mientras está ocupada.`,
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
        texto: `✅ Mesa "${mesa.numero}" ${nuevoEstadoActiva ? 'reactivada' : 'desactivada'}.`,
      })
      await cargarMesas()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cambiar el estado de la mesa')
      setFeedbackMesaAdmin({ tipo: 'error', texto: `❌ ${msg}` })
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

  const cambioVentaRapida = useMemo(() => {
    const recibido = Number(efectivoRecibidoRapido) || 0
    if (recibido <= 0) return 0
    return recibido - totalRapido
  }, [efectivoRecibidoRapido, totalRapido])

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
        texto: 'Solo el cajero o administrador puede registrar ventas rápidas.',
      })
      return
    }
    if (carritoRapido.length === 0) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'Selecciona al menos un producto para registrar la venta rápida.',
      })
      return
    }
    if (cajaAbierta === false || !turnoActivoId) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'No hay turno de caja abierto. Abre el turno en Control de Caja primero.',
      })
      return
    }
    if (!navigator.onLine) {
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: 'Se requiere conexión a internet para registrar el cobro en caja.',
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
      setEfectivoRecibidoRapido('')
      setFeedbackVentaRapida({
        tipo: 'success',
        texto: `✅ Venta rápida por ${formatCOP(montoCobrado)} (${metodoPagoRapido.toUpperCase()}) registrada sin comanda.`,
      })

      await cargarVentasRapidas(turnoActivoId)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error al registrar la venta rápida')
      setFeedbackVentaRapida({
        tipo: 'error',
        texto: `❌ ${msg}`,
      })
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
        texto: `✅ Método de pago de la venta rápida #${venta.id} actualizado a ${nuevoMetodo.toUpperCase()}.`,
      })
      await cargarVentasRapidas(turnoActivoId)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo cambiar el método de pago')
      setFeedbackVentaRapida({ tipo: 'error', texto: `❌ ${msg}` })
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
      setErrorAnularVenta('Indica un motivo válido de al menos 3 caracteres.')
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
        texto: `✅ Venta rápida #${ventaAAnular.id} anulada. Se devolvió el inventario y se descontó de caja.`,
      })
      setVentaAAnular(null)
      await cargarVentasRapidas(turnoActivoId)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo anular la venta rápida')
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
            className={botonSecundario}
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
      ) : (
        /* Venta rápida y edición de mesas conservan por ahora su diseño oscuro */
        <div className="rounded-2xl bg-slate-900 p-3 sm:p-4 text-slate-100 [color-scheme:dark] flex flex-col gap-4">
          {seccionActiva === 'admin-mesas' && isAdmin ? (
        /* ========================================================================= */
        /* APARTADO 3: ADMINISTRACIÓN DE MESAS (EXCLUSIVO ADMIN) */
        /* ========================================================================= */
        <div className="flex flex-col gap-6">
          {feedbackMesaAdmin && (
            <div
              role="alert"
              className={`p-4 rounded-2xl text-sm font-semibold flex items-center justify-between gap-3 shadow-lg animate-in fade-in ${
                feedbackMesaAdmin.tipo === 'success'
                  ? 'bg-emerald-950/80 border border-emerald-500 text-emerald-200'
                  : 'bg-rose-950/80 border border-rose-500 text-rose-200'
              }`}
            >
              <span>{feedbackMesaAdmin.texto}</span>
              <button
                type="button"
                onClick={() => setFeedbackMesaAdmin(null)}
                className="text-xs px-2.5 py-1 rounded-lg bg-black/40 hover:bg-black/60 text-white font-bold"
              >
                ✕
              </button>
            </div>
          )}

          {/* Barra superior de Gestión de Mesas */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800/70 p-4 rounded-2xl border border-slate-700">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setFiltroEstadoAdminMesas('todas')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  filtroEstadoAdminMesas === 'todas'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-700'
                }`}
              >
                Todas ({mesas.length})
              </button>
              <button
                type="button"
                onClick={() => setFiltroEstadoAdminMesas('activas')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  filtroEstadoAdminMesas === 'activas'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'bg-slate-900 text-emerald-400 hover:text-white border border-slate-700'
                }`}
              >
                Activas ({mesasActivas.length})
              </button>
              <button
                type="button"
                onClick={() => setFiltroEstadoAdminMesas('inactivas')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  filtroEstadoAdminMesas === 'inactivas'
                    ? 'bg-slate-700 text-white shadow'
                    : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-700'
                }`}
              >
                Desactivadas ({mesas.length - mesasActivas.length})
              </button>
            </div>

            <button
              type="button"
              onClick={abrirModalCrearMesa}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 active:scale-95 text-white text-xs sm:text-sm font-extrabold shadow-lg shadow-indigo-600/30 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <span>➕</span>
              <span>Nueva Mesa</span>
            </button>
          </div>

          {mesasAdminFiltradas.length === 0 ? (
            <div className="text-center py-16 px-4 rounded-3xl bg-slate-800/40 border border-slate-800">
              <span className="text-5xl">🪑</span>
              <h3 className="text-slate-200 font-bold text-lg mt-3">
                No hay mesas en este filtro
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Usa el botón &quot;Nueva Mesa&quot; para registrar las mesas del salón, terraza o barra.
              </p>
            </div>
          ) : (
            <div className="bg-slate-900 rounded-3xl border border-slate-800 shadow-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-800/80 border-b border-slate-700 text-[11px] font-black uppercase tracking-wider text-slate-400">
                      <th className="py-3.5 px-4">Mesa</th>
                      <th className="py-3.5 px-4">Zona</th>
                      <th className="py-3.5 px-4 text-center">Capacidad</th>
                      <th className="py-3.5 px-4 text-center">Ocupación</th>
                      <th className="py-3.5 px-4 text-center">Visibilidad</th>
                      <th className="py-3.5 px-4 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {mesasAdminFiltradas.map((m) => {
                      const estaActiva = m.activa !== false
                      const estaOcupada = m.estado === 'ocupada'
                      return (
                        <tr
                          key={m.id}
                          className={`hover:bg-slate-800/40 transition-colors ${
                            !estaActiva ? 'opacity-55 bg-slate-950/40' : ''
                          }`}
                        >
                          <td className="py-3.5 px-4 font-black text-white">
                            {String(m.numero).toLowerCase().startsWith('mesa')
                              ? m.numero
                              : `Mesa ${m.numero}`}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300">
                              {m.zona || 'Salón'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center font-bold text-slate-200">
                            👥 {m.capacidad} pax
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                                estaOcupada
                                  ? 'bg-rose-950 text-rose-300 border-rose-700/50'
                                  : 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                              }`}
                            >
                              {estaOcupada ? 'Ocupada' : 'Libre'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                                estaActiva
                                  ? 'bg-blue-950 text-blue-300 border-blue-700/50'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                              }`}
                            >
                              {estaActiva ? 'Activa en mapa' : 'Desactivada'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => abrirModalEditarMesa(m)}
                                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                              >
                                ✏️ Editar
                              </button>
                              <button
                                type="button"
                                disabled={estaActiva && estaOcupada}
                                title={
                                  estaActiva && estaOcupada
                                    ? 'No se puede desactivar mientras esté ocupada'
                                    : estaActiva
                                      ? 'Desactivar mesa'
                                      : 'Reactivar mesa'
                                }
                                onClick={() => void handleToggleActivaMesa(m)}
                                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-xs font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {estaActiva ? 'Desactivar' : 'Activar'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ========================================================================= */
        /* APARTADO 2: VENTA RÁPIDA (SIN MESA Y SIN COMANDA A COCINA) */
        /* ========================================================================= */
        <div className="flex flex-col gap-6">
          {feedbackVentaRapida && (
            <div
              role="alert"
              className={`p-4 rounded-2xl text-sm font-semibold flex items-center justify-between gap-3 shadow-lg animate-in fade-in ${
                feedbackVentaRapida.tipo === 'success'
                  ? 'bg-emerald-950/80 border border-emerald-500 text-emerald-200'
                  : 'bg-rose-950/80 border border-rose-500 text-rose-200'
              }`}
            >
              <span>{feedbackVentaRapida.texto}</span>
              <button
                type="button"
                onClick={() => setFeedbackVentaRapida(null)}
                className="text-xs px-2.5 py-1 rounded-lg bg-black/40 hover:bg-black/60 text-white font-bold"
              >
                ✕
              </button>
            </div>
          )}

          {/* Panel de Nueva Venta Rápida (exclusivo Cajero y Admin) */}
          {puedeRegistrarVentaRapida ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Columna izquierda: Catálogo rápido de productos */}
              <div className="lg:col-span-7 bg-slate-800/70 border border-slate-700 rounded-3xl p-4 sm:p-5 flex flex-col gap-4 shadow-xl">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                      <span>⚡</span>
                      <span>Seleccionar Productos</span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      Toca los productos para sumarlos. No ocupa mesa ni imprime comanda en cocina.
                    </p>
                  </div>
                </div>

                {/* Buscador rápido */}
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 text-sm">
                    🔍
                  </span>
                  <input
                    type="text"
                    value={busquedaRapida}
                    onChange={(e) => setBusquedaRapida(e.target.value)}
                    placeholder="Buscar bebida o producto (ej. Gaseosa, Agua, Jugo...)"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Filtro rápido de categorías */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setCategoriaRapidaId(null)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                      categoriaRapidaId === null
                        ? 'bg-emerald-600 text-white shadow'
                        : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-700'
                    }`}
                  >
                    Todos
                  </button>
                  {categorias.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoriaRapidaId(cat.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                        categoriaRapidaId === cat.id
                          ? 'bg-emerald-600 text-white shadow'
                          : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-700'
                      }`}
                    >
                      {cat.nombre}
                    </button>
                  ))}
                </div>

                {/* Grid compacto de productos */}
                {loadingMenu && productos.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 text-sm">
                    Cargando productos del menú...
                  </div>
                ) : productosFiltradosRapida.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 text-xs">
                    No se encontraron productos disponibles con ese filtro.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {productosFiltradosRapida.map((prod) => {
                      const enCarrito = carritoRapido.find((i) => i.producto_id === prod.id)
                      const recargoEnv = getRecargoEnvaseProducto(prod)
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => agregarAlCarritoRapido(prod.id)}
                          className={`relative p-3 rounded-2xl border text-left transition-all active:scale-95 flex flex-col justify-between min-h-[88px] cursor-pointer ${
                            enCarrito
                              ? 'bg-emerald-950/40 border-emerald-500 shadow-md'
                              : 'bg-slate-900/90 border-slate-700/80 hover:border-slate-500'
                          }`}
                        >
                          {enCarrito && (
                            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-black">
                              x{enCarrito.cantidad}
                            </span>
                          )}
                          <span className="font-bold text-slate-100 text-xs sm:text-sm pr-6 line-clamp-2">
                            {prod.nombre}
                          </span>
                          <div className="mt-2 flex items-baseline justify-between gap-1">
                            <span className="text-emerald-400 font-extrabold text-xs sm:text-sm font-mono">
                              {formatCOP(prod.precio)}
                            </span>
                            {recargoEnv > 0 && (
                              <span className="text-[10px] text-amber-300 font-semibold">
                                +🥡{formatCOP(recargoEnv)}
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Columna derecha: Resumen, Forma de Pago y Botón Cobrar */}
              <form
                onSubmit={handleRegistrarVentaRapida}
                className="lg:col-span-5 bg-slate-800/90 border border-slate-700 rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xl"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                    <h3 className="text-base font-black text-white flex items-center gap-2">
                      <span>🧾</span>
                      <span>Cobro Directo</span>
                    </h3>
                    {carritoRapido.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCarritoRapido([])}
                        className="text-xs text-rose-400 hover:text-rose-300 font-bold"
                      >
                        Vaciar
                      </button>
                    )}
                  </div>

                  {carritoRapido.length === 0 ? (
                    <div className="py-10 px-4 rounded-2xl bg-slate-900/60 border border-slate-800 text-center">
                      <span className="text-3xl block mb-2">🥤</span>
                      <p className="text-xs text-slate-400">
                        Toca los productos de la izquierda (ej. gaseosas, jugos o platos para llevar) para armar la venta rápida.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                      {carritoRapido.map((item) => {
                        const prod = productosMap.get(item.producto_id)
                        const nombre = prod?.nombre || `Producto #${item.producto_id}`
                        const precioBase = prod?.precio || 0
                        const recargoDisp = getRecargoEnvaseProducto(prod)
                        const recargoActivo = item.es_para_llevar ? recargoDisp : 0
                        const totalLinea = (precioBase + recargoActivo) * item.cantidad

                        return (
                          <div
                            key={item.producto_id}
                            className="p-2.5 rounded-xl bg-slate-900 border border-slate-700/80 flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="text-xs sm:text-sm font-bold text-white block truncate">
                                  {nombre}
                                </span>
                                <span className="text-[11px] text-slate-400 font-mono">
                                  {formatCOP(precioBase)} c/u
                                  {recargoActivo > 0 ? ` + envase ${formatCOP(recargoActivo)}` : ''} ={' '}
                                  <strong className="text-emerald-400">{formatCOP(totalLinea)}</strong>
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => restarDelCarritoRapido(item.producto_id)}
                                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-black text-sm"
                                >
                                  –
                                </button>
                                <span className="w-6 text-center font-black text-white text-xs">
                                  {item.cantidad}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => agregarAlCarritoRapido(item.producto_id)}
                                  className="w-8 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm"
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            {recargoDisp > 0 && (
                              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                                <span className="text-[11px] text-slate-400">
                                  Envase ({prod?.envases?.nombre || 'Para llevar'}):
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggleEnvaseCarritoRapido(item.producto_id)}
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-all ${
                                    item.es_para_llevar
                                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                                      : 'bg-slate-800 text-slate-400 border-slate-700'
                                  }`}
                                >
                                  {item.es_para_llevar
                                    ? `🥡 Con envase (+${formatCOP(recargoDisp)})`
                                    : 'Sin envase ($0)'}
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* Forma de Pago */}
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-300 mb-1.5">
                      Forma de Pago *
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setMetodoPagoRapido('efectivo')}
                        className={`py-2.5 px-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                          metodoPagoRapido === 'efectivo'
                            ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                            : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                        }`}
                      >
                        💵 Efectivo
                      </button>
                      <button
                        type="button"
                        onClick={() => setMetodoPagoRapido('nequi')}
                        className={`py-2.5 px-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                          metodoPagoRapido === 'nequi'
                            ? 'bg-purple-600 text-white border-purple-400 shadow-md'
                            : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                        }`}
                      >
                        📱 Nequi
                      </button>
                      <button
                        type="button"
                        onClick={() => setMetodoPagoRapido('datafono')}
                        className={`py-2.5 px-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                          metodoPagoRapido === 'datafono'
                            ? 'bg-blue-600 text-white border-blue-400 shadow-md'
                            : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                        }`}
                      >
                        💳 Datáfono
                      </button>
                    </div>
                  </div>

                  {metodoPagoRapido === 'efectivo' && totalRapido > 0 && (
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-700/80 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-400">
                          Efectivo recibido (opcional):
                        </span>
                        <input
                          type="number"
                          step="100"
                          min="0"
                          value={efectivoRecibidoRapido}
                          onChange={(e) => setEfectivoRecibidoRapido(e.target.value)}
                          placeholder={String(totalRapido)}
                          className="w-32 px-2.5 py-1 bg-slate-800 border border-slate-700 rounded-lg text-right text-xs font-mono font-bold text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                      {Number(efectivoRecibidoRapido) >= totalRapido && (
                        <div className="flex justify-between text-xs font-bold text-emerald-400 pt-1 border-t border-slate-800">
                          <span>Cambio a devolver:</span>
                          <span className="font-mono">{formatCOP(cambioVentaRapida)}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <input
                      type="text"
                      value={notaRapida}
                      onChange={(e) => setNotaRapida(e.target.value)}
                      placeholder="Nota opcional (ej. Para llevar en bolsa, cliente mostrador...)"
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Totales y Botón de Cobro */}
                <div className="pt-3 border-t border-slate-700 space-y-3">
                  {envasesRapido > 0 && (
                    <div className="text-xs space-y-1 text-slate-300">
                      <div className="flex justify-between">
                        <span>Productos:</span>
                        <span className="font-mono">{formatCOP(subtotalRapido)}</span>
                      </div>
                      <div className="flex justify-between text-amber-300 font-bold">
                        <span>🥡 Envases para llevar:</span>
                        <span className="font-mono">+{formatCOP(envasesRapido)}</span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-bold text-slate-300">Total a cobrar:</span>
                    <span className="text-2xl font-black text-emerald-400 font-mono">
                      {formatCOP(totalRapido)}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      guardandoVentaRapida ||
                      carritoRapido.length === 0 ||
                      cajaAbierta === false
                    }
                    className="w-full min-h-[50px] py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.98] text-white font-black text-sm shadow-lg shadow-emerald-950/50 transition-all disabled:bg-slate-700 disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
                  >
                    {guardandoVentaRapida ? (
                      <span>Registrando venta...</span>
                    ) : (
                      <span>⚡ Registrar Venta Rápida ({formatCOP(totalRapido)})</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700 text-xs sm:text-sm text-slate-300 flex items-center gap-3">
              <span className="text-xl">ℹ️</span>
              <span>
                El registro y cobro de <strong>Ventas Rápidas</strong> lo realiza el <strong>Cajero</strong> o <strong>Administrador</strong>. Abajo puedes consultar las ventas rápidas registradas en el turno actual.
              </span>
            </div>
          )}

          {/* LISTA DE VENTAS RÁPIDAS DEL TURNO ACTIVO (CON CORRECCIÓN, ANULACIÓN Y EXPORTACIÓN CSV) */}
          <div className="bg-slate-800/70 border border-slate-700 rounded-3xl overflow-hidden shadow-xl">
            <div className="p-4 sm:p-5 border-b border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <span>📋</span>
                  <span>Lista de Ventas Rápidas del Turno</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-950 border border-emerald-600/40 text-emerald-300 text-xs font-bold">
                  {ventasRapidasValidas.length} activa{ventasRapidasValidas.length !== 1 ? 's' : ''}
                </span>
                {ventasRapidas.length > ventasRapidasValidas.length && (
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-950 border border-rose-600/40 text-rose-300 text-xs font-bold">
                    {ventasRapidas.length - ventasRapidasValidas.length} anulada
                    {ventasRapidas.length - ventasRapidasValidas.length !== 1 ? 's' : ''}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-xs text-slate-400">
                  Total válido:{' '}
                  <strong className="text-emerald-400 font-mono text-sm">
                    {formatCOP(totalAcumuladoVentasRapidas)}
                  </strong>
                </span>

                {ventasRapidas.length > 0 && puedeRegistrarVentaRapida && (
                  <button
                    type="button"
                    onClick={handleExportarVentasRapidasCsv}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>📥</span>
                    <span>Exportar CSV / Excel</span>
                  </button>
                )}
              </div>
            </div>

            {loadingVentasRapidas ? (
              <div className="py-12 text-center text-slate-400 text-sm">
                Cargando ventas rápidas del turno...
              </div>
            ) : !turnoActivoId ? (
              <div className="py-12 text-center text-slate-400 px-4">
                <span className="text-3xl block mb-2">🔒</span>
                <p className="text-sm font-semibold text-slate-300">
                  No hay un turno de caja abierto actualmente
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Al abrir el turno en Control de Caja, aquí aparecerán todas las ventas rápidas del día.
                </p>
              </div>
            ) : ventasRapidas.length === 0 ? (
              <div className="py-12 text-center text-slate-400 px-4">
                <span className="text-3xl block mb-2">⚡</span>
                <p className="text-sm font-semibold text-slate-300">
                  Aún no hay ventas rápidas en este turno
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Las ventas directas sin mesa (como gaseosas para llevar) aparecerán listadas aquí.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-700/60">
                {ventasRapidas.map((venta) => {
                  const esAnulada = Boolean(venta.anulada)
                  const cambiandoEsteMetodo = ventaCambiandoMetodoId === venta.id

                  const badgeMetodo =
                    venta.metodo_pago === 'nequi'
                      ? 'bg-purple-950 text-purple-300 border-purple-700/50'
                      : venta.metodo_pago === 'datafono'
                        ? 'bg-blue-950 text-blue-300 border-blue-700/50'
                        : 'bg-emerald-950 text-emerald-300 border-emerald-700/50'

                  const labelMetodo =
                    venta.metodo_pago === 'nequi'
                      ? '📱 Nequi'
                      : venta.metodo_pago === 'datafono'
                        ? '💳 Datáfono'
                        : '💵 Efectivo'

                  return (
                    <div
                      key={venta.id}
                      className={`p-4 sm:px-5 transition-colors flex flex-col gap-2.5 ${
                        esAnulada
                          ? 'bg-rose-950/15 opacity-75'
                          : 'hover:bg-slate-700/25'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">
                              #{venta.id}
                            </span>
                            <span className="text-xs text-slate-400 font-semibold">
                              🕒 {formatHora(venta.created_at)}
                            </span>
                            <span
                              className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full border ${badgeMetodo}`}
                            >
                              {labelMetodo}
                            </span>
                            {esAnulada && (
                              <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-600/60">
                                🚫 ANULADA
                              </span>
                            )}
                            {venta.cajero_nombre && (
                              <span className="text-[11px] text-slate-500">
                                por {venta.cajero_nombre}
                              </span>
                            )}
                          </div>

                          {venta.items && venta.items.length > 0 ? (
                            <div className="text-sm text-slate-200 font-semibold flex items-center gap-2 flex-wrap pt-0.5">
                              {venta.items.map((it, idx) => (
                                <span
                                  key={idx}
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-900/80 border border-slate-700/80 text-xs ${
                                    esAnulada ? 'line-through text-slate-400' : ''
                                  }`}
                                >
                                  <strong className="text-white">{it.cantidad}x</strong>
                                  <span>{it.nombre}</span>
                                  {it.recargo_envase > 0 && (
                                    <span className="text-amber-300 font-bold">
                                      (+🥡{formatCOP(it.recargo_envase)})
                                    </span>
                                  )}
                                </span>
                              ))}
                            </div>
                          ) : null}

                          {venta.nota && (
                            <p className="text-xs text-slate-400 italic">* {venta.nota}</p>
                          )}

                          {esAnulada && venta.motivo_anulacion && (
                            <p className="text-xs text-rose-300 font-semibold">
                              Motivo anulación: {venta.motivo_anulacion}
                              {venta.anulada_por_nombre
                                ? ` (por ${venta.anulada_por_nombre})`
                                : ''}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right">
                            <span
                              className={`text-lg font-black font-mono block ${
                                esAnulada
                                  ? 'text-rose-400/80 line-through'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {formatCOP(venta.total)}
                            </span>
                            {venta.total_envases > 0 && !esAnulada && (
                              <span className="text-[11px] text-amber-300 font-semibold block">
                                Incluye {formatCOP(venta.total_envases)} envases
                              </span>
                            )}
                          </div>

                          {/* Acciones de corrección y anulación para Cajero / Admin */}
                          {puedeRegistrarVentaRapida && !esAnulada && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setVentaCambiandoMetodoId(
                                    cambiandoEsteMetodo ? null : venta.id
                                  )
                                }
                                title="Corregir método de pago"
                                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                              >
                                🔄 Pago
                              </button>
                              <button
                                type="button"
                                onClick={() => abrirModalAnularVentaRapida(venta)}
                                title="Anular venta rápida y devolver inventario"
                                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-rose-950/70 text-slate-300 hover:text-rose-300 border border-slate-700 hover:border-rose-700/60 text-xs font-bold transition-all cursor-pointer"
                              >
                                🗑️ Anular
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Selector inline para corregir método de pago sin anular */}
                      {cambiandoEsteMetodo && !esAnulada && (
                        <div className="p-2.5 rounded-xl bg-slate-900 border border-sky-500/40 flex items-center justify-between gap-2 flex-wrap animate-in fade-in">
                          <span className="text-xs font-bold text-sky-200">
                            Cambiar método de pago de la venta #{venta.id}:
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {(['efectivo', 'nequi', 'datafono'] as MetodoPagoRapido[]).map(
                              (met) => (
                                <button
                                  key={met}
                                  type="button"
                                  disabled={procesandoCambioMetodo}
                                  onClick={() =>
                                    void handleCambiarMetodoPagoRapida(venta, met)
                                  }
                                  className={`px-3 py-1 rounded-lg text-xs font-extrabold border transition-all cursor-pointer ${
                                    venta.metodo_pago === met
                                      ? 'bg-sky-600 text-white border-sky-400'
                                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                                  }`}
                                >
                                  {met === 'efectivo'
                                    ? '💵 Efectivo'
                                    : met === 'nequi'
                                      ? '📱 Nequi'
                                      : '💳 Datáfono'}
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => setVentaCambiandoMetodoId(null)}
                              className="px-2 py-1 text-xs text-slate-400 hover:text-white font-bold"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREAR / EDITAR MESA (SOLO ADMIN) */}
      {/* ========================================================================= */}
      {modalMesaOpen && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-md w-full p-6 shadow-2xl text-slate-100 flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <span>🪑</span>
                <span>{mesaEditando ? `Editar Mesa ${mesaEditando.numero}` : 'Nueva Mesa'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setModalMesaOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleGuardarMesaAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Número o Nombre de Mesa *
                </label>
                <input
                  type="text"
                  required
                  value={formMesaNumero}
                  onChange={(e) => setFormMesaNumero(e.target.value)}
                  placeholder="Ej: 1, 2, Terraza 1, Barra A..."
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Zona / Ubicación *
                </label>
                <input
                  type="text"
                  required
                  value={formMesaZona}
                  onChange={(e) => setFormMesaZona(e.target.value)}
                  placeholder="Salón, Terraza, Barra..."
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  {ZONAS_SUGERIDAS.map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setFormMesaZona(z)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                        formMesaZona === z
                          ? 'bg-indigo-600 text-white border-indigo-400'
                          : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                    >
                      {z}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Capacidad (Personas) *
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  required
                  value={formMesaCapacidad}
                  onChange={(e) => setFormMesaCapacidad(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex items-center gap-1.5 mt-2">
                  {[2, 4, 6, 8, 10].map((cap) => (
                    <button
                      key={cap}
                      type="button"
                      onClick={() => setFormMesaCapacidad(String(cap))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all ${
                        Number(formMesaCapacidad) === cap
                          ? 'bg-indigo-600 text-white border-indigo-400'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      {cap} pax
                    </button>
                  ))}
                </div>
              </div>

              {mesaEditando && (
                <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-white block">Mesa activa en el mapa</span>
                    <span className="text-[11px] text-slate-400">
                      {mesaEditando.estado === 'ocupada'
                        ? 'Ocupada actualmente (no se puede desactivar)'
                        : 'Si se desactiva, no aparecerá para nuevos pedidos'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={mesaEditando.estado === 'ocupada'}
                    onClick={() => setFormMesaActiva(!formMesaActiva)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all disabled:opacity-40 ${
                      formMesaActiva ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {formMesaActiva ? 'Activa' : 'Desactivada'}
                  </button>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalMesaOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoMesa}
                  className="min-h-[44px] px-6 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-extrabold shadow-lg disabled:opacity-50"
                >
                  {guardandoMesa ? 'Guardando...' : mesaEditando ? 'Guardar Cambios' : 'Crear Mesa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ANULAR VENTA RÁPIDA */}
      {/* ========================================================================= */}
      {modalAnularVentaOpen && ventaAAnular && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-slate-900 border-2 border-rose-500/60 rounded-3xl max-w-md w-full p-6 shadow-2xl text-slate-100 flex flex-col gap-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-lg font-black text-rose-300 flex items-center gap-2">
                <span>🗑️</span>
                <span>Anular Venta Rápida #{ventaAAnular.id}</span>
              </h3>
              <button
                type="button"
                onClick={() => setModalAnularVentaOpen(false)}
                disabled={anulandoVentaRapida}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Monto a revertir en caja:</span>
                <strong className="text-rose-300 font-mono text-sm">
                  {formatCOP(ventaAAnular.total)} ({ventaAAnular.metodo_pago.toUpperCase()})
                </strong>
              </div>
              <p className="text-slate-300">
                {(ventaAAnular.items || [])
                  .map((it) => `${it.cantidad}x ${it.nombre}`)
                  .join(', ')}
              </p>
            </div>

            {errorAnularVenta && (
              <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-500 text-rose-200 text-xs font-semibold">
                ⚠️ {errorAnularVenta}
              </div>
            )}

            <form onSubmit={handleConfirmarAnularVentaRapida} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Motivo de anulación *
                </label>
                <select
                  value={motivoAnularOpcion}
                  onChange={(e) => setMotivoAnularOpcion(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white font-semibold focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  {MOTIVOS_ANULACION_RAPIDA.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {motivoAnularOpcion === 'Otro' && (
                <div>
                  <input
                    type="text"
                    required
                    value={motivoAnularLibre}
                    onChange={(e) => setMotivoAnularLibre(e.target.value)}
                    placeholder="Escribe el motivo detallado..."
                    className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              )}

              <p className="text-[11px] text-slate-400">
                Se devolverán automáticamente los insumos de receta al inventario y se descontará el ingreso del turno de caja actual.
              </p>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalAnularVentaOpen(false)}
                  disabled={anulandoVentaRapida}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={anulandoVentaRapida}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-extrabold shadow-lg disabled:opacity-50"
                >
                  {anulandoVentaRapida ? 'Anulando...' : 'Confirmar Anulación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default MapaMesas
