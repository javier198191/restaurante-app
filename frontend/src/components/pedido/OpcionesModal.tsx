import React, { useState } from 'react'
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Opciones de ${producto.nombre}`}
      className="fixed inset-0 z-[60] bg-black/70 flex items-end sm:items-center justify-center sm:p-4"
      onClick={onCancelar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-t-3xl sm:rounded-3xl p-5 text-left flex flex-col gap-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-black text-white">{producto.nombre}</h3>
          <button type="button" onClick={onCancelar} aria-label="Cancelar" className="w-11 h-11 rounded-full bg-slate-800 text-slate-300">
            ✕
          </button>
        </div>

        {grupos.map((g) => (
          <div key={g.id}>
            <p className="text-sm font-bold text-slate-300 mb-2">
              {g.nombre}
              <span className="font-normal text-slate-400">
                {g.multiple ? ' · puedes elegir varias' : ''}
                {g.obligatorio ? '' : ' · opcional'}
              </span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              {g.opciones.map((o) => {
                const activa = elegidas[g.id]?.includes(o)
                return (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={Boolean(activa)}
                    onClick={() => tocar(g, o)}
                    className={`min-h-[56px] px-3 py-2 rounded-2xl border text-base font-bold active:scale-95 transition-all ${
                      activa ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-100'
                    }`}
                  >
                    {o}
                  </button>
                )
              })}
            </div>
          </div>
        ))}

        {unToque ? (
          !grupos[0].obligatorio && (
            <button type="button" onClick={() => onConfirmar([])} className="min-h-[48px] rounded-2xl bg-slate-800 border border-slate-700 text-slate-200 font-bold">
              Agregar sin elegir
            </button>
          )
        ) : (
          <button
            type="button"
            disabled={Boolean(falta)}
            onClick={() => onConfirmar(aTexto(elegidas))}
            className="min-h-[52px] rounded-2xl bg-emerald-600 text-white font-bold disabled:bg-slate-700 disabled:text-slate-400"
          >
            {falta ? `Elige ${falta.nombre.toLowerCase()}` : 'Agregar al pedido'}
          </button>
        )}
      </div>
    </div>
  )
}

export default OpcionesModal
