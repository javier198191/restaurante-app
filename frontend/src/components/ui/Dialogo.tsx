import React, { useEffect, useId } from 'react'
import { botonSecundario } from '../../lib/estilos'

interface DialogoProps {
  titulo: string
  onCerrar: () => void
  /** Mientras se guarda no se puede cerrar */
  bloqueado?: boolean
  /** Encabezado rojo para lo que no tiene vuelta atrás */
  peligro?: boolean
  /** Botones que quedan siempre a la vista, debajo del contenido */
  pie?: React.ReactNode
  children?: React.ReactNode
}

/** Ventana encima de la pantalla: sube desde abajo en el celular, centrada en el computador. */
export const Dialogo: React.FC<DialogoProps> = ({ titulo, onCerrar, bloqueado = false, peligro = false, pie, children }) => {
  const idTitulo = useId()

  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bloqueado) onCerrar()
    }
    window.addEventListener('keydown', alPulsar)
    return () => window.removeEventListener('keydown', alPulsar)
  }, [onCerrar, bloqueado])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitulo}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/70"
    >
      <div className="flex w-full sm:max-w-xl max-h-[96dvh] flex-col rounded-t-3xl sm:rounded-3xl bg-white text-left text-slate-900">
        <div className={`flex items-start justify-between gap-3 border-b border-slate-300 p-4 ${peligro ? 'rounded-t-3xl bg-red-800 text-white' : ''}`}>
          <h2 id={idTitulo} className="self-center text-nombre font-extrabold">{titulo}</h2>
          <button type="button" onClick={onCerrar} disabled={bloqueado} className={`${botonSecundario} shrink-0`}>
            ✕ Cerrar
          </button>
        </div>
        {children && <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">{children}</div>}
        {pie && <div className="flex flex-col gap-4 border-t border-slate-300 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{pie}</div>}
      </div>
    </div>
  )
}

export default Dialogo
