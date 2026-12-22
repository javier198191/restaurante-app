import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError } from '../lib/errors'
import CuentasSeparadas, { type Subcuenta } from '../components/mesa/CuentasSeparadas'
import Dialogo from '../components/ui/Dialogo'
import {
  avisoAtencion, avisoError, avisoOk, botonElegido, botonOpcion, botonPeligro, botonPeligroLleno,
  botonPrincipal, botonSecundario, campo, panel,
  botonMetodo, cantidadPlato, dinero, iconoMetodo, marcaNota, marcaParaLlevar,
} from '../lib/estilos'

export interface ResumenMesaProps {
  mesaId?: number | string
  mesaNumero?: string | number
  onVolver?: () => void
  onCobroExitoso?: () => void
  onAgregarProductos?: (mesaId?: number) => void
  onNavigate?: (view: string, mesaId?: number) => void
}

interface ItemDetalleResumen {
  id: number
  producto_id: number
  cantidad: number
  nota?: string | null
  nombre: string
  precio: number
  precio_base: number
  recargo_envase: number
  es_para_llevar: boolean
  envase_nombre?: string | null
  envase_sugerido_nombre?: string | null
  envase_sugerido_precio: number
  ronda_numero?: number
}

interface RawDetalleItemResumen {
  id: number
  producto_id: number
  cantidad: number
  nota?: string | null
  ronda_id?: number | null
  precio_unitario?: number | null
  precio_base?: number | null
  recargo_envase?: number | null
  es_para_llevar?: boolean | null
  envase_nombre?: string | null
  productos?: {
    id: number
    nombre: string
    precio: number
    envase_id?: number | null
    envases?: {
      id: number
      nombre: string
      precio_adicional: number
      activo?: boolean
    } | null
  } | null
}

interface PedidoActivoRaw {
  id: number
  mesa_id: number
  estado: string
  fecha_apertura?: string
  mesas?: {
    id: number
    numero: string | number
  } | null
  rondas?: Array<{
    id: number
    numero: number
    mesero_nombre?: string | null
    fecha?: string
    detalle_pedido?: RawDetalleItemResumen[] | null
  }> | null
  detalle_pedido?: RawDetalleItemResumen[] | null
}

type MetodoPagoSimple = 'efectivo' | 'nequi' | 'datafono'
type TipoCobro = MetodoPagoSimple | 'mixto'

interface FilaPagoMixto {
  id: string
  metodo: MetodoPagoSimple
  monto: string
}

interface PagoItem {
  metodo: MetodoPagoSimple
  monto: number
}

// Formato de moneda colombiana
const formatCOP = (valor: number | string | undefined | null): string => {
  const num = Number(valor) || 0
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(num)
}

export const ResumenMesa: React.FC<ResumenMesaProps> = ({
  mesaId: propMesaId,
  mesaNumero,
  onVolver,
  onCobroExitoso,
  onAgregarProductos,
  onNavigate,
}) => {
  const { role } = useAuth()

  // 1. Obtener mesaId de props o de la URL
  const mesaId = useMemo(() => {
    if (propMesaId !== undefined && propMesaId !== null) {
      return Number(propMesaId)
    }
    if (typeof window !== 'undefined') {
      const pathMatch = window.location.pathname.match(/\/mesa\/(\w+)/)
      if (pathMatch) return Number(pathMatch[1])

      const hashMatch = window.location.hash.match(/mesa\/(\w+)/)
      if (hashMatch) return Number(hashMatch[1])

      const urlParams = new URLSearchParams(window.location.search)
      const queryId = urlParams.get('mesa_id') || urlParams.get('id')
      if (queryId) return Number(queryId)
    }
    return 1
  }, [propMesaId])

  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [pedidoActivo, setPedidoActivo] = useState<PedidoActivoRaw | null>(null)

  // Cuentas separadas ya pagadas de esta mesa
  const [subcuentas, setSubcuentas] = useState<Subcuenta[]>([])
  const [separarOpen, setSepararOpen] = useState<boolean>(false)

  // 1. Manejo reactivo de propina: null = sugerida (10%)
  const [propinaManual, setPropinaManual] = useState<number | null>(null)

  // Estados del modal de cobro
  const [modalPagoOpen, setModalPagoOpen] = useState<boolean>(false)
  const [tipoCobro, setTipoCobro] = useState<TipoCobro>('efectivo')
  const [efectivoRecibido, setEfectivoRecibido] = useState<string>('')
  const [filasMixtas, setFilasMixtas] = useState<FilaPagoMixto[]>([
    { id: '1', metodo: 'efectivo', monto: '' },
    { id: '2', metodo: 'nequi', monto: '' },
  ])
  // Evita un doble cobro si se toca dos veces antes de que la pantalla responda
  const cobrandoRef = useRef(false)
  const [otroServicio, setOtroServicio] = useState(false)
  // Antes de pedir el motivo para liberar sin cobrar se muestra una advertencia
  const [riesgoAceptado, setRiesgoAceptado] = useState(false)
  const [procesandoCobro, setProcesandoCobro] = useState<boolean>(false)
  const [exitoModalData, setExitoModalData] = useState<{
    totalCobrado: number
    cambioADevolver: number
    metodo: string
  } | null>(null)

  // Estados para imprimir cuenta (Tarea 3)
  const [deshabilitarImprimirCuenta, setDeshabilitarImprimirCuenta] = useState<boolean>(false)
  const [cuentaMensaje, setCuentaMensaje] = useState<{
    tipo: 'success' | 'error'
    texto: string
  } | null>(null)

  // Estados para modal de liberar mesa (Tarea 3)
  const [modalLiberarOpen, setModalLiberarOpen] = useState<boolean>(false)
  const [opcionMotivo, setOpcionMotivo] = useState<string>('Cliente se fue sin pagar')
  const [motivoTextoLibre, setMotivoTextoLibre] = useState<string>('')
  const [liberandoMesa, setLiberandoMesa] = useState<boolean>(false)
  const [errorLiberar, setErrorLiberar] = useState<string | null>(null)

  // Rol permitido para liberar mesa: mesero, cajero y admin
  const puedeLiberar = role === 'mesero' || role === 'cajero' || role === 'admin' || !role

  // Rol permitido para anular productos del pedido: solo admin o cajero
  const puedeAnularItem = role === 'admin' || role === 'cajero'

  // Estados para Cambiar de Mesa (Tarea 3)
  const [modalMoverMesaOpen, setModalMoverMesaOpen] = useState<boolean>(false)
  const [mesasLibres, setMesasLibres] = useState<Array<{ id: number; numero: string | number }>>([])
  const [cargandoMesasLibres, setCargandoMesasLibres] = useState<boolean>(false)
  const [mesaDestinoId, setMesaDestinoId] = useState<number | null>(null)
  const [moviendoMesa, setMoviendoMesa] = useState<boolean>(false)
  const [errorMoverMesa, setErrorMoverMesa] = useState<string | null>(null)

  // Estados para Anular Ítem (Tarea 3)
  const [modalAnularItemOpen, setModalAnularItemOpen] = useState<boolean>(false)
  const [itemAAnular, setItemAAnular] = useState<ItemDetalleResumen | null>(null)
  const [motivoAnulacion, setMotivoAnulacion] = useState<string>('Error al digitar')
  const [motivoAnulacionTextoLibre, setMotivoAnulacionTextoLibre] = useState<string>('')
  const [anulandoItem, setAnulandoItem] = useState<boolean>(false)
  const [errorAnularItem, setErrorAnularItem] = useState<string | null>(null)

  // Estados para cambiar "Para llevar" por plato o todo el pedido
  const [procesandoParaLlevarId, setProcesandoParaLlevarId] = useState<number | 'all' | null>(null)
  const [itemSplitSelectorId, setItemSplitSelectorId] = useState<number | null>(null)

  // 2. Cargar el pedido activo de la mesa
  const cargarResumen = useCallback(async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true)
      setError(null)

      const queryExtendida = `
        id,
        mesa_id,
        estado,
        fecha_apertura,
        mesas (id, numero),
        rondas (
          id,
          numero,
          mesero_nombre,
          fecha,
          detalle_pedido (
            id,
            producto_id,
            cantidad,
            nota,
            precio_unitario,
            precio_base,
            recargo_envase,
            es_para_llevar,
            envase_nombre,
            productos (id, nombre, precio, envase_id, envases (id, nombre, precio_adicional, activo))
          )
        ),
        detalle_pedido (
          id,
          producto_id,
          cantidad,
          nota,
          ronda_id,
          precio_unitario,
          precio_base,
          recargo_envase,
          es_para_llevar,
          envase_nombre,
          productos (id, nombre, precio, envase_id, envases (id, nombre, precio_adicional, activo))
        )
      `

      const queryCompat = `
        id,
        mesa_id,
        estado,
        fecha_apertura,
        mesas (id, numero),
        rondas (
          id,
          numero,
          mesero_nombre,
          fecha,
          detalle_pedido (
            id,
            producto_id,
            cantidad,
            nota,
            precio_unitario,
            productos (id, nombre, precio)
          )
        ),
        detalle_pedido (
          id,
          producto_id,
          cantidad,
          nota,
          ronda_id,
          precio_unitario,
          productos (id, nombre, precio)
        )
      `

      let { data, error: err } = await supabase
        .from('pedidos')
        .select(queryExtendida)
        .eq('mesa_id', mesaId)
        .neq('estado', 'cerrado')
        .neq('estado', 'pagado')
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (err) {
        // Respaldo compatible si la migración 008 aún no se ha ejecutado
        const fallback = await supabase
          .from('pedidos')
          .select(queryCompat)
          .eq('mesa_id', mesaId)
          .neq('estado', 'cerrado')
          .neq('estado', 'pagado')
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle()

        data = fallback.data as typeof data
        err = fallback.error
      }

      if (err) {
        throw err
      }

      const pedido = (data as unknown as PedidoActivoRaw) || null
      let pagadas: Subcuenta[] = []
      if (pedido) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: subs, error: subsErr } = await (supabase as any)
          .from('subcuentas')
          .select('id, nombre, propina, total, pagos, subcuenta_items(detalle_id, cantidad)')
          .eq('pedido_id', pedido.id)
          .is('anulada_at', null)
          .order('id')
        // PGRST205: la migración 011 aún no está aplicada, así que no puede haber cuentas separadas
        if (subsErr && subsErr.code !== 'PGRST205') throw subsErr
        pagadas = subs ?? []
      }
      setPedidoActivo(pedido)
      setSubcuentas(pagadas)
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error al cargar resumen de la mesa')
      console.error('Error al cargar pedido activo:', msg)
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [mesaId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargarResumen()
  }, [cargarResumen])

  // 3. Consolidar items usando precio_unitario (o productos.precio si es null)
  const itemsConsolidados = useMemo<ItemDetalleResumen[]>(() => {
    if (!pedidoActivo) return []

    const items: ItemDetalleResumen[] = []
    const procesadosIds = new Set<number>()

    const buildItemResumen = (it: RawDetalleItemResumen, rondaNum: number): ItemDetalleResumen => {
      const precioCatalogo = Number(it.productos?.precio ?? 0)
      const precioEfectivo =
        it.precio_unitario !== null && it.precio_unitario !== undefined
          ? Number(it.precio_unitario)
          : precioCatalogo
      const esParaLlevar =
        Boolean(it.es_para_llevar) || Boolean(it.nota && /^\s*\[PARA LLEVAR\]/i.test(it.nota))
      const recargoGuardado = Number(it.recargo_envase ?? 0)
      const precioBase =
        it.precio_base !== null && it.precio_base !== undefined
          ? Number(it.precio_base)
          : Math.max(0, precioEfectivo - (esParaLlevar ? recargoGuardado : 0))

      const envaseSugerido =
        it.productos?.envases && it.productos.envases.activo !== false
          ? it.productos.envases
          : null

      return {
        id: it.id,
        producto_id: it.producto_id,
        cantidad: it.cantidad,
        nota: it.nota,
        nombre: it.productos?.nombre || `Producto #${it.producto_id}`,
        precio: precioEfectivo,
        precio_base: precioBase,
        recargo_envase: esParaLlevar ? recargoGuardado : 0,
        es_para_llevar: esParaLlevar,
        envase_nombre: it.envase_nombre || envaseSugerido?.nombre || null,
        envase_sugerido_nombre: envaseSugerido?.nombre || null,
        envase_sugerido_precio: Number(envaseSugerido?.precio_adicional ?? 0),
        ronda_numero: rondaNum,
      }
    }

    // Extraer desde rondas si existen
    if (pedidoActivo.rondas && pedidoActivo.rondas.length > 0) {
      for (const ronda of pedidoActivo.rondas) {
        if (ronda.detalle_pedido) {
          for (const it of ronda.detalle_pedido) {
            procesadosIds.add(it.id)
            items.push(buildItemResumen(it, ronda.numero))
          }
        }
      }
    }

    // Extraer items directos de detalle_pedido que no hayan estado en rondas
    if (pedidoActivo.detalle_pedido && pedidoActivo.detalle_pedido.length > 0) {
      for (const it of pedidoActivo.detalle_pedido) {
        if (!procesadosIds.has(it.id)) {
          items.push(buildItemResumen(it, 0))
        }
      }
    }

    return items
  }, [pedidoActivo])

  const yaPagado = subcuentas.reduce((acc, s) => acc + Number(s.total), 0)
  const faltaPorCobrar =
    itemsConsolidados.reduce((acc, it) => acc + it.cantidad * it.precio, 0) -
    subcuentas.reduce((acc, s) => acc + Number(s.total) - Number(s.propina), 0)

  // 4. Subtotal platos, Adicional envases, Propina y Total a pagar
  const subtotalPlatos = useMemo(() => {
    return itemsConsolidados.reduce((acc, it) => acc + it.cantidad * it.precio_base, 0)
  }, [itemsConsolidados])

  const totalEnvases = useMemo(() => {
    return itemsConsolidados.reduce(
      (acc, it) => acc + (it.es_para_llevar ? it.cantidad * it.recargo_envase : 0),
      0
    )
  }, [itemsConsolidados])

  const subtotal = useMemo(() => {
    return itemsConsolidados.reduce((acc, it) => acc + it.cantidad * it.precio, 0)
  }, [itemsConsolidados])

  const todosParaLlevar = useMemo(() => {
    return itemsConsolidados.length > 0 && itemsConsolidados.every((it) => it.es_para_llevar)
  }, [itemsConsolidados])

  // Handler: Cambiar "Para llevar" de un plato individual (o de N unidades si cantidad > 1)
  const handleCambiarParaLlevarItem = async (
    item: ItemDetalleResumen,
    nuevoEstado: boolean,
    cantidadAfectada?: number
  ) => {
    setProcesandoParaLlevarId(item.id)
    setItemSplitSelectorId(null)
    setError(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('actualizar_para_llevar_detalle', {
        p_detalle_id: item.id,
        p_es_para_llevar: nuevoEstado,
        p_cantidad_afectada: cantidadAfectada ?? item.cantidad,
      })

      if (rpcErr) {
        const msg = String(rpcErr.message || '')
        if (msg.includes('actualizar_para_llevar_detalle')) {
          setError(
            'Falta aplicar la migración SQL 008_para_llevar_y_venta_rapida.sql en Supabase para activar el cobro de envases en cuenta.'
          )
          return
        }
        throw rpcErr
      }

      await cargarResumen()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo actualizar la opción para llevar')
      setError(msg)
    } finally {
      setProcesandoParaLlevarId(null)
    }
  }

  // Handler: Marcar o desmarcar TODOS los platos de la cuenta como "Para llevar"
  const handleMarcarTodoParaLlevar = async (nuevoEstado: boolean) => {
    if (!pedidoActivo?.id) return
    setProcesandoParaLlevarId('all')
    setItemSplitSelectorId(null)
    setError(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('marcar_todo_pedido_para_llevar', {
        p_pedido_id: pedidoActivo.id,
        p_es_para_llevar: nuevoEstado,
      })

      if (rpcErr) {
        const msg = String(rpcErr.message || '')
        if (msg.includes('marcar_todo_pedido_para_llevar')) {
          setError(
            'Falta aplicar la migración SQL 008_para_llevar_y_venta_rapida.sql en Supabase para activar el cobro de envases en cuenta.'
          )
          return
        }
        throw rpcErr
      }

      await cargarResumen()
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'No se pudo actualizar todo el pedido')
      setError(msg)
    } finally {
      setProcesandoParaLlevarId(null)
    }
  }

  // Propina sugerida (10%) y efectiva (recalcula si subtotal cambia)
  const propinaSugerida = useMemo(() => {
    return Math.round(subtotal * 0.1)
  }, [subtotal])

  const propina = useMemo(() => {
    return propinaManual ?? propinaSugerida
  }, [propinaManual, propinaSugerida])

  // Validación: la propina no puede ser mayor al subtotal
  const propinaMayorAlSubtotal = useMemo(() => {
    return subtotal > 0 && propina > subtotal
  }, [subtotal, propina])

  const totalAPagar = useMemo(() => {
    return subtotal + propina
  }, [subtotal, propina])

  // Sanitizador del input de propina
  const handlePropinaInputChange = (valStr: string) => {
    if (valStr.trim() === '') {
      setPropinaManual(0)
      return
    }
    const valNum = Number(valStr)
    if (isNaN(valNum) || valNum <= 0) {
      setPropinaManual(0)
    } else {
      setPropinaManual(Math.round(valNum))
    }
  }

  // Navegar a tomar pedidos
  const handleAgregarProductos = () => {
    if (onAgregarProductos) {
      onAgregarProductos(mesaId)
    } else if (onNavigate) {
      onNavigate('tomar-pedido', mesaId)
    }
  }

  // Sanitizar número de mesa
  const numeroMesa = useMemo(() => {
    const raw = pedidoActivo?.mesas?.numero ?? mesaNumero ?? mesaId
    const str = String(raw).trim()
    return str.toLowerCase().startsWith('mesa') ? str.replace(/^mesa\s*/i, '').trim() : str
  }, [pedidoActivo?.mesas?.numero, mesaNumero, mesaId])

  // Abrir modal de cobro (usando totalAPagar)
  const handleAbrirModalPago = () => {
    setTipoCobro('efectivo')
    setEfectivoRecibido(totalAPagar > 0 ? String(totalAPagar) : '')
    setFilasMixtas([
      { id: '1', metodo: 'efectivo', monto: '' },
      { id: '2', metodo: 'nequi', monto: '' },
    ])
    setError(null)
    setModalPagoOpen(true)
  }

  // Cálculos para pago mixto (usando totalAPagar)
  const sumaMixta = useMemo(() => {
    return filasMixtas.reduce((acc, f) => acc + (Number(f.monto) || 0), 0)
  }, [filasMixtas])

  const diferenciaMixta = useMemo(() => {
    return totalAPagar - sumaMixta
  }, [totalAPagar, sumaMixta])

  // Cálculos para efectivo (usando totalAPagar)
  const recibidoNum = Number(efectivoRecibido) || 0
  const cambioEfectivo = recibidoNum - totalAPagar

  // Validación para habilitar el paso a confirmación
  const esValidoParaContinuar = useMemo(() => {
    if (totalAPagar <= 0 || propinaMayorAlSubtotal) return false
    if (tipoCobro === 'efectivo') {
      return recibidoNum >= totalAPagar
    }
    if (tipoCobro === 'nequi' || tipoCobro === 'datafono') {
      return true
    }
    if (tipoCobro === 'mixto') {
      if (filasMixtas.length < 2) return false
      const todosValidos = filasMixtas.every((f) => {
        const val = Number(f.monto)
        return !isNaN(val) && val > 0 && Number.isInteger(val)
      })
      return todosValidos && sumaMixta === totalAPagar
    }
    return false
  }, [totalAPagar, propinaMayorAlSubtotal, tipoCobro, recibidoNum, filasMixtas, sumaMixta])

  // Construir arreglo de pagos según la opción seleccionada
  const construirPagos = useCallback((): PagoItem[] => {
    if (tipoCobro === 'efectivo') {
      return [{ metodo: 'efectivo', monto: totalAPagar }]
    }
    if (tipoCobro === 'nequi') {
      return [{ metodo: 'nequi', monto: totalAPagar }]
    }
    if (tipoCobro === 'datafono') {
      return [{ metodo: 'datafono', monto: totalAPagar }]
    }
    if (tipoCobro === 'mixto') {
      return filasMixtas.map((f) => ({
        metodo: f.metodo,
        monto: Math.round(Number(f.monto)),
      }))
    }
    return []
  }, [tipoCobro, totalAPagar, filasMixtas])

  // Manejo de filas en pago mixto
  const handleAgregarFilaMixta = () => {
    setFilasMixtas((prev) => [
      ...prev,
      { id: String(Date.now()), metodo: 'datafono', monto: '' },
    ])
  }

  const handleEliminarFilaMixta = (id: string) => {
    if (filasMixtas.length <= 2) return
    setFilasMixtas((prev) => prev.filter((f) => f.id !== id))
  }

  const handleActualizarFilaMixta = (
    id: string,
    campo: 'metodo' | 'monto',
    valor: string
  ) => {
    setFilasMixtas((prev) =>
      prev.map((f) => (f.id === id ? { ...f, [campo]: valor } : f))
    )
  }

  // 6. Acción de Cobrar y Liberar Mesa (ANTI-DUPLICADOS + Validación de Red)
  const handleConfirmarCobroFinal = async () => {
    if (cobrandoRef.current || propinaMayorAlSubtotal) return

    // 7. El cobro necesita internet: NO meter en cola offline
    if (!navigator.onLine) {
      setError('No hay internet. Vuelve a cobrar cuando regrese la señal.')
      return
    }

    cobrandoRef.current = true
    setProcesandoCobro(true)
    setError(null)

    const pagosArray = construirPagos()
    // Asegurar propina como entero válido (nunca NaN, null ni undefined)
    const propinaEntera = Math.max(0, Math.round(Number(propina) || 0))

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('cerrar_mesa_y_cobrar', {
        p_mesa_id: Number(mesaId),
        p_pagos: pagosArray,
        p_propina: propinaEntera,
      })

      if (rpcErr) {
        console.error('Error RPC cerrar_mesa_y_cobrar:', rpcErr)
        const msg = rpcErr.message || ''

        // 6. Mapeo contextual de errores según especificación
        if (msg.includes('No hay turno de caja abierto')) {
          if (role === 'mesero') {
            setError('Pide al cajero que abra el turno de caja')
          } else {
            setError('Abre el turno en la sección Caja')
          }
        } else if (msg.includes('Los pagos suman')) {
          setError(msg)
          void cargarResumen()
        } else if (rpcErr.code === '42501' || msg.includes('42501')) {
          setError('Tu usuario no tiene permiso para cobrar')
        } else if (msg.includes('La mesa no tiene un pedido abierto')) {
          setError('La mesa no tiene un pedido abierto (probablemente ya se cobró).')
          void cargarResumen()
        } else {
          setError(msg || 'Error inesperado al cobrar la mesa')
        }

        setProcesandoCobro(false)
        return
      }

      // Éxito en el cobro
      const cambioCalculado = tipoCobro === 'efectivo' ? Math.max(0, cambioEfectivo) : 0
      setExitoModalData({
        totalCobrado: totalAPagar,
        cambioADevolver: cambioCalculado,
        metodo: tipoCobro,
      })

      setModalPagoOpen(false)
        void cargarResumen()
    } catch (err: unknown) {
      const errObj = err as { message?: string; code?: string }
      const msg = errObj?.message || 'Error al comunicarse con el servidor de cobro'
      if (msg.includes('No hay turno de caja abierto')) {
        if (role === 'mesero') {
          setError('Pide al cajero que abra el turno de caja')
        } else {
          setError('Abre el turno en la sección Caja')
        }
      } else if (msg.includes('Los pagos suman')) {
        setError(msg)
        void cargarResumen()
      } else if (errObj?.code === '42501' || msg.includes('42501')) {
        setError('Tu usuario no tiene permiso para cobrar')
      } else if (msg.includes('La mesa no tiene un pedido abierto')) {
        setError('La mesa no tiene un pedido abierto (probablemente ya se cobró).')
        void cargarResumen()
      } else {
        setError(msg)
      }
    } finally {
      cobrandoRef.current = false
      setProcesandoCobro(false)
    }
  }

  // Finalizar y regresar al mapa de mesas
  const handleFinalizarYSalir = () => {
    setExitoModalData(null)
    if (onCobroExitoso) {
      onCobroExitoso()
    } else if (onVolver) {
      onVolver()
    } else if (typeof window !== 'undefined') {
      window.location.href = '/mesas'
    }
  }

  // Tarea 3: Botón "Imprimir cuenta"
  const handleImprimirCuenta = async () => {
    if (!pedidoActivo?.id) return

    if (!navigator.onLine) {
      setCuentaMensaje({
        tipo: 'error',
        texto: 'Sin conexión: no se pudo enviar la cuenta',
      })
      return
    }

    setDeshabilitarImprimirCuenta(true)
    setCuentaMensaje(null)

    // Anti-doble-toque: deshabilitado 5 segundos tras el clic
    setTimeout(() => {
      setDeshabilitarImprimirCuenta(false)
    }, 5000)

    try {
      // Inserta { pedido_id } en solicitudes_cuenta sin pasar por cola offline
      const { error: insertErr } = await (
        supabase as unknown as {
          from: (table: string) => {
            insert: (values: Record<string, unknown>) => Promise<{ error: Error | null }>
          }
        }
      )
        .from('solicitudes_cuenta')
        .insert({
          pedido_id: pedidoActivo.id,
        })

      if (insertErr) {
        throw insertErr
      }

      setCuentaMensaje({
        tipo: 'success',
        texto: 'Cuenta enviada a la impresora de caja',
      })
    } catch (err: unknown) {
      if (!navigator.onLine) {
        setCuentaMensaje({
          tipo: 'error',
          texto: 'Sin conexión: no se pudo enviar la cuenta',
        })
      } else {
        const msg = mensajeDeError(err, 'Error al solicitar impresión de cuenta')
        setCuentaMensaje({
          tipo: 'error',
          texto: msg,
        })
      }
    }
  }

  // Tarea 3: Botón "Liberar mesa"
  const handleLiberarMesa = async () => {
    setErrorLiberar(null)
    setLiberandoMesa(true)

    let motivoFinal: string | null = null
    if (subtotal > 0) {
      motivoFinal = opcionMotivo === 'Otro' ? motivoTextoLibre.trim() : opcionMotivo
      if (!motivoFinal || motivoFinal.length < 3) {
        setErrorLiberar('El motivo debe tener al menos 3 caracteres.')
        setLiberandoMesa(false)
        return
      }
    }

    try {
      const { error: rpcErr } = await (
        supabase as unknown as {
          rpc: (
            name: string,
            params: Record<string, unknown>
          ) => Promise<{ error: { code?: string; message?: string } | null }>
        }
      ).rpc('liberar_mesa', {
        p_mesa_id: Number(mesaId),
        p_motivo: motivoFinal,
      })

      if (rpcErr) {
        const errObj = rpcErr as { code?: string; message?: string }
        if (errObj.code === '42501' || errObj.message?.includes('42501')) {
          setErrorLiberar('Tu usuario no tiene permiso para liberar mesas')
        } else {
          setErrorLiberar(errObj.message || 'Error al liberar la mesa')
        }
        return
      }

      // En éxito refresca las mesas y vuelve al mapa
      setModalLiberarOpen(false)
      if (onCobroExitoso) {
        onCobroExitoso()
      } else if (onVolver) {
        onVolver()
      } else if (onNavigate) {
        onNavigate('mesas')
      } else if (typeof window !== 'undefined') {
        window.location.href = '/mesas'
      }
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error desconocido al liberar la mesa')
      if (msg.includes('42501')) {
        setErrorLiberar('Tu usuario no tiene permiso para liberar mesas')
      } else {
        setErrorLiberar(msg)
      }
    } finally {
      setLiberandoMesa(false)
    }
  }

  // Tarea 3: Abrir modal y consultar mesas libres
  const handleAbrirMoverMesa = async () => {
    setErrorMoverMesa(null)
    setModalMoverMesaOpen(true)
    setCargandoMesasLibres(true)
    try {
      const { data, error: err } = await supabase
        .from('mesas')
        .select('id, numero, activa')
        .eq('estado', 'libre')
        .order('id', { ascending: true })

      if (err) throw err

      const libres =
        (data as Array<{ id: number; numero: string | number; activa?: boolean }>) || []
      // Filtrar la mesa actual y mesas desactivadas
      const libresFiltradas = libres.filter(
        (m) => Number(m.id) !== Number(mesaId) && m.activa !== false
      )
      setMesasLibres(libresFiltradas)
      if (libresFiltradas.length > 0) {
        setMesaDestinoId(libresFiltradas[0].id)
      } else {
        setMesaDestinoId(null)
      }
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error al consultar mesas libres')
      setErrorMoverMesa(msg)
    } finally {
      setCargandoMesasLibres(false)
    }
  }

  // Tarea 3: Confirmar cambio de mesa invocando cambiar_mesa_pedido
  const handleConfirmarMoverMesa = async () => {
    if (!pedidoActivo?.id) {
      setErrorMoverMesa('No hay un pedido activo para mover.')
      return
    }
    if (!mesaDestinoId) {
      setErrorMoverMesa('Debes seleccionar una mesa de destino.')
      return
    }

    setMoviendoMesa(true)
    setErrorMoverMesa(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('cambiar_mesa_pedido', {
        p_pedido_id: pedidoActivo.id,
        p_nueva_mesa_id: mesaDestinoId,
      })

      if (rpcErr) throw rpcErr

      setModalMoverMesaOpen(false)
      // En éxito, redirige al Mapa de Mesas
      if (onCobroExitoso) {
        onCobroExitoso()
      } else if (onVolver) {
        onVolver()
      } else if (onNavigate) {
        onNavigate('mapa')
      } else if (typeof window !== 'undefined') {
        window.location.href = '/mesas'
      }
    } catch (err: unknown) {
      console.error('Error al cambiar de mesa:', err)
      const msg = mensajeDeError(err, 'Error al transferir pedido a la nueva mesa')
      setErrorMoverMesa(msg)
    } finally {
      setMoviendoMesa(false)
    }
  }

  // Tarea 3: Iniciar anulación de ítem
  const handleIniciarAnularItem = (item: ItemDetalleResumen) => {
    setItemAAnular(item)
    setMotivoAnulacion('Error al digitar')
    setMotivoAnulacionTextoLibre('')
    setErrorAnularItem(null)
    setModalAnularItemOpen(true)
  }

  // Tarea 3: Confirmar anulación de ítem invocando anular_item_pedido
  const handleConfirmarAnularItem = async () => {
    if (!itemAAnular) return

    const motivoFinal =
      motivoAnulacion === 'Otro'
        ? motivoAnulacionTextoLibre.trim()
        : motivoAnulacion.trim()

    if (!motivoFinal || motivoFinal.length < 2) {
      setErrorAnularItem('Por favor indica un motivo válido para la anulación.')
      return
    }

    setAnulandoItem(true)
    setErrorAnularItem(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: rpcErr } = await (supabase.rpc as any)('anular_item_pedido', {
        p_detalle_id: itemAAnular.id,
        p_motivo: motivoFinal,
      })

      if (rpcErr) throw rpcErr

      setModalAnularItemOpen(false)
      setItemAAnular(null)
      // En éxito, refresca los datos de la mesa
      await cargarResumen()
    } catch (err: unknown) {
      console.error('Error al anular producto:', err)
      const msg = mensajeDeError(err, 'Error al anular el producto del pedido')
      setErrorAnularItem(msg)
    } finally {
      setAnulandoItem(false)
    }
  }

  const nombreMetodo: Record<string, string> = { efectivo: 'en efectivo', nequi: 'por Nequi', datafono: 'con datáfono', mixto: '' }
  const textoCobrar = `Cobrar ${formatCOP(totalAPagar)} ${nombreMetodo[tipoCobro] ?? ''}`.trim()
  const hayPagados = subcuentas.length > 0
  const hayCuenta = Boolean(pedidoActivo) && itemsConsolidados.length > 0

  const abrirLiberar = () => {
    setRiesgoAceptado(false)
    setOpcionMotivo('Cliente se fue sin pagar')
    setMotivoTextoLibre('')
    setErrorLiberar(null)
    setModalLiberarOpen(true)
  }

  // Pequeños y arriba: al desplazarse se alejan del botón Cobrar, que está abajo
  const accionesDeMesa = pedidoActivo && (
    <div className="flex flex-wrap items-center gap-4 border-b border-slate-300 pb-3">
      <button type="button" onClick={handleAbrirMoverMesa} disabled={procesandoCobro} className={`${botonSecundario} !px-3 !text-min`}>
        🔄 Mover mesa
      </button>
      {puedeLiberar && !hayPagados && (
        <button type="button" onClick={abrirLiberar} disabled={procesandoCobro || liberandoMesa} className={`${botonPeligro} !px-3 !text-min`}>
          {subtotal > 0 ? '⚠ Liberar sin cobrar' : 'Liberar mesa'}
        </button>
      )}
    </div>
  )

  return (
    <div className={`w-full max-w-6xl mx-auto px-3 sm:px-6 py-3 text-left flex flex-col gap-3 text-slate-900 ${hayCuenta ? 'pb-48 lg:pb-6' : ''}`}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={onVolver || (() => window.history.back())} className={botonSecundario}>
          ← Volver
        </button>
        <h1 className="flex-1 whitespace-nowrap text-nombre sm:text-titulo font-extrabold">Mesa {numeroMesa}</h1>
        <button type="button" onClick={() => void cargarResumen()} disabled={loading || procesandoCobro} className={botonSecundario}>
          Actualizar
        </button>
      </div>

      {error && !modalPagoOpen && (
        <div role="alert" className={`${avisoError} flex items-center justify-between gap-3`}>
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className={botonSecundario}>Cerrar</button>
        </div>
      )}

      {cuentaMensaje && (
        <div role="alert" className={`${cuentaMensaje.tipo === 'success' ? avisoOk : avisoError} flex items-center justify-between gap-3`}>
          <span>{cuentaMensaje.texto}</span>
          <button type="button" onClick={() => setCuentaMensaje(null)} className={botonSecundario}>Cerrar</button>
        </div>
      )}

      {!loading && accionesDeMesa}

      {loading ? (
        <p className="py-24 text-center text-nombre font-bold">Cargando la cuenta...</p>
      ) : !hayCuenta ? (
        <div className="mx-auto flex w-full max-w-md flex-col gap-3 py-10">
          <p className="text-center text-nombre font-bold">Esta mesa todavía no tiene platos.</p>
          <button type="button" onClick={handleAgregarProductos} className={botonPrincipal}>
            Agregar platos
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px] lg:items-start lg:gap-4">
          {/* La cuenta */}
          <div className="flex flex-col gap-3 min-w-0">
            <ul className={`${panel} divide-y divide-slate-300`}>
              {itemsConsolidados.map((item) => {
                const procesando = procesandoParaLlevarId === item.id || procesandoParaLlevarId === 'all'
                const abierto = itemSplitSelectorId === item.id
                return (
                  <li key={item.id} className="p-3 flex flex-col gap-2">
                    <div className="flex items-start gap-3">
                      <span className={cantidadPlato}>{item.cantidad}</span>
                      <div className="flex-1 min-w-0 flex flex-col items-start gap-1">
                        <p className="text-nombre font-bold break-words">{item.nombre}</p>
                        {item.nota && <p className={marcaNota}>{item.nota}</p>}
                        {item.es_para_llevar && (
                          <p className={marcaParaLlevar}>
                            🥡 Para llevar
                            {item.recargo_envase > 0 ? ` (envase ${formatCOP(item.recargo_envase)} c/u)` : ''}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className={`text-nombre font-bold whitespace-nowrap ${dinero}`}>{formatCOP(item.cantidad * item.precio)}</p>
                        <button
                          type="button"
                          aria-expanded={abierto}
                          aria-label={`Cambiar ${item.nombre}`}
                          onClick={() => setItemSplitSelectorId(abierto ? null : item.id)}
                          className={`${abierto ? botonElegido : botonSecundario} mt-1`}
                        >
                          {abierto ? 'Listo' : 'Cambiar'}
                        </button>
                      </div>
                    </div>

                    {abierto && (
                      <div className="flex flex-col gap-4 rounded-xl bg-slate-100 p-3">
                        {item.cantidad === 1 ? (
                          <button type="button" disabled={procesando || procesandoCobro} onClick={() => void handleCambiarParaLlevarItem(item, !item.es_para_llevar)} className={botonSecundario}>
                            {procesando ? 'Guardando...' : item.es_para_llevar ? 'Se come en la mesa' : 'Es para llevar'}
                          </button>
                        ) : (
                          <fieldset>
                            <legend className="mb-2 text-cuerpo font-bold">
                              {item.es_para_llevar ? '¿Cuántos se comen en la mesa?' : '¿Cuántos son para llevar?'}
                            </legend>
                            <div className="flex flex-wrap gap-2">
                              {Array.from({ length: item.cantidad }, (_, idx) => idx + 1).map((cant) => (
                                <button key={cant} type="button" disabled={procesando || procesandoCobro} onClick={() => void handleCambiarParaLlevarItem(item, !item.es_para_llevar, cant)} className={`${botonSecundario} !min-w-[56px]`}>
                                  {cant === item.cantidad ? `Los ${cant}` : cant}
                                </button>
                              ))}
                            </div>
                          </fieldset>
                        )}
                        {puedeAnularItem && (
                          <button type="button" onClick={() => handleIniciarAnularItem(item)} disabled={procesandoCobro || anulandoItem} className={botonPeligro}>
                            ✕ Anular este plato
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>

            <div className="grid sm:grid-cols-2 gap-2">
              <button type="button" onClick={handleAgregarProductos} disabled={procesandoCobro} className={botonElegido}>
                + Agregar platos
              </button>
              <button type="button" disabled={procesandoParaLlevarId !== null || procesandoCobro} onClick={() => void handleMarcarTodoParaLlevar(!todosParaLlevar)} className={botonSecundario}>
                {procesandoParaLlevarId === 'all' ? 'Guardando...' : todosParaLlevar ? '🍽️ Todo se come en la mesa' : '🥡 Todo para llevar'}
              </button>
            </div>
          </div>

          {/* El cobro: columna fija en el computador */}
          <div className="flex flex-col gap-3 lg:sticky lg:top-[84px]">
            {!hayPagados && (
              <fieldset className={`${panel} p-3`}>
                <legend className="sr-only">Servicio voluntario</legend>
                <p aria-hidden="true" className="mb-2 text-cuerpo font-bold">Servicio voluntario</p>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" aria-pressed={!otroServicio && propinaManual === null} onClick={() => { setOtroServicio(false); setPropinaManual(null) }} className={`${botonOpcion(!otroServicio && propinaManual === null)} !px-2`}>
                    10%
                  </button>
                  <button type="button" aria-pressed={!otroServicio && propinaManual === 0} onClick={() => { setOtroServicio(false); setPropinaManual(0) }} className={`${botonOpcion(!otroServicio && propinaManual === 0)} !px-2`}>
                    Sin servicio
                  </button>
                  <button type="button" aria-pressed={otroServicio} onClick={() => { setOtroServicio(true); setPropinaManual(propina) }} className={`${botonOpcion(otroServicio)} !px-2`}>
                    Otro valor
                  </button>
                </div>
                {otroServicio && (
                  <input type="number" inputMode="numeric" min="0" step="1" aria-label="Valor del servicio" value={propina || ''} onChange={(e) => handlePropinaInputChange(e.target.value)} className={`${campo} mt-2`} />
                )}
                {propinaMayorAlSubtotal && (
                  <p className={`${avisoAtencion} mt-2`}>El servicio no puede ser mayor que la cuenta ({formatCOP(subtotal)}).</p>
                )}
              </fieldset>
            )}

            <div className={`${panel} p-3 flex flex-col gap-1`}>
              {hayPagados ? (
                <>
                  <p className="flex justify-between text-cuerpo">
                    <span>{subcuentas.length === 1 ? 'Ya pagó 1 persona' : `Ya pagaron ${subcuentas.length} personas`}</span>
                    <span>{formatCOP(yaPagado)}</span>
                  </p>
                </>
              ) : (
                <>
                  <p className="flex justify-between text-cuerpo">
                    <span>Platos</span>
                    <span>{formatCOP(subtotalPlatos)}</span>
                  </p>
                  {totalEnvases > 0 && (
                    <p className="flex justify-between text-cuerpo">
                      <span>Envases</span>
                      <span>{formatCOP(totalEnvases)}</span>
                    </p>
                  )}
                  <p className="flex justify-between text-cuerpo">
                    <span>Servicio</span>
                    <span>{formatCOP(propina)}</span>
                  </p>
                </>
              )}
            </div>

            {/* En el celular queda fijo abajo, siempre a la mano */}
            <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 border-t-2 border-slate-500 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:rounded-2xl lg:border lg:border-slate-300">
              <p className="flex items-baseline justify-between gap-2">
                <span className="text-nombre font-bold">{hayPagados ? 'Falta en platos' : 'Total'}</span>
                <span className={`text-total font-extrabold ${dinero}`}>{formatCOP(hayPagados ? faltaPorCobrar : totalAPagar)}</span>
              </p>
              <button
                type="button"
                onClick={hayPagados ? () => setSepararOpen(true) : handleAbrirModalPago}
                disabled={procesandoCobro || (!hayPagados && (totalAPagar <= 0 || propinaMayorAlSubtotal))}
                className={botonPrincipal}
              >
                {hayPagados ? 'Cobrar lo que falta' : `Cobrar ${formatCOP(totalAPagar)}`}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {!hayPagados && (
                <button type="button" onClick={() => setSepararOpen(true)} disabled={procesandoCobro} className={botonSecundario}>
                  👥 Separar cuentas
                </button>
              )}
              <button type="button" onClick={handleImprimirCuenta} disabled={deshabilitarImprimirCuenta || procesandoCobro} className={`${botonSecundario} ${hayPagados ? 'col-span-2' : ''}`}>
                {deshabilitarImprimirCuenta ? '✓ Cuenta enviada' : '🖨️ Imprimir cuenta'}
              </button>
            </div>

          </div>
        </div>
      )}

      {separarOpen && pedidoActivo && (
        <CuentasSeparadas
          pedidoId={pedidoActivo.id}
          mesa={numeroMesa}
          items={itemsConsolidados}
          subcuentas={subcuentas}
          onCambio={() => cargarResumen(true)}
          onCerrar={() => setSepararOpen(false)}
          onMesaCerrada={(totalCobrado, metodo) => {
            setSepararOpen(false)
            setExitoModalData({ totalCobrado, cambioADevolver: 0, metodo })
            void cargarResumen()
          }}
        />
      )}

      {modalPagoOpen && (
        <Dialogo
          titulo={`Cobrar mesa ${numeroMesa}`}
          bloqueado={procesandoCobro}
          onCerrar={() => setModalPagoOpen(false)}
          pie={
            <>
              {error && <p role="alert" className={avisoError}>{error}</p>}
              <button type="button" onClick={() => void handleConfirmarCobroFinal()} disabled={procesandoCobro || !esValidoParaContinuar} className={botonPrincipal}>
                {procesandoCobro ? 'Cobrando...' : textoCobrar}
              </button>
            </>
          }
        >
          <p className="flex items-baseline justify-between gap-2">
            <span className="text-nombre font-bold">Total</span>
            <span className={`text-total font-extrabold ${dinero}`}>{formatCOP(totalAPagar)}</span>
          </p>

          <fieldset>
            <legend className="mb-2 text-cuerpo font-bold">¿Cómo paga?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['efectivo', 'Efectivo'],
                  ['nequi', 'Nequi'],
                  ['datafono', 'Datáfono'],
                  ['mixto', 'Varios medios'],
                ] as const
              ).map(([valor, texto]) => (
                <button key={valor} type="button" aria-pressed={tipoCobro === valor} onClick={() => setTipoCobro(valor)} className={`${botonMetodo(valor, tipoCobro === valor)} !min-h-[64px]`}>
                  <span aria-hidden="true">{tipoCobro === valor ? '✓' : iconoMetodo(valor)}</span>
                  {texto}
                </button>
              ))}
            </div>
          </fieldset>

          {tipoCobro === 'efectivo' && (
            <>
              <fieldset>
                <legend className="mb-2 text-cuerpo font-bold">¿Con cuánto paga?</legend>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={() => setEfectivoRecibido(String(totalAPagar))} className={`${botonOpcion(recibidoNum === totalAPagar)} !px-2`}>
                    Exacto
                  </button>
                  {[20000, 50000, 100000, 200000]
                    .filter((b) => b > totalAPagar)
                    .map((b) => (
                      <button key={b} type="button" onClick={() => setEfectivoRecibido(String(b))} className={`${botonOpcion(recibidoNum === b)} !px-2`}>
                        {formatCOP(b)}
                      </button>
                    ))}
                </div>
                <input type="number" inputMode="numeric" min="0" step="1" aria-label="Efectivo recibido" value={efectivoRecibido} onChange={(e) => setEfectivoRecibido(e.target.value)} className={`${campo} mt-2 !text-nombre font-bold`} />
              </fieldset>
              <p className={`flex items-baseline justify-between gap-2 ${cambioEfectivo >= 0 ? avisoOk : avisoError}`}>
                <span className="text-nombre">{cambioEfectivo >= 0 ? 'Cambio' : 'Faltan'}</span>
                <span className="text-total">{formatCOP(Math.abs(cambioEfectivo))}</span>
              </p>
            </>
          )}

          {tipoCobro === 'mixto' && (
            <div className="flex flex-col gap-2">
              {filasMixtas.map((fila, index) => (
                <div key={fila.id} className="flex gap-2">
                  <select aria-label={`Medio de pago ${index + 1}`} value={fila.metodo} onChange={(e) => handleActualizarFilaMixta(fila.id, 'metodo', e.target.value)} className={`${campo} !w-36 shrink-0`}>
                    <option value="efectivo">Efectivo</option>
                    <option value="nequi">Nequi</option>
                    <option value="datafono">Datáfono</option>
                  </select>
                  <input type="number" inputMode="numeric" min="1" step="1" aria-label={`Valor del pago ${index + 1}`} placeholder="Valor" value={fila.monto} onChange={(e) => handleActualizarFilaMixta(fila.id, 'monto', e.target.value)} className={campo} />
                  {filasMixtas.length > 2 && (
                    <button type="button" onClick={() => handleEliminarFilaMixta(fila.id)} className={`${botonSecundario} shrink-0`}>Quitar</button>
                  )}
                </div>
              ))}
              <button type="button" onClick={handleAgregarFilaMixta} className={botonSecundario}>+ Otro medio de pago</button>
              <p className={diferenciaMixta === 0 ? avisoOk : avisoAtencion}>
                {diferenciaMixta === 0
                  ? '✓ Los valores suman el total'
                  : diferenciaMixta > 0
                    ? `Falta ${formatCOP(diferenciaMixta)}`
                    : `Sobra ${formatCOP(-diferenciaMixta)}`}
              </p>
            </div>
          )}
        </Dialogo>
      )}

      {exitoModalData && (
        <Dialogo
          titulo="✓ Cobrado"
          onCerrar={handleFinalizarYSalir}
          pie={
            <button type="button" onClick={handleFinalizarYSalir} className={botonPrincipal}>
              Volver a las mesas
            </button>
          }
        >
          <p className="text-nombre">La mesa {numeroMesa} quedó libre.</p>
          <p className="flex justify-between text-nombre font-bold">
            <span>Pagó</span>
            <span>{formatCOP(exitoModalData.totalCobrado)}</span>
          </p>
          {exitoModalData.cambioADevolver > 0 && (
            <p className={`${avisoOk} flex items-baseline justify-between`}>
              <span className="text-nombre">Devuelve</span>
              <span className="text-total">{formatCOP(exitoModalData.cambioADevolver)}</span>
            </p>
          )}
        </Dialogo>
      )}

      {modalLiberarOpen && subtotal > 0 && !riesgoAceptado && (
        <Dialogo
          peligro
          titulo="⚠ ¡Cuidado! Vas a liberar sin cobrar"
          onCerrar={() => setModalLiberarOpen(false)}
          pie={
            <>
              <button type="button" onClick={() => setModalLiberarOpen(false)} className={`${botonElegido} w-full !min-h-[64px] !text-nombre`}>
                No, volver
              </button>
              <button type="button" onClick={() => setRiesgoAceptado(true)} className={botonPeligro}>
                Sí, quiero liberarla sin cobrar
              </button>
            </>
          }
        >
          <p className="text-nombre">La mesa {numeroMesa} debe:</p>
          <p className="text-center text-total font-extrabold text-red-800">{formatCOP(subtotal)}</p>
          <p className={avisoError}>Si la liberas, ese dinero NO entra a la caja. Queda registrado como no cobrado.</p>
          <p className="text-cuerpo">Para cobrar, toca "No, volver" y después "Cobrar".</p>
        </Dialogo>
      )}

      {modalLiberarOpen && (subtotal <= 0 || riesgoAceptado) && (
        <Dialogo
          peligro={subtotal > 0}
          titulo={subtotal > 0 ? `¿Liberar la mesa ${numeroMesa} sin cobrar?` : `¿Liberar la mesa ${numeroMesa}?`}
          bloqueado={liberandoMesa}
          onCerrar={() => setModalLiberarOpen(false)}
          pie={
            <>
              <button type="button" onClick={() => setModalLiberarOpen(false)} disabled={liberandoMesa} className={botonSecundario}>
                No, volver
              </button>
              <button
                type="button"
                onClick={() => void handleLiberarMesa()}
                disabled={liberandoMesa || (subtotal > 0 && opcionMotivo === 'Otro' && motivoTextoLibre.trim().length < 3)}
                className={botonPeligroLleno}
              >
                {liberandoMesa ? 'Liberando...' : subtotal > 0 ? 'Sí, liberar sin cobrar' : 'Sí, liberar'}
              </button>
            </>
          }
        >
          {errorLiberar && <p role="alert" className={avisoError}>{errorLiberar}</p>}
          {subtotal > 0 ? (
            <>
              <p className={avisoAtencion}>Quedan {formatCOP(subtotal)} sin cobrar.</p>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-cuerpo font-bold">¿Por qué?</legend>
                {['Cliente se fue sin pagar', 'Error al tomar el pedido', 'Cortesía autorizada', 'Otro'].map((opcion) => (
                  <button key={opcion} type="button" aria-pressed={opcionMotivo === opcion} onClick={() => setOpcionMotivo(opcion)} className={botonOpcion(opcionMotivo === opcion)}>
                    {opcionMotivo === opcion ? '✓ ' : ''}
                    {opcion}
                  </button>
                ))}
                {opcionMotivo === 'Otro' && (
                  <input type="text" aria-label="Motivo" placeholder="Escribe el motivo" value={motivoTextoLibre} onChange={(e) => setMotivoTextoLibre(e.target.value)} className={campo} />
                )}
              </fieldset>
            </>
          ) : (
            <p className="text-cuerpo">La mesa quedará libre de inmediato.</p>
          )}
        </Dialogo>
      )}

      {modalMoverMesaOpen && (
        <Dialogo
          titulo={`Mover la mesa ${numeroMesa}`}
          bloqueado={moviendoMesa}
          onCerrar={() => setModalMoverMesaOpen(false)}
          pie={
            <button type="button" onClick={() => void handleConfirmarMoverMesa()} disabled={moviendoMesa || cargandoMesasLibres || !mesaDestinoId} className={botonPrincipal}>
              {moviendoMesa ? 'Moviendo...' : `Mover a la mesa ${mesasLibres.find((m) => m.id === mesaDestinoId)?.numero ?? ''}`}
            </button>
          }
        >
          {errorMoverMesa && <p role="alert" className={avisoError}>{errorMoverMesa}</p>}
          {cargandoMesasLibres ? (
            <p className="text-cuerpo">Buscando mesas libres...</p>
          ) : mesasLibres.length === 0 ? (
            <p className={avisoAtencion}>No hay mesas libres. Cobra o libera otra primero.</p>
          ) : (
            <fieldset>
              <legend className="mb-2 text-cuerpo font-bold">¿A cuál mesa libre?</legend>
              <div className="grid grid-cols-3 gap-2">
                {mesasLibres.map((m) => (
                  <button key={m.id} type="button" aria-pressed={mesaDestinoId === m.id} onClick={() => setMesaDestinoId(m.id)} className={`${botonOpcion(mesaDestinoId === m.id)} !min-h-[64px]`}>
                    Mesa {m.numero}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </Dialogo>
      )}

      {modalAnularItemOpen && itemAAnular && (
        <Dialogo
          peligro
          titulo={`¿Anular ${itemAAnular.cantidad} ${itemAAnular.nombre} de la mesa ${numeroMesa}?`}
          bloqueado={anulandoItem}
          onCerrar={() => setModalAnularItemOpen(false)}
          pie={
            <>
              <button type="button" onClick={() => setModalAnularItemOpen(false)} disabled={anulandoItem} className={botonSecundario}>
                No, volver
              </button>
              <button type="button" onClick={() => void handleConfirmarAnularItem()} disabled={anulandoItem || (motivoAnulacion === 'Otro' && !motivoAnulacionTextoLibre.trim())} className={botonPeligroLleno}>
                {anulandoItem ? 'Anulando...' : 'Sí, anular'}
              </button>
            </>
          }
        >
          <p className="text-cuerpo">Vale {formatCOP(itemAAnular.cantidad * itemAAnular.precio)}.</p>
          {errorAnularItem && <p role="alert" className={avisoError}>{errorAnularItem}</p>}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-cuerpo font-bold">¿Por qué?</legend>
            {['Error al digitar', 'Cliente canceló el pedido', 'Plato en mal estado / devuelto', 'Otro'].map((mot) => (
              <button key={mot} type="button" aria-pressed={motivoAnulacion === mot} onClick={() => setMotivoAnulacion(mot)} className={botonOpcion(motivoAnulacion === mot)}>
                {motivoAnulacion === mot ? '✓ ' : ''}
                {mot}
              </button>
            ))}
            {motivoAnulacion === 'Otro' && (
              <input type="text" aria-label="Motivo" placeholder="Escribe el motivo" value={motivoAnulacionTextoLibre} onChange={(e) => setMotivoAnulacionTextoLibre(e.target.value)} className={campo} />
            )}
          </fieldset>
        </Dialogo>
      )}
    </div>
  )
}

export default ResumenMesa
