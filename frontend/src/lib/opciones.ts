import { supabase } from './supabase'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/**
 * Deja exactamente `ids` relacionados con el plato o grupo indicado. Primero agrega lo nuevo
 * y después quita lo que sobra: si algo falla, no se pierden las opciones que ya había.
 */
export async function sincronizarOpciones(
  columna: 'producto_id' | 'grupo_id',
  id: number,
  ids: number[]
): Promise<void> {
  const otra = columna === 'producto_id' ? 'grupo_id' : 'producto_id'
  const { data, error } = await db.from('producto_grupos_opciones').select(otra).eq(columna, id)
  if (error) throw error
  const antes = new Set<number>((data as Array<Record<string, number>>).map((f) => f[otra]))

  const nuevos = ids.filter((x) => !antes.has(x))
  if (nuevos.length > 0) {
    const res = await db.from('producto_grupos_opciones').insert(nuevos.map((x) => ({ [columna]: id, [otra]: x })))
    if (res.error) throw res.error
  }
  const sobran = [...antes].filter((x) => !ids.includes(x))
  if (sobran.length > 0) {
    const res = await db.from('producto_grupos_opciones').delete().eq(columna, id).in(otra, sobran)
    if (res.error) throw res.error
  }
}
