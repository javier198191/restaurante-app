import React from 'react'
import type { Producto } from '../../types/database'
import type { CartItem } from '../../hooks/useCart'
import ProductCard from './ProductCard'

interface ProductGridProps {
  productos: Producto[]
  onAddToCart: (producto_id: number) => void
  cartItems?: CartItem[]
  /** Ids de los platos que van arriba, en orden */
  destacados?: number[]
}

export const ProductGrid: React.FC<ProductGridProps> = ({
  productos,
  onAddToCart,
  cartItems = [],
  destacados = [],
}) => {
  // Mapa de conteo rápido para badge en tarjeta (suma líneas en mesa + para llevar)
  const countMap = new Map<number, number>()
  cartItems.forEach((item) => {
    countMap.set(item.producto_id, (countMap.get(item.producto_id) || 0) + item.cantidad)
  })

  if (productos.length === 0) {
    return (
      <p className="py-16 text-center text-nombre font-bold text-slate-900">
        No hay platos con ese nombre. Toca "Todos" o borra la búsqueda.
      </p>
    )
  }

  const rejilla = (lista: Producto[]) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-2">
      {lista.map((producto) => (
        <ProductCard
          key={producto.id}
          producto={producto}
          onAddToCart={onAddToCart}
          cantidadEnCarrito={countMap.get(producto.id) || 0}
        />
      ))}
    </div>
  )

  // Con pocos platos todos se ven de una vez y separarlos solo estorba
  const arriba =
    productos.length > destacados.length
      ? destacados.flatMap((id) => productos.filter((p) => p.id === id))
      : []

  if (arriba.length === 0) return <div className="pb-32 lg:pb-4">{rejilla(productos)}</div>

  return (
    <div className="flex flex-col gap-3 pb-32 lg:pb-4">
      <h2 className="text-nombre font-extrabold text-slate-900">⭐ Más pedidos</h2>
      {rejilla(arriba)}
      <h2 className="mt-2 border-t-2 border-slate-300 pt-3 text-nombre font-extrabold text-slate-900">Los demás</h2>
      {rejilla(productos.filter((p) => !arriba.includes(p)))}
    </div>
  )
}

export default ProductGrid
