import { supabase } from './supabase'

export interface FilaReceta {
  insumo_id: number
  cantidad: number
}

/**
 * Guarda la receta de un plato sin borrarla primero: si algo falla a la mitad, el plato
 * nunca queda sin receta. Agrega lo nuevo, actualiza lo que cambió y al final quita lo que sobra.
 */
export async function guardarReceta(productoId: number, filas: FilaReceta[]): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any
  const revisar = <T extends { error: unknown }>(r: T): T => {
    if (r.error) throw r.error
    return r
  }
  const fila = (f: FilaReceta) => ({
    producto_id: productoId,
    insumo_id: f.insumo_id,
    cantidad: f.cantidad,
    cantidad_usada: f.cantidad,
  })

  const { data } = revisar<{ data: Array<{ id: number; insumo_id: number; cantidad: number }> | null; error: unknown }>(
    await db.from('receta').select('id, insumo_id, cantidad').eq('producto_id', productoId)
  )
  const sobran = [...(data ?? [])]
  const nuevas: FilaReceta[] = []
  const cambiadas: Array<FilaReceta & { id: number }> = []

  for (const f of filas) {
    const i = sobran.findIndex((v) => Number(v.insumo_id) === f.insumo_id)
    if (i < 0) {
      nuevas.push(f)
      continue
    }
    const [vieja] = sobran.splice(i, 1)
    if (Number(vieja.cantidad) !== f.cantidad) cambiadas.push({ ...f, id: vieja.id })
  }

  if (nuevas.length) revisar(await db.from('receta').insert(nuevas.map(fila)))

  for (const c of cambiadas) {
    const { data: hecho } = revisar<{ data: unknown[] | null; error: unknown }>(
      await db.from('receta').update({ cantidad: c.cantidad, cantidad_usada: c.cantidad }).eq('id', c.id).select('id')
    )
    // Si la base de datos no deja editar la fila, se reemplaza solo esa
    if (!hecho?.length) {
      revisar(await db.from('receta').delete().eq('id', c.id))
      revisar(await db.from('receta').insert([fila(c)]))
    }
  }

  if (sobran.length) revisar(await db.from('receta').delete().in('id', sobran.map((v) => v.id)))
}
