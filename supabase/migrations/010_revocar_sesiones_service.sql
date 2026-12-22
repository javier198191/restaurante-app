-- ============================================================================
-- Migración 010: Revocación inmediata de sesiones al desactivar un empleado
-- ============================================================================
CREATE OR REPLACE FUNCTION public.revocar_sesiones_empleado_service(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_user_id IS NOT NULL THEN
    DELETE FROM auth.sessions
    WHERE user_id = p_user_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.revocar_sesiones_empleado_service(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revocar_sesiones_empleado_service(UUID) TO service_role;
