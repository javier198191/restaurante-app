import writeExcelFile from 'write-excel-file/browser'
import { getFechaArchivoStamp } from './csvExport'
import { traerTodasLasFilas } from './paginacion'
import { supabase } from './supabase'
import type { VentaRapidaItem } from '../types/database'

/**
 * Reporte de cierre de turno en un solo Excel (.xlsx) con cuatro hojas:
 * Resumen, Ventas por producto, Inventario (vendido y lo que queda) y Egresos.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

interface TurnoReporte {
  id: number
  fecha_apertura: string
  fecha_cierre: string | null
  base_inicial: number | null
  efectivo_esperado: number | null
  efectivo_contado: number | null
  diferencia: number | null
}

export interface MovCaja {
  id: number
  tipo: 'ingreso' | 'egreso'
  categoria: string
  concepto: string
  monto: number
  metodo_pago: string
  pedido_id: number | null
  fecha: string
}

export interface DetalleVendido {
  id: number
  producto_id: number
  cantidad: number
  precio_unitario: number | null
  recargo_envase: number | null
  productos: { nombre: string; precio: number; categorias: { nombre: string } | null } | null
}

export interface VentaRapidaTurno {
  id: number
  total: number
  anulada: boolean
  items: VentaRapidaItem[] | null
}

export interface MovInventario {
  id: number
  insumo_id: number
  tipo: string
  cantidad: number
  motivo: string | null
  fecha: string
}

interface InsumoReporte {
  id: number
  nombre: string
  unidad: string
  stock_actual: number
  stock_minimo: number
  costo_unitario: number
  activo: boolean
}

export type Celda = { value: string | number; format?: string; fontWeight?: 'bold'; backgroundColor?: string; textColor?: string } | null

export const PESOS = '"$"#,##0'
export const num = (v: unknown): number => Number(v) || 0
const redondear = (v: number): number => Math.round(v * 1000) / 1000
export const texto = (value: string): Celda => ({ value })
export const cantidad = (value: number): Celda => ({ value: redondear(value) })
export const pesos = (value: number): Celda => ({ value: Math.round(value), format: PESOS })
export const negrita = (celda: Celda): Celda => celda && { ...celda, fontWeight: 'bold' }
export const encabezado = (titulos: string[]): Celda[] =>
  titulos.map((value) => ({ value, fontWeight: 'bold', backgroundColor: '#1E3A8A', textColor: '#FFFFFF' }))
export const fechaTexto = (f: string | null): string =>
  f ? new Date(f).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : ''

async function cargarDatos(turnoId: number) {
  const { data, error } = await db
    .from('turnos_caja')
    .select('id, fecha_apertura, fecha_cierre, base_inicial, efectivo_esperado, efectivo_contado, diferencia')
    .eq('id', turnoId)
    .single()
  if (error) throw error
  const turno = data as TurnoReporte

  const [caja, rapidas, movsInventario, insumos] = await Promise.all([
    traerTodasLasFilas<MovCaja>((a, b) =>
      db
        .from('movimientos_caja')
        .select('id, tipo, categoria, concepto, monto, metodo_pago, pedido_id, fecha')
        .eq('turno_id', turnoId)
        .order('id')
        .range(a, b)
    ),
    traerTodasLasFilas<VentaRapidaTurno>((a, b) =>
      db.from('ventas_rapidas').select('id, total, anulada, items').eq('turno_id', turnoId).order('id').range(a, b)
    ),
    // Sin límite superior: lo ocurrido después del cierre se resta para saber cuánto quedaba
    traerTodasLasFilas<MovInventario>((a, b) =>
      db
        .from('movimientos_inventario')
        .select('id, insumo_id, tipo, cantidad, motivo, fecha')
        .gte('fecha', turno.fecha_apertura)
        .order('id')
        .range(a, b)
    ),
    traerTodasLasFilas<InsumoReporte>((a, b) =>
      db
        .from('insumos')
        .select('id, nombre, unidad, stock_actual, stock_minimo, costo_unitario, activo')
        .order('id')
        .range(a, b)
    ),
  ])

  // Cada cobro de mesa guarda en caja el pedido que se pagó
  const pedidoIds = [...new Set(caja.flatMap((m) => (m.tipo === 'ingreso' && m.pedido_id ? [m.pedido_id] : [])))]
  const detalles: DetalleVendido[] = []
  for (let i = 0; i < pedidoIds.length; i += 200) {
    const grupo = pedidoIds.slice(i, i + 200)
    detalles.push(
      ...(await traerTodasLasFilas<DetalleVendido>((a, b) =>
        db
          .from('detalle_pedido')
          .select('id, producto_id, cantidad, precio_unitario, recargo_envase, productos(nombre, precio, categorias(nombre))')
          .in('pedido_id', grupo)
          .order('id')
          .range(a, b)
      ))
    )
  }

  return { turno, caja, rapidas, movsInventario, insumos, detalles }
}

type DatosTurno = Awaited<ReturnType<typeof cargarDatos>>

export function hojaVentas({ detalles, rapidas }: { detalles: DetalleVendido[]; rapidas: VentaRapidaTurno[] }) {
  const porProducto = new Map<
    number,
    { nombre: string; categoria: string; mesas: number; rapida: number; envases: number; total: number }
  >()
  const obtener = (id: number, nombre: string) => {
    let fila = porProducto.get(id)
    if (!fila) {
      fila = { nombre, categoria: '', mesas: 0, rapida: 0, envases: 0, total: 0 }
      porProducto.set(id, fila)
    }
    return fila
  }

  let totalMesas = 0
  for (const d of detalles) {
    const cant = num(d.cantidad)
    const total = num(d.precio_unitario ?? d.productos?.precio) * cant
    const fila = obtener(d.producto_id, d.productos?.nombre ?? `Producto #${d.producto_id}`)
    fila.categoria = d.productos?.categorias?.nombre ?? fila.categoria
    fila.mesas += cant
    fila.envases += num(d.recargo_envase) * cant
    fila.total += total
    totalMesas += total
  }

  let totalRapidas = 0
  for (const venta of rapidas) {
    if (venta.anulada) continue
    for (const item of venta.items ?? []) {
      const cant = num(item.cantidad)
      const fila = obtener(item.producto_id, item.nombre)
      fila.rapida += cant
      fila.envases += num(item.recargo_envase) * cant
      fila.total += num(item.total_linea)
      totalRapidas += num(item.total_linea)
    }
  }

  const filas = [...porProducto.values()].sort((a, b) => b.total - a.total)
  const suma = (campo: 'mesas' | 'rapida' | 'envases' | 'total') => filas.reduce((acc, f) => acc + f[campo], 0)
  const data: Celda[][] = [
    encabezado(['Producto', 'Categoría', 'Cant. en mesas', 'Cant. venta rápida', 'Cantidad total', 'Envases incluidos', 'Total vendido']),
    ...filas.map((f) => [
      texto(f.nombre),
      texto(f.categoria),
      cantidad(f.mesas),
      cantidad(f.rapida),
      cantidad(f.mesas + f.rapida),
      pesos(f.envases),
      pesos(f.total),
    ]),
    [
      texto('TOTAL'),
      null,
      cantidad(suma('mesas')),
      cantidad(suma('rapida')),
      cantidad(suma('mesas') + suma('rapida')),
      pesos(suma('envases')),
      pesos(suma('total')),
    ].map(negrita),
  ]
  return { data, totalMesas, totalRapidas }
}

function hojaInventario({ turno, movsInventario, insumos }: DatosTurno): Celda[][] {
  const cierre = turno.fecha_cierre ? new Date(turno.fecha_cierre).getTime() : Infinity
  const nuevo = () => ({ vendido: 0, entradas: 0, mermas: 0, ajustes: 0, posterior: 0 })
  const porInsumo = new Map<number, ReturnType<typeof nuevo>>()

  for (const m of movsInventario) {
    const acc = porInsumo.get(m.insumo_id) ?? nuevo()
    porInsumo.set(m.insumo_id, acc)
    const cant = Math.abs(num(m.cantidad))
    const suma = m.tipo === 'entrada' || m.tipo === 'ajuste_positivo'

    if (new Date(m.fecha).getTime() > cierre) {
      acc.posterior += suma ? cant : -cant
    } else if (m.tipo === 'consumo') {
      acc.vendido += cant
    } else if (m.tipo === 'ajuste_positivo' && /^anulaci[oó]n/i.test(m.motivo ?? '')) {
      acc.vendido -= cant // Venta anulada: el insumo volvió a bodega
    } else if (m.tipo === 'entrada') {
      acc.entradas += cant
    } else if (m.tipo === 'merma') {
      acc.mermas += cant
    } else {
      acc.ajustes += suma ? cant : -cant
    }
  }

  const filas = insumos
    .filter((i) => i.activo || porInsumo.has(i.id))
    .map((i) => {
      const m = porInsumo.get(i.id) ?? nuevo()
      const queda = num(i.stock_actual) - m.posterior
      return { ...i, ...m, queda, inicial: queda + m.vendido + m.mermas - m.entradas - m.ajustes }
    })
    .sort((a, b) => b.vendido - a.vendido || a.nombre.localeCompare(b.nombre, 'es'))

  return [
    encabezado(['Insumo', 'Unidad', 'Había al abrir', 'Vendido', 'Entradas', 'Mermas', 'Ajustes', 'Queda', 'Stock mínimo', 'Estado', 'Costo de lo vendido']),
    ...filas.map((f) => [
      texto(f.nombre),
      texto(f.unidad),
      cantidad(f.inicial),
      cantidad(f.vendido),
      cantidad(f.entradas),
      cantidad(f.mermas),
      cantidad(f.ajustes),
      negrita(cantidad(f.queda)),
      cantidad(num(f.stock_minimo)),
      texto(f.queda < 0 ? 'NEGATIVO' : f.queda <= num(f.stock_minimo) ? 'BAJO MÍNIMO' : 'OK'),
      pesos(f.vendido * num(f.costo_unitario)),
    ]),
    [
      negrita(texto('TOTAL')),
      ...Array<Celda>(9).fill(null),
      negrita(pesos(filas.reduce((acc, f) => acc + f.vendido * num(f.costo_unitario), 0))),
    ],
  ]
}

function hojaEgresos({ caja }: DatosTurno): Celda[][] {
  const egresos = caja.filter((m) => m.tipo === 'egreso')
  return [
    encabezado(['Fecha y hora', 'Categoría', 'Concepto', 'Método de pago', 'Monto']),
    ...egresos.map((m) => [
      texto(fechaTexto(m.fecha)),
      texto(m.categoria),
      texto(m.concepto),
      texto(m.metodo_pago),
      pesos(num(m.monto)),
    ]),
    [negrita(texto('TOTAL')), null, null, null, negrita(pesos(egresos.reduce((acc, m) => acc + num(m.monto), 0)))],
  ]
}

function hojaResumen({ turno, caja, rapidas }: DatosTurno, totalMesas: number, totalRapidas: number): Celda[][] {
  const sumar = (filtro: (m: MovCaja) => boolean) =>
    caja.filter(filtro).reduce((acc, m) => acc + num(m.monto), 0)
  const ingreso = (categoria: string) => sumar((m) => m.tipo === 'ingreso' && m.categoria === categoria)
  const porMetodo = (metodo: string) => sumar((m) => m.tipo === 'ingreso' && m.metodo_pago === metodo)

  const propinas = ingreso('propina')
  const cobradoMesas = ingreso('venta_mesa')
  const cobradoRapidas = ingreso('venta_rapida')
  const ingresos = sumar((m) => m.tipo === 'ingreso')
  const sinDetalle = Math.round(cobradoMesas + cobradoRapidas - totalMesas - totalRapidas)
  const anuladas = rapidas.filter((v) => v.anulada)

  const data: Celda[][] = [
    encabezado([`Cierre de caja - Turno #${turno.id}`, '']),
    [texto('Apertura'), texto(fechaTexto(turno.fecha_apertura))],
    [texto('Cierre'), texto(turno.fecha_cierre ? fechaTexto(turno.fecha_cierre) : 'Turno abierto')],
    [],
    encabezado(['Ingresos', '']),
    [texto('Ventas en mesas'), pesos(cobradoMesas)],
    [texto('Ventas rápidas'), pesos(cobradoRapidas)],
    [texto('Propinas'), pesos(propinas)],
    [texto('Otros ingresos'), pesos(ingresos - cobradoMesas - cobradoRapidas - propinas)],
    [texto('Total ingresos'), pesos(ingresos)].map(negrita),
    [],
    encabezado(['Ingresos por método de pago', '']),
    [texto('Efectivo'), pesos(porMetodo('efectivo'))],
    [texto('Nequi'), pesos(porMetodo('nequi'))],
    [texto('Datáfono'), pesos(porMetodo('datafono'))],
    [],
    encabezado(['Egresos y arqueo', '']),
    [texto('Total egresos'), pesos(sumar((m) => m.tipo === 'egreso'))],
    [texto('Base inicial'), pesos(num(turno.base_inicial))],
  ]
  if (turno.fecha_cierre) {
    data.push(
      [texto('Efectivo esperado'), pesos(num(turno.efectivo_esperado))],
      [texto('Efectivo contado'), pesos(num(turno.efectivo_contado))],
      [texto('Diferencia'), pesos(num(turno.diferencia))].map(negrita)
    )
  }
  data.push(
    [],
    encabezado(['Control', '']),
    [texto(`Ventas rápidas anuladas (${anuladas.length})`), pesos(anuladas.reduce((acc, v) => acc + num(v.total), 0))],
    [texto('Cobrado en caja sin detalle de producto'), pesos(sinDetalle)]
  )
  if (sinDetalle !== 0) {
    data.push([texto('La hoja Ventas no coincide con lo cobrado en caja: revisa ingresos manuales o pedidos corregidos.'), null])
  }
  return data
}

export const anchos = (...valores: number[]) => valores.map((width) => ({ width }))

/** Genera y descarga el Excel del turno. Lanza un error si no se pudieron leer los datos. */
export async function descargarReporteTurno(turnoId: number): Promise<void> {
  const datos = await cargarDatos(turnoId)
  const ventas = hojaVentas(datos)

  await writeExcelFile([
    { sheet: 'Resumen', data: hojaResumen(datos, ventas.totalMesas, ventas.totalRapidas), columns: anchos(42, 24) },
    { sheet: 'Ventas', data: ventas.data, columns: anchos(34, 20, 16, 19, 16, 18, 18), stickyRowsCount: 1 },
    { sheet: 'Inventario', data: hojaInventario(datos), columns: anchos(30, 10, 16, 12, 12, 12, 12, 12, 14, 16, 20), stickyRowsCount: 1 },
    { sheet: 'Egresos', data: hojaEgresos(datos), columns: anchos(22, 18, 44, 18, 16), stickyRowsCount: 1 },
  ]).toFile(`cierre_caja_turno_${turnoId}_${getFechaArchivoStamp()}.xlsx`)
}
