import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { mensajeDeError } from '../lib/errors'
import type { Insumo, Producto, Categoria, Envase, GrupoOpciones } from '../types/database'
import Compras from '../components/inventario/Compras'
import ConteoFisico from '../components/inventario/ConteoFisico'
import OpcionesPlatos from '../components/inventario/OpcionesPlatos'
import { sincronizarOpciones } from '../lib/opciones'
import { guardarReceta } from '../lib/receta'
import { invalidateMenuCache } from '../hooks/useMenu'
import { traerTodasLasFilas } from '../lib/paginacion'
import { downloadCsvReport, getFechaArchivoStamp } from '../lib/csvExport'
import Dialogo from '../components/ui/Dialogo'
import {
  avisoAtencion, avisoError, avisoOk, botonElegido, botonOpcion, botonPeligro, botonPeligroLleno,
  botonPrincipal, botonSecundario, campo, dinero, marcaNota, marcaParaLlevar, panel,
} from '../lib/estilos'

// Cliente Supabase flexible para operaciones de inventario
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

interface RecetaItem {
  id: number
  producto_id: number
  insumo_id: number
  cantidad: number
  insumos?: Insumo | null
}

interface MovimientoItem {
  id: number
  insumo_id: number
  tipo: 'entrada' | 'merma' | 'consumo' | 'ajuste_positivo' | 'ajuste_negativo' | string
  cantidad: number
  motivo?: string | null
  pedido_id?: number | null
  fecha?: string
  insumos?: {
    nombre: string
    unidad: string
    costo_unitario?: number
  } | null
}

interface FilaRecetaModal {
  insumo_id: number | string
  cantidad: number | string
}

type TabType = 'insumos' | 'compras' | 'conteo' | 'carta-recetas' | 'opciones' | 'envases' | 'auditoria'
type TipoMovimiento = 'entrada' | 'merma' | 'ajuste_positivo' | 'ajuste_negativo'

const MOTIVO_SUGERIDO: Record<TipoMovimiento, string> = {
  entrada: 'Compra mercado',
  merma: 'Producto dañado',
  ajuste_positivo: '',
  ajuste_negativo: '',
}

const UNIDADES_DISPONIBLES = ['porcion', 'und', 'g', 'kg', 'ml', 'l']
const NOMBRES_UNIDAD: Record<string, string> = {
  porcion: 'Porciones', und: 'Unidades', g: 'Gramos', kg: 'Kilos', ml: 'Mililitros', l: 'Litros',
}
const NOMBRES_MOVIMIENTO: Record<TipoMovimiento, string> = {
  entrada: 'Entrada registrada', merma: 'Merma registrada', ajuste_positivo: 'Ajuste registrado', ajuste_negativo: 'Ajuste registrado',
}

/** Encendido o apagado, con la palabra al lado para no depender del color. */
const Interruptor: React.FC<{ activo: boolean; si: string; no: string; onCambiar: () => void }> = ({ activo, si, no, onCambiar }) => (
  <button
    type="button"
    role="switch"
    aria-checked={activo}
    onClick={onCambiar}
    className={`${botonSecundario} self-start ${activo ? '!bg-emerald-50 !border-emerald-800 !text-emerald-900' : '!border-red-800 !text-red-800'}`}
  >
    <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full ${activo ? 'bg-emerald-800' : 'bg-slate-600'}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white ${activo ? 'left-6' : 'left-1'}`} />
    </span>
    {activo ? si : no}
  </button>
)

function formatPrice(precio: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(precio)
}

function formatCantidad(cantidad: number, unidad?: string): string {
  const numStr = Number(cantidad).toLocaleString('es-CO', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
  return unidad ? `${numStr} ${unidad}` : numStr
}

function formatFecha(fechaStr?: string): string {
  if (!fechaStr) return '-'
  try {
    const d = new Date(fechaStr)
    return d.toLocaleString('es-CO', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return fechaStr
  }
}

export const Inventario: React.FC = () => {
  const { role } = useAuth()
  const isAdmin = role === 'admin'

  const [activeTab, setActiveTab] = useState<TabType>('insumos')

  // Datos principales
  const [insumos, setInsumos] = useState<Insumo[]>([])
  const [productos, setProductos] = useState<Producto[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [envases, setEnvases] = useState<Envase[]>([])
  const [migracionEnvasesPendiente, setMigracionEnvasesPendiente] = useState<boolean>(false)
  const [todasLasRecetas, setTodasLasRecetas] = useState<RecetaItem[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [notification, setNotification] = useState<{
    type: 'success' | 'error' | 'info'
    message: string
  } | null>(null)

  // ==========================================
  // ESTADOS - PESTAÑA 1: INSUMOS Y STOCK
  // ==========================================
  const [busquedaInsumo, setBusquedaInsumo] = useState<string>('')
  const [filtroStock, setFiltroStock] = useState<'todos' | 'alerta' | 'negativos' | 'inactivos'>('todos')

  // Modal Crear / Editar Insumo
  const [modalInsumoAbierto, setModalInsumoAbierto] = useState<boolean>(false)
  const [insumoEditando, setInsumoEditando] = useState<Insumo | null>(null)
  const [formNombre, setFormNombre] = useState<string>('')
  const [formUnidad, setFormUnidad] = useState<string>('porcion')
  const [formStockMinimo, setFormStockMinimo] = useState<string>('5')
  const [formCostoUnitario, setFormCostoUnitario] = useState<string>('0')
  const [formStockInicial, setFormStockInicial] = useState<string>('0')
  const [formActivo, setFormActivo] = useState<boolean>(true)
  const [guardandoInsumo, setGuardandoInsumo] = useState<boolean>(false)
  // Insumo que se va a inactivar o activar, a la espera de que se confirme
  const [insumoAConfirmar, setInsumoAConfirmar] = useState<Insumo | null>(null)

  // Modal Rápido de Movimiento (+ Entrada / - Merma / Ajuste)
  const [modalMovimientoAbierto, setModalMovimientoAbierto] = useState<boolean>(false)
  const [insumoSeleccionadoMov, setInsumoSeleccionadoMov] = useState<Insumo | null>(null)
  const [movTipo, setMovTipo] = useState<TipoMovimiento>('entrada')
  const [movCantidad, setMovCantidad] = useState<string>('1')
  const [movMotivo, setMovMotivo] = useState<string>('')
  const [guardandoMovimiento, setGuardandoMovimiento] = useState<boolean>(false)

  // ==========================================
  // ESTADOS - PESTAÑA 2: CARTA Y RECETAS
  // ==========================================
  const [busquedaPlato, setBusquedaPlato] = useState<string>('')
  const [filtroCategoriaPlato, setFiltroCategoriaPlato] = useState<string>('todas')
  const [filtroEstadoPlato, setFiltroEstadoPlato] = useState<'todos' | 'disponibles' | 'agotados'>('todos')

  // Modal Crear / Editar Plato y su Receta
  const [modalPlatoAbierto, setModalPlatoAbierto] = useState<boolean>(false)
  const [platoEditando, setPlatoEditando] = useState<Producto | null>(null)
  const [formPlatoNombre, setFormPlatoNombre] = useState<string>('')
  const [formPlatoCategoriaId, setFormPlatoCategoriaId] = useState<string>('')
  const [formPlatoPrecio, setFormPlatoPrecio] = useState<string>('')
  const [formPlatoEnvaseId, setFormPlatoEnvaseId] = useState<string>('')
  const [formPlatoDisponible, setFormPlatoDisponible] = useState<boolean>(true)
  const [gruposOpciones, setGruposOpciones] = useState<GrupoOpciones[]>([])
  const [formPlatoOpciones, setFormPlatoOpciones] = useState<number[]>([])
  const [formFilasReceta, setFormFilasReceta] = useState<FilaRecetaModal[]>([])
  const [guardando, setGuardando] = useState<boolean>(false)
  const guardandoPlato = guardando

  // Sub-formulario: Crear Nueva Categoría al instante
  const [mostrarCrearCategoria, setMostrarCrearCategoria] = useState<boolean>(false)
  const [nuevaCatNombre, setNuevaCatNombre] = useState<string>('')
  const [guardandoCategoria, setGuardandoCategoria] = useState<boolean>(false)

  // Sub-formulario: Crear Nuevo Envase al instante dentro del modal de plato
  const [mostrarCrearEnvaseRapido, setMostrarCrearEnvaseRapido] = useState<boolean>(false)
  const [nuevoEnvaseRapidoNombre, setNuevoEnvaseRapidoNombre] = useState<string>('')
  const [nuevoEnvaseRapidoPrecio, setNuevoEnvaseRapidoPrecio] = useState<string>('1000')
  const [guardandoEnvaseRapido, setGuardandoEnvaseRapido] = useState<boolean>(false)

  // ==========================================
  // ESTADOS - PESTAÑA ENVASES / RECIPIENTES (PARA LLEVAR)
  // ==========================================
  const [busquedaEnvase, setBusquedaEnvase] = useState<string>('')
  const [filtroEstadoEnvase, setFiltroEstadoEnvase] = useState<'activos' | 'inactivos' | 'todos'>('activos')
  const [modalEnvaseAbierto, setModalEnvaseAbierto] = useState<boolean>(false)
  const [envaseEditando, setEnvaseEditando] = useState<Envase | null>(null)
  const [formEnvaseNombre, setFormEnvaseNombre] = useState<string>('')
  const [formEnvaseDescripcion, setFormEnvaseDescripcion] = useState<string>('')
  const [formEnvasePrecio, setFormEnvasePrecio] = useState<string>('1000')
  const [formEnvaseActivo, setFormEnvaseActivo] = useState<boolean>(true)
  const [guardandoEnvase, setGuardandoEnvase] = useState<boolean>(false)

  // ==========================================
  // ESTADOS - PESTAÑA 3: AUDITORÍA Y MERMAS
  // ==========================================
  const [movimientos, setMovimientos] = useState<MovimientoItem[]>([])
  const [cargandoMovimientos, setCargandoMovimientos] = useState<boolean>(false)
  const [filtroTipoAuditoria, setFiltroTipoAuditoria] = useState<string>('todos')
  const [busquedaAuditoria, setBusquedaAuditoria] = useState<string>('')

  // ==========================================
  // CARGA DE DATOS
  // ==========================================
  const cargarInsumos = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('insumos')
        .select('*')
        .order('nombre')

      if (error) throw error
      setInsumos((data as Insumo[]) || [])
    } catch (err: unknown) {
      console.error('Error al cargar insumos:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudieron cargar insumos: ${msg}` })
    }
  }, [])

  const cargarCategorias = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('categorias')
        .select('*')
        .order('nombre')

      if (error) throw error
      setCategorias((data as Categoria[]) || [])
    } catch (err: unknown) {
      console.error('Error al cargar categorias:', err)
    }
  }, [])

  const cargarEnvases = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('envases')
        .select('*')
        .order('precio_adicional', { ascending: true })
        .order('nombre', { ascending: true })

      if (error) {
        const code = String(error.code || '')
        const msg = String(error.message || '')
        if (code === '42P01' || code === 'PGRST205' || msg.includes('envases')) {
          setMigracionEnvasesPendiente(true)
          setEnvases([])
          return
        }
        throw error
      }
      setMigracionEnvasesPendiente(false)
      setEnvases(
        ((data as Envase[]) || []).map((e) => ({
          ...e,
          precio_adicional: Number(e.precio_adicional) || 0,
        }))
      )
    } catch (err: unknown) {
      console.warn('Aviso al cargar envases:', err)
    }
  }, [])

  const cargarProductos = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('productos')
        .select('id, nombre, precio, categoria_id, disponible, envase_id, categorias(id, nombre), envases(id, nombre, precio_adicional, activo)')
        .order('nombre')

      if (error) {
        const fallback = await db
          .from('productos')
          .select('id, nombre, precio, categoria_id, disponible, categorias(id, nombre)')
          .order('nombre')
        if (fallback.error) throw fallback.error
        setProductos((fallback.data as Producto[]) || [])
        return
      }
      setProductos((data as Producto[]) || [])
    } catch (err: unknown) {
      console.error('Error al cargar productos:', err)
    }
  }, [])

  // Si la migración 011 no está aplicada, la lista queda vacía y el resto funciona igual
  const cargarGruposOpciones = useCallback(async () => {
    const { data } = await db.from('grupos_opciones').select('*').eq('activo', true).order('id')
    setGruposOpciones((data as GrupoOpciones[]) || [])
  }, [])

  const cargarTodasLasRecetas = useCallback(async () => {
    try {
      const { data, error } = await db
        .from('receta')
        .select('id, producto_id, insumo_id, cantidad, insumos(*)')

      if (error) throw error
      setTodasLasRecetas((data as RecetaItem[]) || [])
    } catch (err: unknown) {
      console.error('Error al cargar recetas:', err)
    }
  }, [])

  // Los totales salen de TODOS los movimientos del mes, no solo de los que se listan
  const [totalesMes, setTotalesMes] = useState<{ mermas: number; consumo: number } | null>(null)
  const cargarTotalesMes = useCallback(async () => {
    const hoy = new Date()
    const desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1).toISOString()
    try {
      const filas = await traerTodasLasFilas<MovimientoItem>((ini, fin) =>
        db
          .from('movimientos_inventario')
          .select('id, tipo, cantidad, insumos(costo_unitario)')
          .in('tipo', ['merma', 'consumo'])
          .gte('fecha', desde)
          .order('id')
          .range(ini, fin)
      )
      const sumar = (tipo: string) =>
        filas
          .filter((m) => m.tipo === tipo)
          .reduce((acc, m) => acc + Number(m.insumos?.costo_unitario || 0) * Number(m.cantidad || 0), 0)
      setTotalesMes({ mermas: sumar('merma'), consumo: sumar('consumo') })
    } catch (err: unknown) {
      console.error('Error al sumar los movimientos del mes:', err)
      setTotalesMes(null)
    }
  }, [])

  const cargarMovimientos = useCallback(async () => {
    void cargarTotalesMes()
    setCargandoMovimientos(true)
    try {
      const { data, error } = await db
        .from('movimientos_inventario')
        .select('id, insumo_id, tipo, cantidad, motivo, pedido_id, fecha, insumos(nombre, unidad, costo_unitario)')
        .order('fecha', { ascending: false })
        .limit(200)

      if (error) throw error
      setMovimientos((data as MovimientoItem[]) || [])
    } catch (err: unknown) {
      console.error('Error al cargar movimientos:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudieron cargar movimientos: ${msg}` })
    } finally {
      setCargandoMovimientos(false)
    }
  }, [cargarTotalesMes])

  useEffect(() => {
    const init = async () => {
      setLoading(true)
      await Promise.all([
        cargarInsumos(),
        cargarCategorias(),
        cargarEnvases(),
        cargarProductos(),
        cargarTodasLasRecetas(),
        cargarGruposOpciones(),
      ])
      setLoading(false)
    }
    void init()
  }, [cargarInsumos, cargarCategorias, cargarEnvases, cargarProductos, cargarTodasLasRecetas, cargarGruposOpciones])

  useEffect(() => {
    if (activeTab === 'auditoria') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void cargarMovimientos()
    }
  }, [activeTab, cargarMovimientos])

  // ==========================================
  // MAPAS Y CÁLCULOS REACTIVOS (RECETAS POR PLATO)
  // ==========================================
  const insumosMap = useMemo(() => {
    const map = new Map<number, Insumo>()
    insumos.forEach((i) => map.set(i.id, i))
    return map
  }, [insumos])

  const insumosActivos = useMemo(() => insumos.filter((i) => i.activo), [insumos])

  const envasesMap = useMemo(() => {
    const map = new Map<number, Envase>()
    envases.forEach((e) => map.set(e.id, e))
    return map
  }, [envases])

  const envasesActivos = useMemo(() => envases.filter((e) => e.activo), [envases])

  const conteoPlatosPorEnvase = useMemo(() => {
    const map = new Map<number, number>()
    productos.forEach((p) => {
      if (p.envase_id) {
        map.set(p.envase_id, (map.get(p.envase_id) || 0) + 1)
      }
    })
    return map
  }, [productos])

  const envasesFiltrados = useMemo(() => {
    return envases.filter((e) => {
      if (busquedaEnvase.trim() !== '') {
        const q = busquedaEnvase.toLowerCase().trim()
        const matchNombre = e.nombre.toLowerCase().includes(q)
        const matchDesc = (e.descripcion || '').toLowerCase().includes(q)
        if (!matchNombre && !matchDesc) return false
      }
      if (filtroEstadoEnvase === 'activos') return e.activo
      if (filtroEstadoEnvase === 'inactivos') return !e.activo
      return true
    })
  }, [envases, busquedaEnvase, filtroEstadoEnvase])

  // Agrupación de recetas por producto_id para visualización inmediata en tarjetas
  const recetasPorProducto = useMemo(() => {
    const map = new Map<number, RecetaItem[]>()
    todasLasRecetas.forEach((r) => {
      const list = map.get(r.producto_id) || []
      list.push(r)
      map.set(r.producto_id, list)
    })
    return map
  }, [todasLasRecetas])

  // ==========================================
  // CÁLCULOS Y RESÚMENES (PESTAÑA 1: INSUMOS)
  // ==========================================
  const insumosEnAlerta = useMemo(
    () => insumosActivos.filter((i) => Number(i.stock_actual) <= Number(i.stock_minimo)),
    [insumosActivos]
  )
  const insumosEnNegativo = useMemo(
    () => insumosActivos.filter((i) => Number(i.stock_actual) < 0),
    [insumosActivos]
  )
  const valorTotalInventario = useMemo(
    () =>
      insumosActivos.reduce(
        (acc, item) => acc + Math.max(0, Number(item.stock_actual)) * Number(item.costo_unitario || 0),
        0
      ),
    [insumosActivos]
  )

  const insumosFiltrados = useMemo(() => {
    return insumos.filter((item) => {
      if (busquedaInsumo.trim() !== '') {
        const query = busquedaInsumo.toLowerCase().trim()
        if (!item.nombre.toLowerCase().includes(query)) return false
      }
      if (filtroStock === 'alerta') {
        return item.activo && Number(item.stock_actual) <= Number(item.stock_minimo)
      }
      if (filtroStock === 'negativos') {
        return item.activo && Number(item.stock_actual) < 0
      }
      if (filtroStock === 'inactivos') {
        return !item.activo
      }
      return item.activo
    })
  }, [insumos, busquedaInsumo, filtroStock])

  // ==========================================
  // HANDLERS - INSUMOS (CREAR / EDITAR / INACTIVAR)
  // ==========================================
  const abrirModalCrearInsumo = () => {
    setInsumoEditando(null)
    setFormNombre('')
    setFormUnidad('porcion')
    setFormStockMinimo('5')
    setFormCostoUnitario('0')
    setFormStockInicial('0')
    setFormActivo(true)
    setModalInsumoAbierto(true)
  }

  const abrirModalEditarInsumo = (insumo: Insumo) => {
    setInsumoEditando(insumo)
    setFormNombre(insumo.nombre)
    setFormUnidad(insumo.unidad)
    setFormStockMinimo(String(insumo.stock_minimo))
    setFormCostoUnitario(String(insumo.costo_unitario))
    setFormStockInicial(String(insumo.stock_actual))
    setFormActivo(insumo.activo)
    setModalInsumoAbierto(true)
  }

  const handleGuardarInsumo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formNombre.trim()) {
      setNotification({ type: 'error', message: 'El nombre del insumo es obligatorio.' })
      return
    }

    setGuardandoInsumo(true)
    setNotification(null)

    try {
      const payload = {
        nombre: formNombre.trim(),
        unidad: formUnidad,
        stock_minimo: Number(formStockMinimo) || 0,
        costo_unitario: Number(formCostoUnitario) || 0,
        activo: formActivo,
      }

      if (insumoEditando) {
        const { error } = await db
          .from('insumos')
          .update(payload)
          .eq('id', insumoEditando.id)

        if (error) throw error
        setNotification({ type: 'success', message: `${payload.nombre}: cambios guardados.` })
      } else {
        const { error } = await db.from('insumos').insert({
          ...payload,
          stock_actual: Number(formStockInicial) || 0,
        })

        if (error) throw error
        setNotification({ type: 'success', message: `${payload.nombre}: insumo creado.` })
      }

      setModalInsumoAbierto(false)
      await cargarInsumos()
    } catch (err: unknown) {
      console.error('Error al guardar insumo:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `Error al guardar insumo: ${msg}` })
    } finally {
      setGuardandoInsumo(false)
    }
  }

  const handleToggleActivoInsumo = async (insumo: Insumo) => {
    const nuevoEstado = !insumo.activo
    try {
      // Borrado lógico, NUNCA DELETE
      const { error } = await db
        .from('insumos')
        .update({ activo: nuevoEstado })
        .eq('id', insumo.id)

      if (error) throw error

      setNotification({
        type: 'success',
        message: `${insumo.nombre}: ${nuevoEstado ? 'activado' : 'inactivado'}.`,
      })
      await cargarInsumos()
    } catch (err: unknown) {
      console.error('Error al cambiar estado de insumo:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudo cambiar estado: ${msg}` })
    }
  }

  // ==========================================
  // HANDLERS - MOVIMIENTOS RÁPIDOS (+ / -)
  // ==========================================
  const abrirModalMovimiento = (insumo: Insumo, tipoInicial: TipoMovimiento) => {
    setInsumoSeleccionadoMov(insumo)
    setMovTipo(tipoInicial)
    setMovCantidad('1')
    setMovMotivo(MOTIVO_SUGERIDO[tipoInicial])
    setModalMovimientoAbierto(true)
  }

  // Al cambiar de tipo cambia el motivo sugerido; lo que la persona escribió se respeta
  const cambiarTipoMovimiento = (tipo: TipoMovimiento) => {
    setMovTipo(tipo)
    setMovMotivo((actual) =>
      Object.values(MOTIVO_SUGERIDO).includes(actual) ? MOTIVO_SUGERIDO[tipo] : actual
    )
  }

  const handleRegistrarMovimiento = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!insumoSeleccionadoMov) return

    const cantNum = Number(movCantidad)
    if (isNaN(cantNum) || cantNum <= 0) {
      setNotification({ type: 'error', message: 'La cantidad debe ser un número mayor a 0 (ej. 0.5 o 1).' })
      return
    }

    if (!movMotivo.trim()) {
      setNotification({ type: 'error', message: 'El motivo del movimiento es obligatorio.' })
      return
    }

    setGuardandoMovimiento(true)
    setNotification(null)

    try {
      const { error } = await db.rpc('registrar_movimiento_inventario', {
        p_insumo_id: insumoSeleccionadoMov.id,
        p_tipo: movTipo,
        p_cantidad: cantNum,
        p_motivo: movMotivo.trim(),
      })

      if (error) throw error

      setNotification({
        type: 'success',
        message: `${NOMBRES_MOVIMIENTO[movTipo]}: ${formatCantidad(cantNum, insumoSeleccionadoMov.unidad)} de ${insumoSeleccionadoMov.nombre}.`,
      })

      setModalMovimientoAbierto(false)
      await cargarInsumos()
    } catch (err: unknown) {
      console.error('Error al registrar movimiento:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `Error al registrar movimiento: ${msg}` })
    } finally {
      setGuardandoMovimiento(false)
    }
  }

  const sumarCantidadRapida = (valor: number) => {
    const actual = Number(movCantidad) || 0
    const nueva = actual + valor
    setMovCantidad(nueva.toFixed(nueva % 1 === 0 ? 0 : 2))
  }

  // ==========================================
  // HANDLERS - PESTAÑA 2: CARTA Y RECETAS
  // ==========================================
  // 1. Switch rápido Activar / Desactivar Plato (disponible para admin y cajero)
  const handleToggleDisponiblePlato = async (prod: Producto) => {
    const nuevoEstado = !prod.disponible
    // Actualización optimista instantánea
    setProductos((prev) =>
      prev.map((p) => (p.id === prod.id ? { ...p, disponible: nuevoEstado } : p))
    )

    try {
      // NUNCA DELETE en productos
      const { error } = await db
        .from('productos')
        .update({ disponible: nuevoEstado })
        .eq('id', prod.id)

      if (error) throw error

      setNotification({
        type: 'success',
        message: `${prod.nombre}: ${nuevoEstado ? 'disponible' : 'agotado'}.`,
      })
    } catch (err: unknown) {
      // Revertir optimismo ante falla
      setProductos((prev) =>
        prev.map((p) => (p.id === prod.id ? { ...p, disponible: !nuevoEstado } : p))
      )
      console.error('Error al cambiar disponibilidad:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudo cambiar estado del plato: ${msg}` })
    }
  }

  // 2. Abrir Modal Crear Plato
  const abrirModalCrearPlato = () => {
    setPlatoEditando(null)
    setFormPlatoNombre('')
    setFormPlatoCategoriaId(categorias[0]?.id ? String(categorias[0].id) : '')
    setFormPlatoPrecio('')
    setFormPlatoEnvaseId('')
    setFormPlatoDisponible(true)
    setFormPlatoOpciones([])
    setFormFilasReceta([])
    setMostrarCrearCategoria(false)
    setNuevaCatNombre('')
    setMostrarCrearEnvaseRapido(false)
    setNuevoEnvaseRapidoNombre('')
    setNuevoEnvaseRapidoPrecio('1000')
    setModalPlatoAbierto(true)
  }

  // 3. Abrir Modal Editar Plato y su Receta
  const abrirModalEditarPlato = async (prod: Producto) => {
    // Se leen antes de abrir: guardar sin conocerlas borraría las que ya tiene
    if (gruposOpciones.length > 0) {
      const { data, error } = await db.from('producto_grupos_opciones').select('grupo_id').eq('producto_id', prod.id)
      if (error) {
        setNotification({ type: 'error', message: `No se pudo abrir el plato: ${mensajeDeError(error, 'Error desconocido')}` })
        return
      }
      setFormPlatoOpciones((data as Array<{ grupo_id: number }>).map((r) => r.grupo_id))
    }
    setPlatoEditando(prod)
    setFormPlatoNombre(prod.nombre)
    setFormPlatoCategoriaId(String(prod.categoria_id))
    setFormPlatoPrecio(String(prod.precio))
    setFormPlatoEnvaseId(prod.envase_id ? String(prod.envase_id) : '')
    setFormPlatoDisponible(prod.disponible)

    // Cargar ingredientes actuales configurados en receta
    const recetaDelPlato = recetasPorProducto.get(prod.id) || []
    setFormFilasReceta(
      recetaDelPlato.map((r) => ({
        insumo_id: r.insumo_id,
        cantidad: r.cantidad,
      }))
    )
    setMostrarCrearCategoria(false)
    setNuevaCatNombre('')
    setMostrarCrearEnvaseRapido(false)
    setNuevoEnvaseRapidoNombre('')
    setNuevoEnvaseRapidoPrecio('1000')
    setModalPlatoAbierto(true)
  }

  // 4. Agregar / Quitar filas en la receta dentro del modal
  const agregarFilaReceta = () => {
    setFormFilasReceta((prev) => [
      ...prev,
      {
        insumo_id: '',
        cantidad: 1,
      },
    ])
  }

  const actualizarFilaReceta = (
    index: number,
    campo: 'insumo_id' | 'cantidad',
    valor: string | number
  ) => {
    setFormFilasReceta((prev) =>
      prev.map((fila, i) => (i === index ? { ...fila, [campo]: valor } : fila))
    )
  }

  const eliminarFilaReceta = (index: number) => {
    setFormFilasReceta((prev) => prev.filter((_, i) => i !== index))
  }

  // 5. Crear categoría rápida al instante si no existe
  const handleCrearCategoriaRapida = async (e: React.FormEvent) => {
    e.preventDefault()
    const nombre = nuevaCatNombre.trim()
    if (!nombre) return

    setGuardandoCategoria(true)
    try {
      const { data, error } = await db
        .from('categorias')
        .insert({ nombre })
        .select()
        .single()

      if (error) throw error

      const nuevaCat = data as Categoria
      setCategorias((prev) => [...prev, nuevaCat].sort((a, b) => a.nombre.localeCompare(b.nombre)))
      setFormPlatoCategoriaId(String(nuevaCat.id))
      setNuevaCatNombre('')
      setMostrarCrearCategoria(false)
      setNotification({ type: 'success', message: `Categoría "${nombre}" creada y seleccionada.` })
    } catch (err: unknown) {
      console.error('Error al crear categoría:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudo crear la categoría: ${msg}` })
    } finally {
      setGuardandoCategoria(false)
    }
  }

  // 5b. Crear envase rápido desde el modal de plato + CRUD completo de envases
  const handleCrearEnvaseRapido = async () => {
    const nombre = nuevoEnvaseRapidoNombre.trim()
    const precioAdicional = Number(nuevoEnvaseRapidoPrecio)
    if (!nombre) return
    if (isNaN(precioAdicional) || precioAdicional < 0) {
      setNotification({ type: 'error', message: 'El precio del envase debe ser mayor o igual a 0.' })
      return
    }

    setGuardandoEnvaseRapido(true)
    try {
      const { data, error } = await db
        .from('envases')
        .insert({
          nombre,
          precio_adicional: Math.round(precioAdicional),
          activo: true,
        })
        .select()
        .single()

      if (error) throw error

      const nuevoEnv = {
        ...(data as Envase),
        precio_adicional: Number((data as Envase).precio_adicional) || 0,
      }
      setEnvases((prev) =>
        [...prev, nuevoEnv].sort((a, b) => a.precio_adicional - b.precio_adicional)
      )
      setFormPlatoEnvaseId(String(nuevoEnv.id))
      setNuevoEnvaseRapidoNombre('')
      setNuevoEnvaseRapidoPrecio('1000')
      setMostrarCrearEnvaseRapido(false)
      setNotification({
        type: 'success',
        message: `Envase "${nombre}" (${formatPrice(nuevoEnv.precio_adicional)}) creado y asignado.`,
      })
    } catch (err: unknown) {
      console.error('Error al crear envase rápido:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudo crear el envase: ${msg}` })
    } finally {
      setGuardandoEnvaseRapido(false)
    }
  }

  const abrirModalCrearEnvase = () => {
    setEnvaseEditando(null)
    setFormEnvaseNombre('')
    setFormEnvaseDescripcion('')
    setFormEnvasePrecio('1000')
    setFormEnvaseActivo(true)
    setModalEnvaseAbierto(true)
  }

  const abrirModalEditarEnvase = (envase: Envase) => {
    setEnvaseEditando(envase)
    setFormEnvaseNombre(envase.nombre)
    setFormEnvaseDescripcion(envase.descripcion || '')
    setFormEnvasePrecio(String(Math.round(Number(envase.precio_adicional) || 0)))
    setFormEnvaseActivo(envase.activo)
    setModalEnvaseAbierto(true)
  }

  const handleGuardarEnvase = async (e: React.FormEvent) => {
    e.preventDefault()
    const nombre = formEnvaseNombre.trim()
    const precioNum = Number(formEnvasePrecio)

    if (!nombre) {
      setNotification({ type: 'error', message: 'El nombre o tipo de recipiente es obligatorio.' })
      return
    }
    if (isNaN(precioNum) || precioNum < 0) {
      setNotification({ type: 'error', message: 'Ingresa un precio adicional válido (mayor o igual a 0).' })
      return
    }

    setGuardandoEnvase(true)
    setNotification(null)

    try {
      const payload = {
        nombre,
        descripcion: formEnvaseDescripcion.trim() || null,
        precio_adicional: Math.round(precioNum),
        activo: formEnvaseActivo,
      }

      if (envaseEditando) {
        const { error } = await db
          .from('envases')
          .update(payload)
          .eq('id', envaseEditando.id)

        if (error) throw error
        setNotification({
          type: 'success',
          message: `Envase "${nombre}" actualizado (${formatPrice(payload.precio_adicional)}).`,
        })
      } else {
        const { error } = await db.from('envases').insert(payload)
        if (error) throw error
        setNotification({
          type: 'success',
          message: `Envase "${nombre}" creado (${formatPrice(payload.precio_adicional)}).`,
        })
      }

      setModalEnvaseAbierto(false)
      invalidateMenuCache()
      await Promise.all([cargarEnvases(), cargarProductos()])
    } catch (err: unknown) {
      console.error('Error al guardar envase:', err)
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `Error al guardar envase: ${msg}` })
    } finally {
      setGuardandoEnvase(false)
    }
  }

  const handleToggleActivoEnvase = async (envase: Envase) => {
    const nuevoEstado = !envase.activo
    try {
      const { error } = await db
        .from('envases')
        .update({ activo: nuevoEstado })
        .eq('id', envase.id)

      if (error) throw error
      invalidateMenuCache()
      setNotification({
        type: 'success',
        message: `Envase "${envase.nombre}" ${nuevoEstado ? 'activado' : 'inactivado'}.`,
      })
      await Promise.all([cargarEnvases(), cargarProductos()])
    } catch (err: unknown) {
      const msg = mensajeDeError(err, 'Error desconocido')
      setNotification({ type: 'error', message: `No se pudo actualizar el envase: ${msg}` })
    }
  }

  // 6. Guardado Completo del Plato y su Receta
  const avisarError = (message: string) => setNotification({ type: 'error', message })

  const handleGuardarPlato = async (e: React.FormEvent) => {
    e.preventDefault()
    const nombre = formPlatoNombre.trim()
    const precio = Number(formPlatoPrecio)
    const categoria_id = Number(formPlatoCategoriaId)

    if (!nombre) {
      avisarError('Escribe el nombre del plato.')
      return
    }
    if (!categoria_id) {
      avisarError('Elige la categoría.')
      return
    }
    if (isNaN(precio) || precio <= 0) {
      avisarError('Escribe un precio mayor a 0.')
      return
    }

    setGuardando(true)
    setNotification(null)

    try {
      let productoId: number

      const envaseIdPayload = formPlatoEnvaseId ? Number(formPlatoEnvaseId) : null
      const payloadProductoBase = {
        nombre,
        precio,
        categoria_id,
        disponible: formPlatoDisponible,
        ...(migracionEnvasesPendiente ? {} : { envase_id: envaseIdPayload }),
      }

      if (platoEditando) {
        productoId = platoEditando.id
        const { error: prodError } = await (supabase.from('productos') as any)
          .update(payloadProductoBase)
          .eq('id', platoEditando.id)

        if (prodError) {
          avisarError('No se pudo guardar: ' + prodError.message)
          return
        }
      } else {
        const { data: prodData, error: prodError } = await (supabase.from('productos') as any)
          .insert(payloadProductoBase)
          .select('id')
          .single()

        if (prodError) {
          avisarError('No se pudo guardar: ' + prodError.message)
          return
        }

        if (!prodData?.id) {
          avisarError('No se pudo guardar el plato. Intenta de nuevo.')
          return
        }
        productoId = prodData.id
      }

      // Filtra solo las filas válidas que tengan un insumo_id seleccionado y Number(cantidad) > 0
      const filasValidas = formFilasReceta
        .filter(
          (f) =>
            f.insumo_id !== '' &&
            f.insumo_id !== null &&
            f.insumo_id !== undefined &&
            !isNaN(Number(f.cantidad)) &&
            Number(f.cantidad) > 0
        )
        .map((f) => ({ insumo_id: Number(f.insumo_id), cantidad: Number(f.cantidad) }))

      try {
        await guardarReceta(Number(productoId), filasValidas)
      } catch (err: unknown) {
        // El plato ya existe: volver a guardar lo edita en vez de crear otro igual
        if (!platoEditando) setPlatoEditando({ id: productoId, ...payloadProductoBase } as Producto)
        invalidateMenuCache()
        await Promise.all([cargarProductos(), cargarTodasLasRecetas()])
        avisarError(`El plato se guardó, pero la receta no quedó completa. Toca "Guardar plato" otra vez. (${mensajeDeError(err, 'Error desconocido')})`)
        return
      }

      if (gruposOpciones.length > 0) {
        await sincronizarOpciones('producto_id', productoId, formPlatoOpciones)
      }

      // Al tener éxito: cierra la ventana, avisa y refresca la lista de platos e insumos
      setModalPlatoAbierto(false)
      setNotification({ type: 'success', message: `${nombre}: plato guardado.` })

      invalidateMenuCache()
      await Promise.all([cargarProductos(), cargarInsumos(), cargarEnvases(), cargarTodasLasRecetas()])
    } catch (error: any) {
      console.error('Error al guardar plato y receta:', error)
      const msg = error?.message || String(error)
      avisarError('No se pudo guardar: ' + msg)
    } finally {
      setGuardando(false)
    }
  }

  // Costo total estimado dentro del modal
  const costoTotalEstimadoModal = useMemo(() => {
    return formFilasReceta.reduce((sum, f) => {
      const insumo = insumosMap.get(Number(f.insumo_id))
      return sum + Number(f.cantidad || 0) * Number(insumo?.costo_unitario || 0)
    }, 0)
  }, [formFilasReceta, insumosMap])

  // Filtrado de platos para la visualización en Tab 2
  const productosFiltrados = useMemo(() => {
    return productos.filter((prod) => {
      // Búsqueda por texto
      if (busquedaPlato.trim() !== '') {
        const query = busquedaPlato.toLowerCase().trim()
        if (!prod.nombre.toLowerCase().includes(query)) return false
      }
      // Filtro de categoría
      if (filtroCategoriaPlato !== 'todas') {
        if (String(prod.categoria_id) !== filtroCategoriaPlato) return false
      }
      // Filtro de estado disponible
      if (filtroEstadoPlato === 'disponibles' && !prod.disponible) return false
      if (filtroEstadoPlato === 'agotados' && prod.disponible) return false

      return true
    })
  }, [productos, busquedaPlato, filtroCategoriaPlato, filtroEstadoPlato])

  // ==========================================
  // CÁLCULOS AUDITORÍA (PESTAÑA 3)
  // ==========================================
  const cumpleFiltroAuditoria = useCallback(
    (m: MovimientoItem) => {
      if (filtroTipoAuditoria !== 'todos') {
        if (filtroTipoAuditoria === 'ajustes') {
          if (m.tipo !== 'ajuste_positivo' && m.tipo !== 'ajuste_negativo') return false
        } else if (m.tipo !== filtroTipoAuditoria) {
          return false
        }
      }

      if (busquedaAuditoria.trim() !== '') {
        const query = busquedaAuditoria.toLowerCase().trim()
        const nombreInsumo = m.insumos?.nombre?.toLowerCase() || ''
        const motivo = m.motivo?.toLowerCase() || ''
        if (!nombreInsumo.includes(query) && !motivo.includes(query)) return false
      }

      return true
    },
    [filtroTipoAuditoria, busquedaAuditoria]
  )

  const movimientosFiltrados = useMemo(
    () => movimientos.filter(cumpleFiltroAuditoria),
    [movimientos, cumpleFiltroAuditoria]
  )


  // Exportación CSV / Excel contextual según la pestaña activa en Inventario
  const handleExportarPestanaInventarioCsv = async () => {
    const stamp = getFechaArchivoStamp()

    if (activeTab === 'insumos') {
      if (insumosFiltrados.length === 0) return
      downloadCsvReport({
        filename: `inventario_insumos_${stamp}.csv`,
        headers: [
          'ID',
          'Insumo',
          'Unidad',
          'Stock Actual',
          'Stock Mínimo',
          'Alerta Stock',
          'Costo Unitario (COP)',
          'Valor en Bodega (COP)',
          'Estado',
        ],
        rows: insumosFiltrados.map((ins) => {
          const stock = Number(ins.stock_actual || 0)
          const min = Number(ins.stock_minimo || 0)
          const costo = Number(ins.costo_unitario || 0)
          return [
            ins.id,
            ins.nombre,
            ins.unidad,
            stock,
            min,
            stock < 0 ? 'NEGATIVO' : stock <= min ? 'BAJO MÍNIMO' : 'OK',
            costo,
            Math.max(0, stock) * costo,
            ins.activo ? 'ACTIVO' : 'INACTIVO',
          ]
        }),
      })
      return
    }

    if (activeTab === 'carta-recetas') {
      if (productosFiltrados.length === 0) return
      downloadCsvReport({
        filename: `carta_recetas_envases_${stamp}.csv`,
        headers: [
          'ID Plato',
          'Nombre del Plato',
          'Categoría',
          'Precio de Venta (COP)',
          'Costo Receta Estimado (COP)',
          'Margen (%)',
          'Envase Para Llevar',
          'Adicional Envase (COP)',
          'Disponibilidad',
          'Ingredientes Receta',
        ],
        rows: productosFiltrados.map((prod) => {
          const rec = recetasPorProducto.get(prod.id) || []
          const costoEst = rec.reduce((sum, r) => {
            const ins = r.insumos || insumosMap.get(r.insumo_id)
            return sum + Number(r.cantidad || 0) * Number(ins?.costo_unitario || 0)
          }, 0)
          const margen =
            prod.precio > 0 ? Math.max(0, ((prod.precio - costoEst) / prod.precio) * 100) : 0
          const catNombre =
            prod.categorias?.nombre ||
            categorias.find((c) => c.id === prod.categoria_id)?.nombre ||
            'Sin categoría'
          const env = prod.envases || (prod.envase_id ? envasesMap.get(prod.envase_id) : null)
          const resumenRec = rec
            .map((r) => {
              const ins = r.insumos || insumosMap.get(r.insumo_id)
              return `${r.cantidad} ${ins?.unidad || ''} ${ins?.nombre || ''}`.trim()
            })
            .join(' | ')

          return [
            prod.id,
            prod.nombre,
            catNombre,
            prod.precio,
            Math.round(costoEst),
            rec.length > 0 ? Number(margen.toFixed(1)) : '',
            env && env.activo !== false ? env.nombre : 'Sin envase',
            env && env.activo !== false ? Number(env.precio_adicional || 0) : 0,
            prod.disponible ? 'DISPONIBLE' : 'AGOTADO',
            resumenRec,
          ]
        }),
      })
      return
    }

    if (activeTab === 'envases') {
      if (envasesFiltrados.length === 0) return
      downloadCsvReport({
        filename: `catalogo_envases_para_llevar_${stamp}.csv`,
        headers: [
          'ID Envase',
          'Tipo de Recipiente',
          'Descripción',
          'Precio Adicional (COP)',
          'Platos Asignados',
          'Estado',
        ],
        rows: envasesFiltrados.map((env) => [
          env.id,
          env.nombre,
          env.descripcion || '',
          Number(env.precio_adicional || 0),
          conteoPlatosPorEnvase.get(env.id) || 0,
          env.activo ? 'ACTIVO' : 'INACTIVO',
        ]),
      })
      return
    }

    if (activeTab === 'auditoria') {
      // La pantalla solo muestra los últimos 200; el reporte debe incluir el historial completo
      let filas: MovimientoItem[]
      try {
        const todos = await traerTodasLasFilas<MovimientoItem>((desde, hasta) =>
          db
            .from('movimientos_inventario')
            .select('id, insumo_id, tipo, cantidad, motivo, pedido_id, fecha, insumos(nombre, unidad, costo_unitario)')
            .order('id', { ascending: true })
            .range(desde, hasta)
        )
        filas = todos.filter(cumpleFiltroAuditoria).reverse()
      } catch (err: unknown) {
        const msg = mensajeDeError(err, 'Error desconocido')
        setNotification({ type: 'error', message: `No se pudo exportar: ${msg}` })
        return
      }
      if (filas.length === 0) {
        setNotification({ type: 'error', message: 'No hay movimientos para exportar con ese filtro.' })
        return
      }
      downloadCsvReport({
        filename: `auditoria_movimientos_inventario_${stamp}.csv`,
        headers: [
          'ID Movimiento',
          'Fecha y Hora',
          'Insumo',
          'Tipo',
          'Cantidad',
          'Unidad',
          'Costo Unitario (COP)',
          'Costo Total Movimiento (COP)',
          'Motivo',
          'Pedido ID',
        ],
        rows: filas.map((m) => {
          const cant = Number(m.cantidad || 0)
          const costoUnit = Number(m.insumos?.costo_unitario || 0)
          return [
            m.id,
            m.fecha ? new Date(m.fecha).toLocaleString('es-CO') : '',
            m.insumos?.nombre || `Insumo #${m.insumo_id}`,
            m.tipo,
            cant,
            m.insumos?.unidad || 'und',
            costoUnit,
            Math.round(cant * costoUnit),
            m.motivo || '',
            m.pedido_id || '',
          ]
        }),
      })
    }
  }

  if (loading) {
    return <p className="py-24 text-center text-nombre font-bold text-slate-900">Cargando inventario...</p>
  }

  const pestanas: Array<{ id: TabType; icono: string; texto: string; alerta?: number; visible: boolean }> = [
    { id: 'insumos', icono: '📦', texto: 'Insumos', alerta: insumosEnAlerta.length, visible: true },
    { id: 'compras', icono: '🛒', texto: 'Compras', visible: true },
    { id: 'conteo', icono: '📝', texto: 'Conteo físico', visible: isAdmin },
    { id: 'carta-recetas', icono: '🍽️', texto: 'Carta y recetas', visible: true },
    { id: 'opciones', icono: '🥩', texto: 'Opciones de platos', visible: isAdmin },
    { id: 'envases', icono: '🥡', texto: 'Envases', visible: true },
    { id: 'auditoria', icono: '📋', texto: 'Movimientos', visible: true },
  ]

  const tituloMovimiento =
    movTipo === 'entrada' ? 'Entrada' : movTipo === 'merma' ? 'Merma' : 'Ajuste'
  const sumaMovimiento = movTipo === 'entrada' || movTipo === 'ajuste_positivo'

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 flex flex-col gap-4 text-left text-cuerpo text-slate-900">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-titulo font-extrabold">Inventario</h1>

        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && activeTab === 'insumos' && (
            <button type="button" onClick={abrirModalCrearInsumo} className={botonElegido}>
              + Nuevo insumo
            </button>
          )}
          {isAdmin && activeTab === 'carta-recetas' && (
            <button type="button" onClick={abrirModalCrearPlato} className={botonElegido}>
              + Nuevo plato
            </button>
          )}
          {isAdmin && activeTab === 'envases' && (
            <button type="button" onClick={abrirModalCrearEnvase} className={botonElegido}>
              + Nuevo envase
            </button>
          )}
          {!['compras', 'conteo', 'opciones'].includes(activeTab) && (
            <button type="button" onClick={() => void handleExportarPestanaInventarioCsv()} className={botonSecundario}>
              📥 Exportar a Excel
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void cargarInsumos()
              void cargarEnvases()
              void cargarProductos()
              void cargarTodasLasRecetas()
              if (activeTab === 'auditoria') {
                void cargarMovimientos()
              }
            }}
            className={botonSecundario}
          >
            🔄 Actualizar
          </button>
        </div>
      </div>

      {/* Aviso: queda por encima de las ventanas para que un error al guardar se vea */}
      {notification && (
        <div
          role="alert"
          className={`${
            notification.type === 'success' ? avisoOk : notification.type === 'error' ? avisoError : avisoAtencion
          } fixed inset-x-3 top-3 lg:top-[84px] z-[70] mx-auto flex max-w-xl items-center justify-between gap-3 shadow-lg`}
        >
          <span>
            {notification.type === 'success' ? '✓ ' : '⚠ '}
            {notification.message}
          </span>
          <button type="button" onClick={() => setNotification(null)} className={`${botonSecundario} shrink-0`}>
            Entendido
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-2">
        {pestanas
          .filter((t) => t.visible)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`${botonOpcion(activeTab === t.id)} !px-2 sm:!px-4 !text-min sm:!text-cuerpo`}
            >
              <span aria-hidden="true" className="hidden sm:inline">{t.icono}</span>
              <span>{t.texto}</span>
              {!!t.alerta && (
                <span className="rounded-lg bg-amber-200 px-2 text-min font-extrabold text-slate-900">{t.alerta}</span>
              )}
            </button>
          ))}
      </div>

      {activeTab === 'compras' && <Compras insumos={insumos} onCambio={() => void cargarInsumos()} />}
      {activeTab === 'conteo' && isAdmin && <ConteoFisico insumos={insumos} onCambio={() => void cargarInsumos()} />}
      {activeTab === 'opciones' && isAdmin && (
        <OpcionesPlatos productos={productos} onCambio={() => void cargarGruposOpciones()} />
      )}

      {/* ===================== INSUMOS ===================== */}
      {activeTab === 'insumos' && (
        <div className="flex flex-col gap-3">
          <input
            type="search"
            aria-label="Buscar insumo"
            value={busquedaInsumo}
            onChange={(e) => setBusquedaInsumo(e.target.value)}
            placeholder="🔍 Buscar insumo"
            className={campo}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-pressed={filtroStock === 'todos'} onClick={() => setFiltroStock('todos')} className={botonOpcion(filtroStock === 'todos')}>
              Todos ({insumosActivos.length})
            </button>
            <button
              type="button"
              aria-pressed={filtroStock === 'alerta'}
              onClick={() => setFiltroStock('alerta')}
              className={filtroStock === 'alerta' ? botonElegido : insumosEnAlerta.length > 0 ? `${botonSecundario} !bg-amber-100 !border-amber-700` : botonSecundario}
            >
              ⚠️ Se acaban ({insumosEnAlerta.length})
            </button>
            <button
              type="button"
              aria-pressed={filtroStock === 'negativos'}
              onClick={() => setFiltroStock('negativos')}
              className={filtroStock === 'negativos' ? botonElegido : insumosEnNegativo.length > 0 ? botonPeligro : botonSecundario}
            >
              ⛔ En negativo ({insumosEnNegativo.length})
            </button>
            {isAdmin && (
              <button type="button" aria-pressed={filtroStock === 'inactivos'} onClick={() => setFiltroStock('inactivos')} className={botonOpcion(filtroStock === 'inactivos')}>
                Inactivos
              </button>
            )}
            <p className="sm:ml-auto">
              Lo que hay vale <strong className={`text-nombre font-extrabold ${dinero}`}>{formatPrice(valorTotalInventario)}</strong>
            </p>
          </div>

          {insumosFiltrados.length === 0 ? (
            <div className={`${panel} flex flex-col items-center gap-3 p-6 text-center`}>
              <p className="text-nombre font-bold">No hay insumos aquí</p>
              {isAdmin && (
                <button type="button" onClick={abrirModalCrearInsumo} className={botonElegido}>
                  + Nuevo insumo
                </button>
              )}
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {insumosFiltrados.map((insumo) => {
                const stockActual = Number(insumo.stock_actual)
                const stockMin = Number(insumo.stock_minimo)
                const costo = Number(insumo.costo_unitario || 0)
                const valorTotal = Math.max(0, stockActual) * costo

                const esNegativo = stockActual < 0
                const esAlerta = stockActual <= stockMin && !esNegativo

                return (
                  <li
                    key={insumo.id}
                    className={`${panel} flex flex-col gap-3 p-3 xl:flex-row xl:items-center ${!insumo.activo ? '!bg-slate-100' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-nombre font-extrabold break-words">
                        {insumo.nombre}
                        {!insumo.activo && <span className="ml-2 rounded-lg bg-slate-800 px-2 text-min text-white">Inactivo</span>}
                      </p>
                      <p className="text-min">
                        Mínimo {formatCantidad(stockMin, insumo.unidad)} · {formatPrice(costo)} por {insumo.unidad}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 xl:w-[360px] xl:justify-end xl:text-right">
                      <p className={`text-min font-bold ${dinero}`}>Vale {formatPrice(valorTotal)}</p>
                      <p
                        className={`rounded-lg px-2 py-1 text-nombre font-extrabold ${
                          esNegativo ? 'bg-red-800 text-white' : esAlerta ? 'bg-amber-200' : ''
                        }`}
                      >
                        {esNegativo ? '⛔ ' : esAlerta ? '⚠️ ' : 'Hay '}
                        {formatCantidad(stockActual, insumo.unidad)}
                      </p>
                      {(esNegativo || esAlerta) && (
                        <p className={`w-full text-min font-bold ${esNegativo ? 'text-red-800' : ''}`}>
                          {esNegativo ? 'Falta registrar la compra' : 'Se está acabando'}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:flex-wrap">
                      <button type="button" onClick={() => abrirModalMovimiento(insumo, 'entrada')} className={botonElegido}>
                        + Entrada
                      </button>
                      <button type="button" onClick={() => abrirModalMovimiento(insumo, 'merma')} className={botonPeligro}>
                        − Merma
                      </button>
                      {isAdmin && (
                        <>
                          <button type="button" onClick={() => abrirModalEditarInsumo(insumo)} className={botonSecundario}>
                            ✏️ Editar
                          </button>
                          <button type="button" onClick={() => setInsumoAConfirmar(insumo)} className={botonSecundario}>
                            {insumo.activo ? 'Inactivar' : 'Activar'}
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* ===================== CARTA Y RECETAS ===================== */}
      {activeTab === 'carta-recetas' && (
        <div className="flex flex-col gap-3">
          <input
            type="search"
            aria-label="Buscar plato"
            value={busquedaPlato}
            onChange={(e) => setBusquedaPlato(e.target.value)}
            placeholder="🔍 Buscar plato"
            className={campo}
          />

          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={filtroEstadoPlato === 'todos'} onClick={() => setFiltroEstadoPlato('todos')} className={botonOpcion(filtroEstadoPlato === 'todos')}>
              Todos ({productos.length})
            </button>
            <button type="button" aria-pressed={filtroEstadoPlato === 'disponibles'} onClick={() => setFiltroEstadoPlato('disponibles')} className={botonOpcion(filtroEstadoPlato === 'disponibles')}>
              ✓ Disponibles ({productos.filter((p) => p.disponible).length})
            </button>
            <button type="button" aria-pressed={filtroEstadoPlato === 'agotados'} onClick={() => setFiltroEstadoPlato('agotados')} className={botonOpcion(filtroEstadoPlato === 'agotados')}>
              ✕ Agotados ({productos.filter((p) => !p.disponible).length})
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Categorías" role="group">
            <button type="button" aria-pressed={filtroCategoriaPlato === 'todas'} onClick={() => setFiltroCategoriaPlato('todas')} className={`${botonOpcion(filtroCategoriaPlato === 'todas')} shrink-0 whitespace-nowrap`}>
              Todas las categorías
            </button>
            {categorias.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={filtroCategoriaPlato === String(cat.id)}
                onClick={() => setFiltroCategoriaPlato(String(cat.id))}
                className={`${botonOpcion(filtroCategoriaPlato === String(cat.id))} shrink-0 whitespace-nowrap`}
              >
                {cat.nombre}
              </button>
            ))}
          </div>

          {productosFiltrados.length === 0 ? (
            <div className={`${panel} flex flex-col items-center gap-3 p-6 text-center`}>
              <p className="text-nombre font-bold">No hay platos aquí</p>
              {isAdmin && (
                <button type="button" onClick={abrirModalCrearPlato} className={botonElegido}>
                  + Nuevo plato
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {productosFiltrados.map((prod) => {
                const recetaDelPlato = recetasPorProducto.get(prod.id) || []
                const tieneReceta = recetaDelPlato.length > 0

                // Costo estimado de insumos de este plato
                const costoEstimado = recetaDelPlato.reduce((sum, r) => {
                  const insumo = r.insumos || insumosMap.get(r.insumo_id)
                  return sum + Number(r.cantidad) * Number(insumo?.costo_unitario || 0)
                }, 0)

                // Margen estimado %
                const margen =
                  prod.precio > 0 ? Math.max(0, ((prod.precio - costoEstimado) / prod.precio) * 100) : 0

                // Resumen de ingredientes
                const resumenIngredientes = tieneReceta
                  ? recetaDelPlato
                      .map((r) => {
                        const insumo = r.insumos || insumosMap.get(r.insumo_id)
                        return `${formatCantidad(r.cantidad)} ${insumo?.unidad || 'und'} ${
                          insumo?.nombre || 'insumo'
                        }`
                      })
                      .join(', ')
                  : null

                const nombreCategoria =
                  prod.categorias?.nombre ||
                  categorias.find((c) => c.id === prod.categoria_id)?.nombre ||
                  'Sin categoría'

                const envaseAsignado =
                  prod.envases || (prod.envase_id ? envasesMap.get(prod.envase_id) : null) || null

                return (
                  <article
                    key={prod.id}
                    className={`${panel} flex flex-col gap-3 p-4 ${!prod.disponible ? '!border-2 !border-red-800 !bg-red-50' : ''}`}
                  >
                    <div>
                      <p className="text-min">{nombreCategoria}</p>
                      <h3 className="text-nombre font-extrabold break-words">{prod.nombre}</h3>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-titulo font-extrabold ${dinero}`}>{formatPrice(prod.precio)}</span>
                      <Interruptor
                        activo={prod.disponible}
                        si="Disponible"
                        no="Agotado"
                        onCambiar={() => void handleToggleDisponiblePlato(prod)}
                      />
                    </div>

                    {tieneReceta && (
                      <p className="text-min">
                        Cuesta {formatPrice(costoEstimado)} · Ganancia {margen.toFixed(0)}%
                      </p>
                    )}

                    {envaseAsignado && envaseAsignado.activo !== false && (
                      <p>
                        <span className={`${marcaParaLlevar} !text-min`}>
                          🥡 {envaseAsignado.nombre} +{formatPrice(Number(envaseAsignado.precio_adicional) || 0)}
                        </span>
                      </p>
                    )}

                    {tieneReceta ? (
                      <p className="text-min line-clamp-3">
                        <strong>Gasta: </strong>
                        {resumenIngredientes}
                      </p>
                    ) : (
                      <p>
                        <span className={`${marcaNota} !text-min`}>⚠️ Sin receta</span>
                      </p>
                    )}

                    {isAdmin && (
                      <button type="button" onClick={() => void abrirModalEditarPlato(prod)} className={`${botonSecundario} mt-auto`}>
                        ✏️ Editar
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================== ENVASES (PARA LLEVAR) ===================== */}
      {activeTab === 'envases' && (
        <div className="flex flex-col gap-3">
          {migracionEnvasesPendiente && (
            <p className={avisoAtencion}>
              ⚠ Los envases todavía no están activados: falta actualizar la base de datos (migración 008).
            </p>
          )}

          <input
            type="search"
            aria-label="Buscar envase"
            value={busquedaEnvase}
            onChange={(e) => setBusquedaEnvase(e.target.value)}
            placeholder="🔍 Buscar envase"
            className={campo}
          />

          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={filtroEstadoEnvase === 'activos'} onClick={() => setFiltroEstadoEnvase('activos')} className={botonOpcion(filtroEstadoEnvase === 'activos')}>
              Activos ({envasesActivos.length})
            </button>
            <button type="button" aria-pressed={filtroEstadoEnvase === 'todos'} onClick={() => setFiltroEstadoEnvase('todos')} className={botonOpcion(filtroEstadoEnvase === 'todos')}>
              Todos ({envases.length})
            </button>
            {isAdmin && (
              <button type="button" aria-pressed={filtroEstadoEnvase === 'inactivos'} onClick={() => setFiltroEstadoEnvase('inactivos')} className={botonOpcion(filtroEstadoEnvase === 'inactivos')}>
                Inactivos
              </button>
            )}
          </div>

          {envasesFiltrados.length === 0 ? (
            <div className={`${panel} flex flex-col items-center gap-3 p-6 text-center`}>
              <p className="text-nombre font-bold">No hay envases aquí</p>
              {isAdmin && !migracionEnvasesPendiente && (
                <button type="button" onClick={abrirModalCrearEnvase} className={botonElegido}>
                  + Nuevo envase
                </button>
              )}
            </div>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {envasesFiltrados.map((env) => {
                const cantPlatos = conteoPlatosPorEnvase.get(env.id) || 0
                return (
                  <li key={env.id} className={`${panel} flex flex-col gap-2 p-4 ${!env.activo ? '!bg-slate-100' : ''}`}>
                    <p className="text-nombre font-extrabold break-words">
                      🥡 {env.nombre}
                      {!env.activo && <span className="ml-2 rounded-lg bg-slate-800 px-2 text-min text-white">Inactivo</span>}
                    </p>
                    {env.descripcion && <p className="text-min">{env.descripcion}</p>}
                    <p className={`text-titulo font-extrabold ${dinero}`}>+{formatPrice(Number(env.precio_adicional) || 0)}</p>
                    <p className="text-min">
                      En {cantPlatos} plato{cantPlatos !== 1 ? 's' : ''}
                    </p>
                    {isAdmin && (
                      <div className="mt-auto grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => abrirModalEditarEnvase(env)} className={botonSecundario}>
                          ✏️ Editar
                        </button>
                        <button type="button" onClick={() => void handleToggleActivoEnvase(env)} className={botonSecundario}>
                          {env.activo ? 'Inactivar' : 'Activar'}
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* ===================== MOVIMIENTOS Y MERMAS ===================== */}
      {activeTab === 'auditoria' && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className={`${panel} p-4`}>
              <p>Perdido en mermas este mes</p>
              <p className="text-titulo font-extrabold text-red-800">{totalesMes ? formatPrice(totalesMes.mermas) : '—'}</p>
            </div>
            <div className={`${panel} p-4`}>
              <p>Costo de lo vendido este mes</p>
              <p className={`text-titulo font-extrabold ${dinero}`}>{totalesMes ? formatPrice(totalesMes.consumo) : '—'}</p>
            </div>
          </div>

          <input
            type="search"
            aria-label="Buscar movimiento"
            value={busquedaAuditoria}
            onChange={(e) => setBusquedaAuditoria(e.target.value)}
            placeholder="🔍 Buscar insumo o motivo"
            className={campo}
          />

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['todos', 'Todos'],
                ['entrada', '📥 Entradas'],
                ['consumo', '🍽️ Ventas'],
                ['merma', '🗑️ Mermas'],
                ['ajustes', '⚖️ Ajustes'],
              ] as const
            ).map(([valor, texto]) => (
              <button
                key={valor}
                type="button"
                aria-pressed={filtroTipoAuditoria === valor}
                onClick={() => setFiltroTipoAuditoria(valor)}
                className={botonOpcion(filtroTipoAuditoria === valor)}
              >
                {texto}
              </button>
            ))}
          </div>

          {cargandoMovimientos ? (
            <p className="py-16 text-center font-bold">Cargando...</p>
          ) : movimientosFiltrados.length === 0 ? (
            <p className={`${panel} p-6 text-center text-nombre font-bold`}>No hay movimientos aquí</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {movimientosFiltrados.map((mov) => {
                const insumo = mov.insumos
                const nombreInsumo = insumo?.nombre || 'Insumo sin nombre'
                const unidad = insumo?.unidad || 'und'
                const esPositivo = mov.tipo === 'entrada' || mov.tipo === 'ajuste_positivo'

                return (
                  <li key={mov.id} className={`${panel} flex flex-col gap-2 p-3 md:flex-row md:items-center md:gap-4`}>
                    <div className="flex items-center justify-between gap-3 md:w-[45%]">
                      <p className="min-w-0 text-nombre font-extrabold break-words">{nombreInsumo}</p>
                      <p className={`shrink-0 text-nombre font-extrabold ${esPositivo ? 'text-emerald-800' : 'text-red-800'}`}>
                        {esPositivo ? '+' : '-'}
                        {formatCantidad(Number(mov.cantidad), unidad)}
                      </p>
                    </div>
                    <p>
                      <span
                        className={`inline-block rounded-lg px-2 py-0.5 text-min font-bold md:w-36 md:text-center ${
                          mov.tipo === 'entrada'
                            ? 'bg-emerald-100 text-emerald-900'
                            : mov.tipo === 'merma'
                              ? 'bg-red-100 text-red-900'
                              : mov.tipo === 'consumo'
                                ? 'bg-slate-200'
                                : 'bg-amber-200'
                        }`}
                      >
                        {mov.tipo === 'entrada'
                          ? '📥 Entrada'
                          : mov.tipo === 'merma'
                            ? '🗑️ Merma'
                            : mov.tipo === 'consumo'
                              ? '🍽️ Venta'
                              : mov.tipo === 'ajuste_positivo'
                                ? '➕ Ajuste'
                                : '➖ Ajuste'}
                      </span>
                    </p>
                    <p className="min-w-0 flex-1 text-min break-words">
                      {formatFecha(mov.fecha)}
                      {mov.motivo ? ` · ${mov.motivo}` : ''}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* ===================== CONFIRMAR INACTIVAR / ACTIVAR INSUMO ===================== */}
      {insumoAConfirmar && (
        <Dialogo
          titulo={`¿${insumoAConfirmar.activo ? 'Inactivar' : 'Activar'} ${insumoAConfirmar.nombre}?`}
          onCerrar={() => setInsumoAConfirmar(null)}
          pie={
            <>
              <button
                type="button"
                onClick={() => {
                  const insumo = insumoAConfirmar
                  setInsumoAConfirmar(null)
                  void handleToggleActivoInsumo(insumo)
                }}
                className={insumoAConfirmar.activo ? `${botonPeligroLleno} min-h-[64px]` : botonPrincipal}
              >
                {insumoAConfirmar.activo ? 'Sí, inactivar' : 'Sí, activar'}
              </button>
              <button type="button" onClick={() => setInsumoAConfirmar(null)} className={botonSecundario}>
                No, volver
              </button>
            </>
          }
        />
      )}

      {/* ===================== CREAR / EDITAR INSUMO (SOLO ADMIN) ===================== */}
      {modalInsumoAbierto && (
        <Dialogo
          titulo={insumoEditando ? 'Editar insumo' : 'Nuevo insumo'}
          onCerrar={() => setModalInsumoAbierto(false)}
          bloqueado={guardandoInsumo}
          pie={
            <button type="submit" form="form-insumo" disabled={guardandoInsumo} className={botonPrincipal}>
              {guardandoInsumo ? 'Guardando...' : insumoEditando ? 'Guardar cambios' : 'Crear insumo'}
            </button>
          }
        >
          <form id="form-insumo" onSubmit={handleGuardarInsumo} className="flex flex-col gap-4">
            <label className="font-bold">
              Nombre
              <input
                type="text"
                required
                value={formNombre}
                onChange={(e) => setFormNombre(e.target.value)}
                placeholder="Ej: Carne de res"
                className={`${campo} mt-1 font-normal`}
              />
            </label>

            <div className="grid grid-cols-2 gap-3 items-end">
              <label className="font-bold">
                Se mide en
                <select value={formUnidad} onChange={(e) => setFormUnidad(e.target.value)} className={`${campo} mt-1 font-normal`}>
                  {UNIDADES_DISPONIBLES.map((u) => (
                    <option key={u} value={u}>
                      {NOMBRES_UNIDAD[u] ?? u}
                    </option>
                  ))}
                </select>
              </label>

              <label className="font-bold">
                Avisar si quedan
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={formStockMinimo}
                  onChange={(e) => setFormStockMinimo(e.target.value)}
                  className={`${campo} mt-1 font-normal`}
                />
              </label>

              <label className="font-bold">
                Costo por unidad
                <input
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  value={formCostoUnitario}
                  onChange={(e) => setFormCostoUnitario(e.target.value)}
                  placeholder="0"
                  className={`${campo} mt-1 font-normal`}
                />
              </label>

              {!insumoEditando && (
                <label className="font-bold">
                  Cuánto hay hoy
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={formStockInicial}
                    onChange={(e) => setFormStockInicial(e.target.value)}
                    className={`${campo} mt-1 font-normal`}
                  />
                </label>
              )}
            </div>

            {insumoEditando && (
              <Interruptor activo={formActivo} si="Activo" no="Inactivo" onCambiar={() => setFormActivo(!formActivo)} />
            )}
          </form>
        </Dialogo>
      )}

      {/* ===================== ENTRADA / MERMA / AJUSTE ===================== */}
      {modalMovimientoAbierto && insumoSeleccionadoMov && (
        <Dialogo
          titulo={`${tituloMovimiento}: ${insumoSeleccionadoMov.nombre}`}
          onCerrar={() => setModalMovimientoAbierto(false)}
          bloqueado={guardandoMovimiento}
          pie={
            <>
              <p className="flex items-center justify-between gap-3">
                <span>
                  Hay {formatCantidad(Number(insumoSeleccionadoMov.stock_actual), insumoSeleccionadoMov.unidad)}
                </span>
                <strong className="text-nombre font-extrabold">
                  Quedará{' '}
                  {formatCantidad(
                    Number(insumoSeleccionadoMov.stock_actual) + (sumaMovimiento ? 1 : -1) * (Number(movCantidad) || 0),
                    insumoSeleccionadoMov.unidad
                  )}
                </strong>
              </p>
              <button
                type="submit"
                form="form-movimiento"
                disabled={guardandoMovimiento}
                className={movTipo === 'merma' ? `${botonPeligroLleno} min-h-[64px]` : botonPrincipal}
              >
                {guardandoMovimiento ? 'Guardando...' : `Registrar ${tituloMovimiento.toLowerCase()}`}
              </button>
            </>
          }
        >
          <form id="form-movimiento" onSubmit={handleRegistrarMovimiento} className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Tipo de movimiento">
              {(
                [
                  ['entrada', '📥 Entrada'],
                  ['merma', '🗑️ Merma'],
                  ['ajuste_positivo', '➕ Ajuste: hay más'],
                  ['ajuste_negativo', '➖ Ajuste: hay menos'],
                ] as const
              ).map(([valor, texto]) => (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={movTipo === valor}
                  onClick={() => cambiarTipoMovimiento(valor)}
                  className={botonOpcion(movTipo === valor)}
                >
                  {texto}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <label className="font-bold">
                Cantidad ({insumoSeleccionadoMov.unidad})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  required
                  value={movCantidad}
                  onChange={(e) => setMovCantidad(e.target.value)}
                  className={`${campo} mt-1 !text-titulo font-extrabold`}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {[0.5, 1, 5, 10].map((v) => (
                  <button key={v} type="button" onClick={() => sumarCantidadRapida(v)} className={`${botonSecundario} flex-1`}>
                    +{v.toLocaleString('es-CO')}
                  </button>
                ))}
                <button type="button" onClick={() => setMovCantidad('1')} className={botonSecundario}>
                  Volver a 1
                </button>
              </div>
            </div>

            <label className="font-bold">
              Motivo
              <input
                type="text"
                required
                value={movMotivo}
                onChange={(e) => setMovMotivo(e.target.value)}
                placeholder={movTipo === 'entrada' ? 'Ej: Compra del mercado' : movTipo === 'merma' ? 'Ej: Se dañó' : 'Ej: Conteo semanal'}
                className={`${campo} mt-1 font-normal`}
              />
            </label>
          </form>
        </Dialogo>
      )}

      {/* ===================== CREAR / EDITAR PLATO Y RECETA (SOLO ADMIN) ===================== */}
      {modalPlatoAbierto && isAdmin && (
        <Dialogo
          titulo={platoEditando ? `Editar ${platoEditando.nombre}` : 'Nuevo plato'}
          onCerrar={() => setModalPlatoAbierto(false)}
          bloqueado={guardandoPlato}
          pie={
            <button
              type="submit"
              form="form-plato"
              disabled={
                guardandoPlato ||
                !formPlatoNombre.trim() ||
                !formPlatoCategoriaId ||
                !formPlatoPrecio ||
                isNaN(Number(formPlatoPrecio)) ||
                Number(formPlatoPrecio) <= 0
              }
              className={botonPrincipal}
            >
              {guardandoPlato ? 'Guardando...' : 'Guardar plato'}
            </button>
          }
        >
          <form id="form-plato" onSubmit={handleGuardarPlato} className="flex flex-col gap-4">
            <label className="font-bold">
              Nombre
              <input
                type="text"
                required
                value={formPlatoNombre}
                onChange={(e) => setFormPlatoNombre(e.target.value)}
                placeholder="Ej: Cazuela de mariscos"
                className={`${campo} mt-1 font-normal`}
              />
            </label>

            <label className="font-bold">
              Precio
              <input
                type="number"
                inputMode="numeric"
                step="100"
                min="100"
                required
                value={formPlatoPrecio}
                onChange={(e) => setFormPlatoPrecio(e.target.value)}
                placeholder="Ej: 35000"
                className={`${campo} mt-1 !text-titulo font-extrabold !text-emerald-800`}
              />
            </label>

            <div className="flex flex-col gap-2">
              <label htmlFor="plato-categoria" className="font-bold">Categoría</label>
              {mostrarCrearCategoria ? (
                <div className="flex gap-2">
                  <input
                    id="plato-categoria"
                    type="text"
                    value={nuevaCatNombre}
                    onChange={(e) => setNuevaCatNombre(e.target.value)}
                    placeholder="Nueva categoría"
                    className={campo}
                  />
                  <button
                    type="button"
                    onClick={handleCrearCategoriaRapida}
                    disabled={guardandoCategoria || !nuevaCatNombre.trim()}
                    className={`${botonElegido} shrink-0 disabled:!bg-slate-200 disabled:!border-slate-200 disabled:!text-slate-700`}
                  >
                    {guardandoCategoria ? 'Creando...' : 'Crear'}
                  </button>
                </div>
              ) : (
                <select
                  id="plato-categoria"
                  required
                  value={formPlatoCategoriaId}
                  onChange={(e) => setFormPlatoCategoriaId(e.target.value)}
                  className={campo}
                >
                  <option value="">Elige la categoría</option>
                  {categorias.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.nombre}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" onClick={() => setMostrarCrearCategoria(!mostrarCrearCategoria)} className={`${botonSecundario} self-start`}>
                {mostrarCrearCategoria ? 'Volver a la lista' : '+ Nueva categoría'}
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="plato-envase" className="font-bold">🥡 Envase para llevar</label>
              {mostrarCrearEnvaseRapido ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="plato-envase"
                    type="text"
                    value={nuevoEnvaseRapidoNombre}
                    onChange={(e) => setNuevoEnvaseRapidoNombre(e.target.value)}
                    placeholder="Ej: Porta sopa"
                    className={campo}
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="Precio del envase"
                    step="100"
                    min="0"
                    value={nuevoEnvaseRapidoPrecio}
                    onChange={(e) => setNuevoEnvaseRapidoPrecio(e.target.value)}
                    placeholder="1000"
                    className={`${campo} sm:!w-36`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleCrearEnvaseRapido()}
                    disabled={guardandoEnvaseRapido || !nuevoEnvaseRapidoNombre.trim()}
                    className={`${botonElegido} shrink-0 disabled:!bg-slate-200 disabled:!border-slate-200 disabled:!text-slate-700`}
                  >
                    {guardandoEnvaseRapido ? 'Creando...' : 'Crear envase'}
                  </button>
                </div>
              ) : (
                <select id="plato-envase" value={formPlatoEnvaseId} onChange={(e) => setFormPlatoEnvaseId(e.target.value)} className={campo}>
                  <option value="">Sin envase</option>
                  {envases
                    .filter((e) => e.activo || String(e.id) === formPlatoEnvaseId)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nombre} (+{formatPrice(Number(e.precio_adicional) || 0)})
                        {!e.activo ? ' [Inactivo]' : ''}
                      </option>
                    ))}
                </select>
              )}
              {!migracionEnvasesPendiente && (
                <button type="button" onClick={() => setMostrarCrearEnvaseRapido(!mostrarCrearEnvaseRapido)} className={`${botonSecundario} self-start`}>
                  {mostrarCrearEnvaseRapido ? 'Volver a la lista' : '+ Nuevo envase'}
                </button>
              )}
            </div>

            {gruposOpciones.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="font-bold">¿Qué debe preguntar el mesero al pedirlo?</p>
                <div className="flex flex-wrap gap-2">
                  {gruposOpciones.map((g) => {
                    const activa = formPlatoOpciones.includes(g.id)
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={activa}
                        onClick={() =>
                          setFormPlatoOpciones((prev) => (activa ? prev.filter((x) => x !== g.id) : [...prev, g.id]))
                        }
                        className={`${botonOpcion(activa)} flex-col !gap-0 !items-start !text-left py-1`}
                      >
                        <span>
                          {activa ? '✓ ' : ''}
                          {g.nombre}
                        </span>
                        <span className="text-min font-normal">{g.opciones.join(', ')}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <Interruptor
              activo={formPlatoDisponible}
              si="Disponible para vender"
              no="Agotado"
              onCambiar={() => setFormPlatoDisponible(!formPlatoDisponible)}
            />

            <div className="flex flex-col gap-3 border-t border-slate-300 pt-4">
              <h3 className="text-nombre font-extrabold">Receta: lo que gasta del inventario</h3>

              {formFilasReceta.map((fila, index) => {
                const insumoActual = insumosMap.get(Number(fila.insumo_id))
                const costoSubtotal = Number(fila.cantidad || 0) * Number(insumoActual?.costo_unitario || 0)

                return (
                  <div key={index} className="flex flex-col gap-2 border-b border-slate-300 pb-3">
                    <select
                      aria-label={`Insumo ${index + 1}`}
                      value={fila.insumo_id}
                      onChange={(e) => actualizarFilaReceta(index, 'insumo_id', e.target.value)}
                      className={campo}
                    >
                      <option value="">Elige el insumo</option>
                      {insumos
                        .filter((ins) => ins.activo || String(ins.id) === String(fila.insumo_id))
                        .map((ins) => {
                          const yaSeleccionado = formFilasReceta.some(
                            (f, i) => i !== index && String(f.insumo_id) === String(ins.id)
                          )
                          return (
                            <option key={ins.id} value={ins.id} disabled={yaSeleccionado}>
                              {ins.nombre} ({ins.unidad}){yaSeleccionado ? ' — ya está' : ''}
                            </option>
                          )
                        })}
                    </select>
                    <div className="flex items-end justify-between gap-3">
                      <label className="w-32 text-min font-bold">
                        Cantidad{insumoActual ? ` (${insumoActual.unidad})` : ''}
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0.01"
                          value={fila.cantidad}
                          onChange={(e) => actualizarFilaReceta(index, 'cantidad', e.target.value)}
                          className={`${campo} mt-1 font-normal`}
                        />
                      </label>
                      <span className="self-center text-min">{costoSubtotal > 0 ? formatPrice(costoSubtotal) : ''}</span>
                      <button type="button" onClick={() => eliminarFilaReceta(index)} className={botonPeligro}>
                        🗑️ Quitar
                      </button>
                    </div>
                  </div>
                )
              })}

              <button type="button" onClick={agregarFilaReceta} className={botonSecundario}>
                + Agregar insumo
              </button>

              {formFilasReceta.length > 0 && (
                <p className="flex flex-wrap justify-between gap-2">
                  <span>
                    Cuesta <strong>{formatPrice(costoTotalEstimadoModal)}</strong>
                  </span>
                  <span>
                    Ganancia{' '}
                    <strong className={dinero}>
                      {Number(formPlatoPrecio) > 0
                        ? `${formatPrice(Math.max(0, Number(formPlatoPrecio) - costoTotalEstimadoModal))} (${Math.max(
                            0,
                            ((Number(formPlatoPrecio) - costoTotalEstimadoModal) / Number(formPlatoPrecio)) * 100
                          ).toFixed(0)}%)`
                        : '-'}
                    </strong>
                  </span>
                </p>
              )}
            </div>
          </form>
        </Dialogo>
      )}

      {/* ===================== CREAR / EDITAR ENVASE (SOLO ADMIN) ===================== */}
      {modalEnvaseAbierto && isAdmin && (
        <Dialogo
          titulo={envaseEditando ? 'Editar envase' : 'Nuevo envase'}
          onCerrar={() => setModalEnvaseAbierto(false)}
          bloqueado={guardandoEnvase}
          pie={
            <button type="submit" form="form-envase" disabled={guardandoEnvase} className={botonPrincipal}>
              {guardandoEnvase ? 'Guardando...' : envaseEditando ? 'Guardar cambios' : 'Crear envase'}
            </button>
          }
        >
          <form id="form-envase" onSubmit={handleGuardarEnvase} className="flex flex-col gap-4">
            <label className="font-bold">
              Nombre
              <input
                type="text"
                required
                value={formEnvaseNombre}
                onChange={(e) => setFormEnvaseNombre(e.target.value)}
                placeholder="Ej: Porta sopa"
                className={`${campo} mt-1 font-normal`}
              />
            </label>

            <label className="font-bold">
              Descripción (opcional)
              <input
                type="text"
                value={formEnvaseDescripcion}
                onChange={(e) => setFormEnvaseDescripcion(e.target.value)}
                placeholder="Ej: Para sopas y cazuelas"
                className={`${campo} mt-1 font-normal`}
              />
            </label>

            <div className="flex flex-col gap-2">
              <label className="font-bold">
                Cuánto se cobra
                <input
                  type="number"
                  inputMode="numeric"
                  step="100"
                  min="0"
                  required
                  value={formEnvasePrecio}
                  onChange={(e) => setFormEnvasePrecio(e.target.value)}
                  placeholder="1000"
                  className={`${campo} mt-1 !text-titulo font-extrabold !text-emerald-800`}
                />
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[500, 1000, 1500, 2000, 2500, 3000].map((val) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={Number(formEnvasePrecio) === val}
                    onClick={() => setFormEnvasePrecio(String(val))}
                    className={botonOpcion(Number(formEnvasePrecio) === val)}
                  >
                    {formatPrice(val)}
                  </button>
                ))}
              </div>
            </div>

            {envaseEditando && (
              <Interruptor
                activo={formEnvaseActivo}
                si="Activo"
                no="Inactivo: no se cobra"
                onCambiar={() => setFormEnvaseActivo(!formEnvaseActivo)}
              />
            )}
          </form>
        </Dialogo>
      )}
    </div>
  )
}

export default Inventario
