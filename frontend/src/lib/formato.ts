const pesos = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

export const formatCOP = (valor: number | string | null | undefined): string => pesos.format(Number(valor) || 0)

export const formatCantidad = (valor: number | string | null | undefined): string =>
  (Number(valor) || 0).toLocaleString('es-CO', { maximumFractionDigits: 3 })

/** Servicio voluntario sugerido: el 10% redondeado hacia abajo a miles (10.800 queda en 10.000). */
export const servicioSugerido = (subtotal: number): number => Math.floor(subtotal / 10000) * 1000
