import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "@supabase/supabase-js"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const VALID_ROLES = new Set(["mesero", "cajero", "admin"])

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? ""
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // 1. Verificar identidad y rol admin del solicitante usando su JWT
    const authHeader = req.headers.get("Authorization") ?? ""
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Falta token de autorización." }, 401)
    }

    const token = authHeader.replace("Bearer ", "").trim()
    const {
      data: { user: caller },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token)

    if (
      authError ||
      !caller ||
      caller.app_metadata?.role !== "admin" ||
      caller.app_metadata?.activo === false
    ) {
      return jsonResponse(
        { error: "No autorizado. Solo un administrador activo puede gestionar personal." },
        403
      )
    }

    const payload = await req.json()
    const action: string = payload?.action || "create"

    // =========================================================================
    // ACCIÓN 1: CREAR NUEVO EMPLEADO
    // =========================================================================
    if (action === "create") {
      const email = String(payload?.email || "").trim().toLowerCase()
      const password = String(payload?.password || "")
      const role = String(payload?.role || "mesero").trim().toLowerCase()
      const nombre = String(payload?.nombre || "").trim()

      if (!nombre) {
        return jsonResponse({ error: "El nombre del empleado es obligatorio." }, 400)
      }
      if (!email || !email.includes("@")) {
        return jsonResponse({ error: "Ingresa un correo electrónico válido." }, 400)
      }
      if (password.length < 6) {
        return jsonResponse({ error: "La contraseña debe tener al menos 6 caracteres." }, 400)
      }
      if (!VALID_ROLES.has(role)) {
        return jsonResponse({ error: "Rol inválido. Usa mesero, cajero o admin." }, 400)
      }

      const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          nombre,
          role,
        },
        app_metadata: {
          role,
          activo: true,
        },
      })

      if (createError) {
        return jsonResponse({ error: createError.message }, 400)
      }

      return jsonResponse({ success: true, action: "create", user: created.user })
    }

    // Las demás acciones requieren user_id
    const targetUserId = String(payload?.user_id || "").trim()
    if (!targetUserId) {
      return jsonResponse({ error: "Falta user_id del empleado a modificar." }, 400)
    }

    const { data: existingData, error: getUserErr } =
      await supabaseAdmin.auth.admin.getUserById(targetUserId)

    if (getUserErr || !existingData?.user) {
      return jsonResponse({ error: "No se encontró el empleado solicitado." }, 404)
    }

    const targetUser = existingData.user
    const currentAppMeta = (targetUser.app_metadata ?? {}) as Record<string, unknown>
    const currentUserMeta = (targetUser.user_metadata ?? {}) as Record<string, unknown>

    // =========================================================================
    // ACCIÓN 2: EDITAR NOMBRE Y ROL
    // =========================================================================
    if (action === "update") {
      const nombre = String(payload?.nombre ?? currentUserMeta.nombre ?? "").trim()
      const role = String(payload?.role ?? currentAppMeta.role ?? "mesero")
        .trim()
        .toLowerCase()

      if (!nombre) {
        return jsonResponse({ error: "El nombre no puede quedar vacío." }, 400)
      }
      if (!VALID_ROLES.has(role)) {
        return jsonResponse({ error: "Rol inválido. Usa mesero, cajero o admin." }, 400)
      }
      if (targetUserId === caller.id && role !== "admin") {
        return jsonResponse(
          { error: "No puedes quitarte a ti mismo el rol de administrador." },
          400
        )
      }

      const { data: updated, error: updateErr } =
        await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
          user_metadata: {
            ...currentUserMeta,
            nombre,
            role,
          },
          app_metadata: {
            ...currentAppMeta,
            role,
          },
        })

      if (updateErr) {
        return jsonResponse({ error: updateErr.message }, 400)
      }

      return jsonResponse({ success: true, action: "update", user: updated.user })
    }

    // =========================================================================
    // ACCIÓN 3: RESTABLECER CONTRASEÑA
    // =========================================================================
    if (action === "reset_password") {
      const newPassword = String(payload?.password || "")
      if (newPassword.length < 6) {
        return jsonResponse(
          { error: "La nueva contraseña debe tener al menos 6 caracteres." },
          400
        )
      }

      const { error: pwdErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        password: newPassword,
      })

      if (pwdErr) {
        return jsonResponse({ error: pwdErr.message }, 400)
      }

      return jsonResponse({ success: true, action: "reset_password" })
    }

    // =========================================================================
    // ACCIÓN 4: DESACTIVAR / REACTIVAR ACCESO DE EMPLEADO
    // =========================================================================
    if (action === "toggle_active") {
      const activo = Boolean(payload?.activo)

      if (targetUserId === caller.id && !activo) {
        return jsonResponse(
          { error: "No puedes desactivar tu propia cuenta de administrador." },
          400
        )
      }

      const { data: updated, error: toggleErr } =
        await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
          // 876000h = ~100 años bloqueado en Supabase Auth; 'none' levanta el bloqueo
          ban_duration: activo ? "none" : "876000h",
          app_metadata: {
            ...currentAppMeta,
            activo,
          },
        })

      if (toggleErr) {
        return jsonResponse({ error: toggleErr.message }, 400)
      }

      // Si se desactiva al empleado, revocar de inmediato todas sus sesiones activas
      if (!activo) {
        const { error: revocarErr } = await supabaseAdmin.rpc("revocar_sesiones_empleado_service", {
          p_user_id: targetUserId,
        })
        if (revocarErr) {
          return jsonResponse(
            {
              error: `El acceso quedó bloqueado, pero no se pudieron cerrar las sesiones abiertas: ${revocarErr.message}`,
            },
            500
          )
        }
      }

      return jsonResponse({
        success: true,
        action: "toggle_active",
        activo,
        user: updated.user,
      })
    }

    return jsonResponse({ error: `Acción no soportada: ${action}` }, 400)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error inesperado en gestionar-empleado"
    return jsonResponse({ error: message }, 400)
  }
})
