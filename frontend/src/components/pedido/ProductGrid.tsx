import React from 'react'
import type { Producto } from '../../types/database'
import type { CartItem } from '../../hooks/useCart'
import ProductCard from './ProductCard'

interface ProductGridProps {
  productos: Producto[]
  onAddToCart: (producto_id: number) => void
  cartItems?: CartItem[]
}

export const ProductGrid: React.FC<ProductGridProps> = ({
  productos,
  onAddToCart,
  cartItems = [],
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

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-2 pb-32 lg:pb-4">
      {productos.map((producto) => (
        <ProductCard
          key={producto.id}
          producto={producto}
          onAddToCart={onAddToCart}
          cantidadEnCarrito={countMap.get(producto.id) || 0}
        />
      ))}
    </div>
  )
}

export default ProductGrid
