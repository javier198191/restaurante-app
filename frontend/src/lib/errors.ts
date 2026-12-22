const ERROR_DE_RED = /Failed to fetch|NetworkError|Load failed|Failed to send a request/i

/**
 * Obtiene el mensaje legible de un error.
 * Supabase (PostgREST) devuelve los errores como objetos planos { message, code, ... }
 * que no son instancias de Error, por eso `err instanceof Error` no basta.
 */
export function mensajeDeError(err: unknown, respaldo: string): string {
  if (typeof err === 'string' && err.trim()) return err
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const codigo = (err as { code?: unknown }).code
    if (codigo === 'PGRST202' || codigo === 'PGRST205') {
      return 'Falta actualizar la base de datos: ejecuta la migración 011 en Supabase.'
    }
    const { message } = err as { message: unknown }
    if (typeof message === 'string' && message.trim()) {
      return ERROR_DE_RED.test(message) ? 'Sin conexión a internet. Revisa la señal e intenta de nuevo.' : message
    }
  }
  return respaldo
}

/**
 * Las Edge Functions que responden 4xx/5xx llegan como un error genérico
 * ("non-2xx status code"); el motivo real viene en el cuerpo de la respuesta.
 */
export async function mensajeDeEdgeFunction(err: unknown, respaldo: string): Promise<string> {
  const respuesta = (err as { context?: unknown } | null)?.context
  if (respuesta instanceof Response) {
    try {
      const cuerpo = await respuesta.clone().json()
      if (typeof cuerpo?.error === 'string' && cuerpo.error) return cuerpo.error
    } catch {
      // El cuerpo no es JSON: se usa el mensaje genérico
    }
  }
  return mensajeDeError(err, respaldo)
}
