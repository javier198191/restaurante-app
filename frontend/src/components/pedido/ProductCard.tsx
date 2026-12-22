import React from 'react'
import { formatCOP } from '../../lib/formato'
import type { Producto } from '../../types/database'

interface ProductCardProps {
  producto: Producto
  onAddToCart: (producto_id: number) => void
  cantidadEnCarrito?: number
}

export const ProductCard: React.FC<ProductCardProps> = ({ producto, onAddToCart, cantidadEnCarrito = 0 }) => {
  const agotado = producto.disponible === false

  return (
    <button
      type="button"
      onClick={() => onAddToCart(producto.id)}
      disabled={agotado}
      aria-label={agotado ? `${producto.nombre} (agotado)` : `Agregar ${producto.nombre} al pedido`}
      className={`flex min-h-[112px] w-full flex-col justify-between gap-2 rounded-2xl border-2 p-3 text-left select-none active:scale-[0.98] focus-visible:outline focus-visible:outline-4 focus-visible:outline-blue-800 ${
        agotado
          ? 'border-slate-300 bg-slate-200 text-slate-700 cursor-not-allowed'
          : cantidadEnCarrito > 0
            ? 'border-blue-800 bg-blue-50 text-slate-900'
            : 'border-slate-500 bg-white text-slate-900'
      }`}
    >
      <span className="text-nombre font-bold break-words">{producto.nombre}</span>
      <span className="flex items-end justify-between gap-2 flex-wrap">
        <span className={`text-nombre font-extrabold ${agotado ? '' : 'text-emerald-900'}`}>{agotado ? 'Agotado' : formatCOP(producto.precio)}</span>
        {cantidadEnCarrito > 0 && (
          <span className="rounded-lg bg-blue-800 px-2 py-0.5 text-cuerpo font-extrabold text-white">Van {cantidadEnCarrito}</span>
        )}
      </span>
    </button>
  )
}

export default ProductCard
