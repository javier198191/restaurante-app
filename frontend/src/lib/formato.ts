const pesos = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

export const formatCOP = (valor: number | string | null | undefined): string => pesos.format(Number(valor) || 0)

export const formatCantidad = (valor: number | string | null | undefined): string =>
  (Number(valor) || 0).toLocaleString('es-CO', { maximumFractionDigits: 3 })
