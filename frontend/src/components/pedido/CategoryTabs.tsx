import React from 'react'
import { botonOpcion } from '../../lib/estilos'
import type { Categoria } from '../../types/database'

interface CategoryTabsProps {
  categorias: Categoria[]
  selectedCategoriaId: number | null
  onSelectCategoria: (id: number | null) => void
}

export const CategoryTabs: React.FC<CategoryTabsProps> = ({ categorias, selectedCategoriaId, onSelectCategoria }) => (
  <div className="w-full overflow-x-auto flex items-center gap-2 py-2">
    {[{ id: null, nombre: 'Todos' }, ...categorias].map((cat) => {
      const elegida = selectedCategoriaId === cat.id
      return (
        <button
          key={cat.id ?? 'todos'}
          type="button"
          aria-pressed={elegida}
          onClick={() => onSelectCategoria(cat.id)}
          className={`${botonOpcion(elegida)} shrink-0 whitespace-nowrap`}
        >
          {cat.nombre}
        </button>
      )
    })}
  </div>
)

export default CategoryTabs
