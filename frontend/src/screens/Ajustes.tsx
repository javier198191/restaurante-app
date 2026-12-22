import React, { useState } from 'react'
import { mensajeDeError } from '../lib/errors'
import { establecerMarca, useMarca, type Marca } from '../lib/marca'
import { supabase } from '../lib/supabase'

const COLORES: Array<[string, string]> = [
  ['#2563eb', 'Azul'],
  ['#0f766e', 'Verde mar'],
  ['#15803d', 'Verde'],
  ['#c2410c', 'Naranja'],
  ['#b91c1c', 'Rojo'],
  ['#7e22ce', 'Morado'],
]

/** Reduce el logo para que cargue rápido y quepa en la base de datos. */
async function prepararLogo(archivo: File): Promise<string> {
  const imagen = await createImageBitmap(archivo)
  const escala = Math.min(1, 256 / Math.max(imagen.width, imagen.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(imagen.width * escala))
  lienzo.height = Math.max(1, Math.round(imagen.height * escala))
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo leer la imagen')
  ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
  return lienzo.toDataURL('image/png')
}

export const Ajustes: React.FC = () => {
  const marca = useMarca()
  const [form, setForm] = useState<Marca>(marca)
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)

  const elegirLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    try {
      const logo = await prepararLogo(archivo)
      setForm((f) => ({ ...f, logo }))
      setAviso(null)
    } catch {
      setAviso({ ok: false, texto: 'No se pudo leer esa imagen. Usa un archivo PNG o JPG.' })
    }
  }

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    setAviso(null)
    try {
      const nueva: Marca = { ...form, nombre: form.nombre.trim(), datos_ticket: form.datos_ticket?.trim() || null }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('configuracion').update(nueva).eq('id', 1).select('id').single()
      if (error) throw error
      establecerMarca(nueva)
      setAviso({ ok: true, texto: 'Guardado. Los demás equipos lo verán al volver a abrir la app.' })
    } catch (err: unknown) {
      setAviso({ ok: false, texto: mensajeDeError(err, 'No se pudo guardar') })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={(e) => void guardar(e)} className="w-full max-w-xl mx-auto px-3 sm:px-6 py-5 flex flex-col gap-5 text-left">
      <h1 className="text-2xl font-black text-white">Tu negocio</h1>

      <label className="text-sm font-bold text-slate-200">
        Nombre
        <input required maxLength={40} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} className="mt-1 w-full min-h-[48px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-white text-base font-normal" />
      </label>

      <div>
        <p className="text-sm font-bold text-slate-200 mb-1">Logo</p>
        <div className="flex items-center gap-3 flex-wrap">
          {form.logo && <img src={form.logo} alt="Logo actual" className="h-16 max-w-[160px] object-contain" />}
          <label className="min-h-[44px] px-4 inline-flex items-center rounded-xl bg-slate-800 border border-slate-700 text-sm font-bold text-white cursor-pointer focus-within:ring-2 focus-within:ring-blue-500">
            {form.logo ? 'Cambiar logo' : 'Subir logo'}
            <input type="file" accept="image/*" onChange={(e) => void elegirLogo(e)} className="sr-only" />
          </label>
          {form.logo && <button type="button" onClick={() => setForm({ ...form, logo: null })} className="min-h-[44px] px-3 text-sm font-bold text-rose-300">Quitar</button>}
        </div>
      </div>

      <div>
        <p className="text-sm font-bold text-slate-200 mb-1">Color</p>
        <div className="flex items-center gap-2 flex-wrap">
          {COLORES.map(([hex, nombre]) => (
            <button key={hex} type="button" aria-label={nombre} aria-pressed={form.color === hex} onClick={() => setForm({ ...form, color: hex })} style={{ backgroundColor: hex }} className={`w-11 h-11 rounded-full border-4 ${form.color === hex ? 'border-white' : 'border-slate-700'}`} />
          ))}
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="w-11 h-11 bg-transparent" />
            Otro
          </label>
        </div>
      </div>

      <label className="text-sm font-bold text-slate-200">
        Datos para la cuenta impresa
        <textarea rows={3} maxLength={300} value={form.datos_ticket ?? ''} onChange={(e) => setForm({ ...form, datos_ticket: e.target.value })} placeholder={'NIT\nDirección\nTeléfono'} className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-base font-normal" />
      </label>

      {aviso && <p role="alert" className={`text-sm font-bold ${aviso.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{aviso.texto}</p>}
      <button type="submit" disabled={guardando} className="min-h-[52px] rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50">{guardando ? 'Guardando...' : 'Guardar'}</button>
    </form>
  )
}

export default Ajustes
