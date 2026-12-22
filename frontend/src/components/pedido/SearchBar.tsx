import React from 'react'
import { botonSecundario, campo } from '../../lib/estilos'

interface SearchBarProps {
  searchQuery: string
  onSearchChange: (value: string) => void
  placeholder?: string
}

export const SearchBar: React.FC<SearchBarProps> = ({ searchQuery, onSearchChange, placeholder = 'Buscar plato' }) => (
  <div className="flex gap-2">
    <input
      type="text"
      value={searchQuery}
      onChange={(e) => onSearchChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className={campo}
    />
    {searchQuery && (
      <button type="button" onClick={() => onSearchChange('')} className={`${botonSecundario} shrink-0`}>
        Borrar
      </button>
    )}
  </div>
)

export default SearchBar
