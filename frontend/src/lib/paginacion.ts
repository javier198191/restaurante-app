const TAMANO_PAGINA = 1000

interface RespuestaPagina {
  data: unknown
  error: unknown
}

/**
 * Trae todas las filas de una consulta por páginas. Supabase corta cada respuesta
 * en 1.000 filas sin avisar, lo que dejaría incompletos los reportes contables.
 * La consulta debe tener un orden estable (por ejemplo, por id).
 */
export async function traerTodasLasFilas<T>(
  consultar: (desde: number, hasta: number) => PromiseLike<RespuestaPagina>
): Promise<T[]> {
  const filas: T[] = []
  for (;;) {
    const { data, error } = await consultar(filas.length, filas.length + TAMANO_PAGINA - 1)
    if (error) throw error
    const pagina = (data as T[] | null) ?? []
    if (pagina.length === 0) return filas
    filas.push(...pagina)
  }
}
