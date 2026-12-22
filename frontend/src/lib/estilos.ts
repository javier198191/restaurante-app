/**
 * Estilos táctiles compartidos (reglas en .claude/skills/pos-restaurante).
 * Verde: cobrar, enviar, confirmar. Rojo: anular o liberar sin cobrar. Color del negocio: lo elegido.
 */
const foco = 'focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-800'
const base = `inline-flex items-center justify-center gap-2 rounded-xl border-2 px-4 min-h-[48px] text-cuerpo font-bold text-center active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${foco}`
const apagado = 'disabled:bg-slate-200 disabled:border-slate-200 disabled:text-slate-700'

export const botonPrincipal = `${base} w-full !min-h-[64px] !text-nombre bg-emerald-800 border-emerald-800 text-white ${apagado}`
export const botonSecundario = `${base} bg-white border-slate-500 text-slate-900 ${apagado}`
export const botonElegido = `${base} bg-blue-800 border-blue-800 text-white`
export const botonPeligro = `${base} bg-white border-red-800 text-red-800 ${apagado}`
export const botonPeligroLleno = `${base} bg-red-800 border-red-800 text-white ${apagado}`

/** Botón que puede estar elegido o no (métodos de pago, categorías, opciones). */
export const botonOpcion = (elegido: boolean) => (elegido ? botonElegido : botonSecundario)

export const campo = `w-full min-h-[48px] rounded-xl border-2 border-slate-500 bg-white px-3 text-cuerpo text-slate-900 placeholder:text-slate-600 ${foco}`

export const panel = 'rounded-2xl border border-slate-300 bg-white'
export const avisoError = 'rounded-xl border-2 border-red-800 bg-red-50 p-3 text-cuerpo font-bold text-red-900'
export const avisoOk = 'rounded-xl border-2 border-emerald-800 bg-emerald-50 p-3 text-cuerpo font-bold text-emerald-900'
export const avisoAtencion = 'rounded-xl border-2 border-amber-700 bg-amber-100 p-3 text-cuerpo font-bold text-slate-900'

/** Cada medio de pago tiene su color e ícono para reconocerlo sin leer. */
const METODO = {
  efectivo: { icono: '💵', apagado: 'bg-emerald-50 border-emerald-800 text-emerald-900', activo: 'bg-emerald-800 border-emerald-800 text-white' },
  nequi: { icono: '📱', apagado: 'bg-purple-50 border-purple-900 text-purple-900', activo: 'bg-purple-900 border-purple-900 text-white' },
  datafono: { icono: '💳', apagado: 'bg-sky-50 border-sky-900 text-sky-900', activo: 'bg-sky-900 border-sky-900 text-white' },
  mixto: { icono: '🔀', apagado: 'bg-orange-50 border-orange-900 text-orange-900', activo: 'bg-orange-900 border-orange-900 text-white' },
} as const

export type MetodoPagoUI = keyof typeof METODO
export const iconoMetodo = (m: MetodoPagoUI) => METODO[m].icono
export const botonMetodo = (m: MetodoPagoUI, elegido: boolean) =>
  `${base} ${elegido ? METODO[m].activo : METODO[m].apagado}`

/** Cantidad de un plato, visible de un vistazo. */
export const cantidadPlato = 'inline-flex h-10 min-w-[40px] shrink-0 items-center justify-center rounded-lg bg-slate-800 px-2 text-nombre font-extrabold text-white'
/** Cómo se prepara (término, "sin cebolla"): no se puede pasar por alto. */
export const marcaNota = 'inline-block rounded-lg bg-amber-200 px-2 py-0.5 text-cuerpo font-bold text-slate-900'
export const marcaParaLlevar = 'inline-block rounded-lg bg-orange-200 px-2 py-0.5 text-cuerpo font-bold text-slate-900'
/** El dinero siempre en verde */
export const dinero = 'text-emerald-800'
