import writeExcelFile from 'write-excel-file/browser'
import { traerTodasLasFilas } from './paginacion'
import { supabase } from './supabase'
import {
  anchos, cantidad, encabezado, fechaTexto, hojaVentas, negrita, num, pesos, texto,
  type Celda, type DetalleVendido, type MovCaja, type MovInventario, type VentaRapidaTurno,
} from './reporteTurno'

/**
 * Movimientos de un mes (hora de Colombia): el resumen que se ve en el panel y el Excel completo.
 * Un mes se escribe 'AAAA-MM'.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export const mesActual = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).slice(0, 7)

const sumarMes = (mes: string, paso: number): string => {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1 + paso, 1)).toISOString().slice(0, 7)
}

export const nombreMes = (mes: string): string => {
  const t = new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Colombia no cambia de hora: siempre es UTC-5 */
const rango = (mes: string) => ({ desde: `${mes}-01T00:00:00-05:00`, hasta: `${sumarMes(mes, 1)}-01T00:00:00-05:00` })
const diaDe = (fecha: string) => new Date(fecha).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })

/** Meses desde el primer movimiento de caja hasta hoy, del más reciente al más antiguo */
export async function mesesConMovimientos(): Promise<string[]> {
  const { data, error } = await db.from('movimientos_caja').select('fecha').order('fecha', { ascending: true }).limit(1)
  if (error) throw error
  const actual = mesActual()
  const primero = data?.[0]?.fecha ? diaDe(data[0].fecha).slice(0, 7) : actual
  const meses: string[] = []
  for (let m = actual; m >= primero; m = sumarMes(m, -1)) meses.push(m)
  return meses
}

const movimientosDeCaja = (mes: string) => {
  const { desde, hasta } = rango(mes)
  return traerTodasLasFilas<MovCaja>((a, b) =>
    db
      .from('movimientos_caja')
      .select('id, tipo, categoria, concepto, monto, metodo_pago, pedido_id, fecha')
      .gte('fecha', desde)
      .lt('fecha', hasta)
      .order('id')
      .range(a, b)
  )
}

export function resumirMes(caja: MovCaja[]) {
  const nuevo = () => ({ ventas: 0, servicio: 0, otros: 0, egresos: 0 })
  const total = nuevo()
  const dias = new Map<string, ReturnType<typeof nuevo>>()
  const metodos: Record<string, number> = { efectivo: 0, nequi: 0, datafono: 0 }

  for (const m of caja) {
    const dia = diaDe(m.fecha)
    const fila = dias.get(dia) ?? nuevo()
    dias.set(dia, fila)
    const campo =
      m.tipo === 'egreso' ? 'egresos'
      : m.categoria === 'venta_mesa' || m.categoria === 'venta_rapida' ? 'ventas'
      : m.categoria === 'propina' ? 'servicio'
      : 'otros'
    fila[campo] += num(m.monto)
    total[campo] += num(m.monto)
    if (m.tipo === 'ingreso') metodos[m.metodo_pago] = (metodos[m.metodo_pago] ?? 0) + num(m.monto)
  }

  return { total, metodos, dias: [...dias.entries()].sort(([a], [b]) => a.localeCompare(b)) }
}

export const cargarResumenMes = async (mes: string) => resumirMes(await movimientosDeCaja(mes))

/** Genera y descarga el Excel completo del mes. Lanza un error si no se pudieron leer los datos. */
export async function descargarReporteMes(mes: string): Promise<void> {
  const { desde, hasta } = rango(mes)
  const delMes = <T>(tabla: string, columnas: string, fecha: string) =>
    traerTodasLasFilas<T>((a, b) =>
      db.from(tabla).select(columnas).gte(fecha, desde).lt(fecha, hasta).order('id').range(a, b)
    )

  const [caja, rapidas, inventario, insumos, turnos, compras] = await Promise.all([
    movimientosDeCaja(mes),
    delMes<VentaRapidaTurno>('ventas_rapidas', 'id, total, anulada, items', 'created_at'),
    delMes<MovInventario>('movimientos_inventario', 'id, insumo_id, tipo, cantidad, motivo, fecha', 'fecha'),
    traerTodasLasFilas<{ id: number; nombre: string; unidad: string; costo_unitario: number }>((a, b) =>
      db.from('insumos').select('id, nombre, unidad, costo_unitario').order('id').range(a, b)
    ),
    delMes<{
      fecha_apertura: string; fecha_cierre: string | null; base_inicial: number | null
      efectivo_esperado: number | null; efectivo_contado: number | null; diferencia: number | null
    }>('turnos_caja', 'id, fecha_apertura, fecha_cierre, base_inicial, efectivo_esperado, efectivo_contado, diferencia', 'fecha_apertura'),
    // Sin la migración 011 no hay compras: el resto del reporte sale igual
    delMes<{ fecha: string; total: number; metodo_pago: string | null; nota: string | null; proveedores: { nombre: string } | null }>(
      'compras', 'id, fecha, total, metodo_pago, nota, proveedores(nombre)', 'fecha'
    ).catch((err: { code?: string }) => {
      if (err?.code === 'PGRST205' || err?.code === '42P01') return []
      throw err
    }),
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

  const r = resumirMes(caja)
  const resumen: Celda[][] = [
    encabezado([`Movimientos de ${nombreMes(mes)}`, '']),
    [texto('Ventas (mesas y venta rápida)'), pesos(r.total.ventas)],
    [texto('Servicio voluntario'), pesos(r.total.servicio)],
    [texto('Otros ingresos'), pesos(r.total.otros)],
    [texto('Egresos'), pesos(r.total.egresos)],
    [texto('Ingresos menos egresos'), pesos(r.total.ventas + r.total.servicio + r.total.otros - r.total.egresos)].map(negrita),
    [],
    encabezado(['Ingresos por método de pago', '']),
    [texto('Efectivo'), pesos(r.metodos.efectivo)],
    [texto('Nequi'), pesos(r.metodos.nequi)],
    [texto('Datáfono'), pesos(r.metodos.datafono)],
  ]
  const porDia: Celda[][] = [
    encabezado(['Día', 'Ventas', 'Servicio', 'Otros ingresos', 'Egresos']),
    ...r.dias.map(([dia, d]) => [texto(dia), pesos(d.ventas), pesos(d.servicio), pesos(d.otros), pesos(d.egresos)]),
    [texto('TOTAL'), pesos(r.total.ventas), pesos(r.total.servicio), pesos(r.total.otros), pesos(r.total.egresos)].map(negrita),
  ]
  const hojaCaja: Celda[][] = [
    encabezado(['Fecha y hora', 'Tipo', 'Categoría', 'Concepto', 'Método de pago', 'Monto']),
    ...caja.map((m) => [
      texto(fechaTexto(m.fecha)), texto(m.tipo), texto(m.categoria), texto(m.concepto ?? ''), texto(m.metodo_pago), pesos(num(m.monto)),
    ]),
  ]
  const porInsumo = new Map(insumos.map((i) => [i.id, i]))
  const hojaInventario: Celda[][] = [
    encabezado(['Fecha y hora', 'Insumo', 'Movimiento', 'Cantidad', 'Unidad', 'Motivo', 'Costo aproximado']),
    ...inventario.map((m) => {
      const i = porInsumo.get(m.insumo_id)
      return [
        texto(fechaTexto(m.fecha)), texto(i?.nombre ?? ''), texto(m.tipo), cantidad(num(m.cantidad)), texto(i?.unidad ?? ''),
        texto(m.motivo ?? ''), pesos(Math.abs(num(m.cantidad)) * num(i?.costo_unitario)),
      ]
    }),
  ]
  const hojaCierres: Celda[][] = [
    encabezado(['Apertura', 'Cierre', 'Base', 'Efectivo esperado', 'Efectivo contado', 'Diferencia']),
    ...turnos.map((t) => [
      texto(fechaTexto(t.fecha_apertura)),
      texto(t.fecha_cierre ? fechaTexto(t.fecha_cierre) : 'Abierto'),
      pesos(num(t.base_inicial)),
      ...[t.efectivo_esperado, t.efectivo_contado, t.diferencia].map((v) => (t.fecha_cierre ? pesos(num(v)) : null)),
    ]),
  ]
  const hojaCompras: Celda[][] = [
    encabezado(['Fecha y hora', 'Proveedor', 'Pagado con', 'Nota', 'Total']),
    ...compras.map((c) => [
      texto(fechaTexto(c.fecha)), texto(c.proveedores?.nombre ?? ''), texto(c.metodo_pago ?? 'No salió de la caja'),
      texto(c.nota ?? ''), pesos(num(c.total)),
    ]),
  ]

  const hoja = (sheet: string, data: Celda[][], ...ancho: number[]) => ({ sheet, data, columns: anchos(...ancho), stickyRowsCount: 1 })
  await writeExcelFile([
    hoja('Resumen', resumen, 36, 20),
    hoja('Por día', porDia, 14, 18, 16, 18, 18),
    hoja('Ventas por producto', hojaVentas({ detalles, rapidas }).data, 34, 20, 16, 19, 16, 18, 18),
    hoja('Caja', hojaCaja, 20, 10, 16, 44, 16, 16),
    hoja('Cierres', hojaCierres, 20, 20, 14, 20, 20, 16),
    hoja('Compras', hojaCompras, 20, 28, 20, 36, 16),
    hoja('Inventario', hojaInventario, 20, 30, 18, 12, 10, 36, 18),
  ]).toFile(`movimientos_${mes}.xlsx`)
}
