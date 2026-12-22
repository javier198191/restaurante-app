import React, { useState } from 'react'
import Dialogo from '../ui/Dialogo'
import { botonOpcion, botonPrincipal, botonSecundario } from '../../lib/estilos'
import type { GrupoOpciones, Producto } from '../../types/database'

interface OpcionesModalProps {
  producto: Producto
  grupos: GrupoOpciones[]
  onConfirmar: (opciones: string[]) => void
  onCancelar: () => void
}

/** Elegir término, acompañante, etc. Si solo hay una pregunta de una respuesta, basta un toque. */
export const OpcionesModal: React.FC<OpcionesModalProps> = ({ producto, grupos, onConfirmar, onCancelar }) => {
  const [elegidas, setElegidas] = useState<Record<number, string[]>>({})
  const unToque = grupos.length === 1 && !grupos[0].multiple

  const aTexto = (sel: Record<number, string[]>) =>
    grupos.flatMap((g) => (sel[g.id]?.length ? [`${g.nombre}: ${sel[g.id].join(', ')}`] : []))

  const tocar = (g: GrupoOpciones, opcion: string) => {
    if (unToque) {
      onConfirmar(aTexto({ [g.id]: [opcion] }))
      return
    }
    setElegidas((prev) => {
      const actuales = prev[g.id] ?? []
      const yaEsta = actuales.includes(opcion)
      const nuevas = g.multiple
        ? g.opciones.filter((o) => (o === opcion ? !yaEsta : actuales.includes(o)))
        : yaEsta
          ? []
          : [opcion]
      return { ...prev, [g.id]: nuevas }
    })
  }

  const falta = grupos.find((g) => g.obligatorio && !elegidas[g.id]?.length)

  const pie = unToque ? (
    !grupos[0].obligatorio ? (
      <button type="button" onClick={() => onConfirmar([])} className={botonSecundario}>
        Agregar sin elegir
      </button>
    ) : undefined
  ) : (
    <button type="button" disabled={Boolean(falta)} onClick={() => onConfirmar(aTexto(elegidas))} className={botonPrincipal}>
      {falta ? `Elige ${falta.nombre.toLowerCase()}` : 'Agregar al pedido'}
    </button>
  )

  return (
    <Dialogo titulo={producto.nombre} onCerrar={onCancelar} pie={pie}>
      {grupos.map((g) => (
        <fieldset key={g.id}>
          <legend className="mb-2 text-cuerpo font-bold">
            {g.nombre}
            {g.multiple ? ' (puedes elegir varias)' : ''}
            {g.obligatorio ? '' : ' (opcional)'}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {g.opciones.map((o) => {
              const activa = Boolean(elegidas[g.id]?.includes(o))
              return (
                <button key={o} type="button" aria-pressed={activa} onClick={() => tocar(g, o)} className={`${botonOpcion(activa)} !min-h-[64px]`}>
                  {activa ? '✓ ' : ''}
                  {o}
                </button>
              )
            })}
          </div>
        </fieldset>
      ))}
    </Dialogo>
  )
}

export default OpcionesModal
