import { useEffect, useState, useCallback, useRef } from 'react'
import { openDB } from 'idb'
import { supabase } from '../lib/supabase'
import type { Producto, Categoria, Envase, GrupoOpciones } from '../types/database'

const DB_NAME = 'restaurante_menu_db'
const DB_VERSION = 1
const STORE_NAME = 'menu_cache'

interface MenuData {
  productos: Producto[]
  categorias: Categoria[]
}

interface RawProductRow {
  id: number
  nombre: string
  precio: number | string
  categoria_id: number
  disponible: boolean
  envase_id?: number | null
  categorias?: Categoria | null
  envases?: Envase | null
  producto_grupos_opciones?: Array<{ grupos_opciones: GrupoOpciones | null }>
  created_at?: string
}

// Cache global en memoria durante la sesión activa
let memoryCache: MenuData | null = null
let inFlightQuery: Promise<MenuData> | null = null

export function invalidateMenuCache(): void {
  memoryCache = null
  inFlightQuery = null
}

async function getDB() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    },
  })
}

async function readFromIndexedDB(): Promise<MenuData | null> {
  try {
    const db = await getDB()
    const cached = await db.get(STORE_NAME, 'menu')
    if (cached && Array.isArray(cached.productos) && Array.isArray(cached.categorias)) {
      return {
        productos: cached.productos,
        categorias: cached.categorias,
      }
    }
    return null
  } catch (err) {
    console.warn('Error leyendo menu_cache de IndexedDB:', err)
    return null
  }
}

async function writeToIndexedDB(data: MenuData): Promise<void> {
  try {
    const db = await getDB()
    await db.put(STORE_NAME, { ...data, cachedAt: new Date().toISOString() }, 'menu')
    await db.put(STORE_NAME, data.productos, 'productos')
    await db.put(STORE_NAME, data.categorias, 'categorias')
  } catch (err) {
    console.warn('Error escribiendo en menu_cache de IndexedDB:', err)
  }
}

async function fetchMenuFromSupabase(): Promise<MenuData> {
  let rawRows: RawProductRow[] = []

  let { data, error } = await supabase
    .from('productos')
    .select('*, categorias(*), envases(*), producto_grupos_opciones(grupos_opciones(*))')
    .eq('disponible', true)

  if (error?.code === 'PGRST200') {
    // La migración 011 (opciones por plato) aún no se ha ejecutado en Supabase
    ;({ data, error } = await supabase
      .from('productos')
      .select('*, categorias(*), envases(*)')
      .eq('disponible', true))
  }

  if (error) {
    // Respaldo compatible si la migración 008 aún no se ha ejecutado en Supabase
    const fallback = await supabase
      .from('productos')
      .select('*, categorias(*)')
      .eq('disponible', true)

    if (fallback.error) {
      throw fallback.error
    }
    rawRows = (fallback.data as unknown as RawProductRow[]) || []
  } else {
    rawRows = (data as unknown as RawProductRow[]) || []
  }

  // Mapeo seguro de productos
  const productos: Producto[] = rawRows.map((item) => ({
    id: item.id,
    nombre: item.nombre,
    precio: Number(item.precio),
    categoria_id: item.categoria_id,
    disponible: item.disponible,
    envase_id: item.envase_id ?? null,
    categorias: item.categorias || null,
    envases:
      item.envases && item.envases.activo !== false
        ? {
            ...item.envases,
            precio_adicional: Number(item.envases.precio_adicional) || 0,
          }
        : null,
    grupos_opciones: (item.producto_grupos_opciones ?? [])
      .flatMap((r) => (r.grupos_opciones?.activo ? [r.grupos_opciones] : []))
      .sort((a, b) => a.id - b.id),
    created_at: item.created_at,
  }))

  // Extraer categorías únicas del join
  const catMap = new Map<number, Categoria>()
  productos.forEach((p) => {
    if (p.categorias) {
      catMap.set(p.categorias.id, p.categorias)
    }
  })
  const categorias: Categoria[] = Array.from(catMap.values()).sort((a, b) => a.id - b.id)

  return { productos, categorias }
}

export interface UseMenuResult {
  productos: Producto[]
  categorias: Categoria[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
}

export function useMenu(): UseMenuResult {
  const [productos, setProductos] = useState<Producto[]>(() => (memoryCache ? memoryCache.productos : []))
  const [categorias, setCategorias] = useState<Categoria[]>(() => (memoryCache ? memoryCache.categorias : []))
  const [loading, setLoading] = useState<boolean>(() => !memoryCache)
  const [error, setError] = useState<string | null>(null)

  const isMountedRef = useRef(true)

  const executeMenuFetch = useCallback(async () => {
    let cachedFound = false

    // 1. En paralelo, intentar leer desde IndexedDB store "menu_cache"
    const readCachePromise = readFromIndexedDB().then((cached) => {
      if (cached && cached.productos.length > 0) {
        cachedFound = true
        if (isMountedRef.current && !memoryCache) {
          setProductos(cached.productos)
          setCategorias(cached.categorias)
          setLoading(false)
        }
      }
      return cached
    })

    // 2. En paralelo, hacer UNA sola consulta a Supabase
    if (!inFlightQuery) {
      inFlightQuery = fetchMenuFromSupabase()
    }

    try {
      const result = await inFlightQuery
      memoryCache = result

      if (isMountedRef.current) {
        setProductos(result.productos)
        setCategorias(result.categorias)
        setLoading(false)
        setError(null)
      }

      // Sobrescribir el cache en IndexedDB para modo offline
      await writeToIndexedDB(result)
    } catch (err: unknown) {
      console.warn('Fallo consulta a Supabase (posiblemente sin red):', err)
      const cached = await readCachePromise

      if (cached && cached.productos.length > 0) {
        // Si falla (sin red) y había cache, usa el cache sin mostrar error
        memoryCache = cached
        if (isMountedRef.current) {
          setProductos(cached.productos)
          setCategorias(cached.categorias)
          setLoading(false)
          setError(null)
        }
      } else if (!cachedFound) {
        // Si falla y no hay cache, expón un estado de error claro
        const message = err instanceof Error ? err.message : 'No se pudo cargar el menú y no hay datos guardados.'
        if (isMountedRef.current) {
          setError(message)
          setLoading(false)
        }
      }
    } finally {
      inFlightQuery = null
    }
  }, [])

  useEffect(() => {
    isMountedRef.current = true
    if (!memoryCache) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void executeMenuFetch()
    }
    return () => {
      isMountedRef.current = false
    }
  }, [executeMenuFetch])

  const refetch = useCallback(async () => {
    memoryCache = null
    inFlightQuery = null
    setLoading(true)
    setError(null)
    await executeMenuFetch()
  }, [executeMenuFetch])

  return { productos, categorias, loading, error, refetch }
}
