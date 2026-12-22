import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'

/** Nombre, logo y color del negocio. Se guarda en el equipo para verse al instante y sin señal. */
export interface Marca {
  nombre: string
  color: string
  logo: string | null
  datos_ticket: string | null
}

const CLAVE = 'marca_negocio'
export const COLOR_POR_DEFECTO = '#2563eb'
const POR_DEFECTO: Marca = { nombre: 'Restaurante', color: COLOR_POR_DEFECTO, logo: null, datos_ticket: null }

function leerGuardada(): Marca {
  try {
    return { ...POR_DEFECTO, ...JSON.parse(localStorage.getItem(CLAVE) ?? '{}') }
  } catch {
    return POR_DEFECTO
  }
}

type RGB = [number, number, number]
const aRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const mezclar = (a: RGB, b: RGB, parte: number): RGB => a.map((v, i) => Math.round(v + (b[i] - v) * parte)) as RGB

function contrasteConBlanco(rgb: RGB): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

/** Reemplaza el azul de toda la app (clases blue-*) por tonos del color elegido. */
function aplicarColor(hex: string) {
  const blanco: RGB = [255, 255, 255]
  const negro: RGB = [0, 0, 0]
  const tonos: Array<[number, RGB, number]> = [
    [50, blanco, 0.93], [100, blanco, 0.86], [200, blanco, 0.74], [300, blanco, 0.58], [400, blanco, 0.38],
    [500, blanco, 0.16], [600, blanco, 0], [700, negro, 0.15], [800, negro, 0.3], [900, negro, 0.45], [950, negro, 0.65],
  ]
  const estilo = document.documentElement.style
  if (hex.toLowerCase() === COLOR_POR_DEFECTO) {
    tonos.forEach(([tono]) => estilo.removeProperty(`--marca-${tono}`))
    return
  }
  // Los botones llevan texto blanco: un color muy claro se oscurece hasta que se pueda leer
  let base = aRgb(hex)
  while (contrasteConBlanco(base) < 4.5) base = mezclar(base, negro, 0.06)
  tonos.forEach(([tono, hacia, parte]) => {
    estilo.setProperty(`--marca-${tono}`, mezclar(base, hacia, parte).join(' '))
  })
}

let actual = leerGuardada()
const oyentes = new Set<() => void>()

export function establecerMarca(marca: Marca) {
  actual = marca
  try {
    localStorage.setItem(CLAVE, JSON.stringify(marca))
  } catch {
    // Sin espacio en el equipo: se usa solo en memoria
  }
  aplicarColor(marca.color)
  document.title = marca.nombre
  oyentes.forEach((avisar) => avisar())
}

export async function cargarMarca(): Promise<void> {
  aplicarColor(actual.color)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase as any)
    .from('configuracion')
    .select('nombre, color, logo, datos_ticket')
    .eq('id', 1)
    .maybeSingle()
  if (data) establecerMarca(data as Marca)
}

export const obtenerMarca = (): Marca => actual

export function useMarca(): Marca {
  return useSyncExternalStore((avisar) => {
    oyentes.add(avisar)
    return () => oyentes.delete(avisar)
  }, obtenerMarca)
}
