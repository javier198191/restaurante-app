-- ============================================================================
-- Migración 009:
-- 1. Anulación y corrección de método de pago en Venta Rápida (con reversión
--    de inventario y cuadre exacto en movimientos_caja).
-- 2. Administración de Mesas desde la app (columna activa, políticas y RPCs
--    para crear, editar y activar/desactivar mesas sin romper historial).
-- 3. Listado seguro de empleados para el módulo de Personal (solo Admin).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EVOLUCIÓN DE VENTAS_RAPIDAS: VÍNCULO CON CAJA Y AUDITORÍA DE ANULACIÓN
-- ----------------------------------------------------------------------------
ALTER TABLE public.ventas_rapidas
  ADD COLUMN IF NOT EXISTS movimiento_caja_id BIGINT REFERENCES public.movimientos_caja(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS anulada BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT,
  ADD COLUMN IF NOT EXISTS anulada_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS anulada_por_nombre TEXT,
  ADD COLUMN IF NOT EXISTS anulada_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_ventas_rapidas_movimiento_caja_id
  ON public.ventas_rapidas (movimiento_caja_id);

CREATE INDEX IF NOT EXISTS idx_ventas_rapidas_anulada_por
  ON public.ventas_rapidas (anulada_por);

-- Actualizar registrar_venta_rapida para guardar movimiento_caja_id
CREATE OR REPLACE FUNCTION public.registrar_venta_rapida(
  p_items JSONB,
  p_metodo_pago TEXT,
  p_nota TEXT DEFAULT NULL,
  p_cajero_nombre TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_email TEXT;
  v_turno_id BIGINT;
  v_item JSONB;
  v_prod RECORD;
  v_env RECORD;
  v_rec RECORD;
  v_cantidad INT;
  v_para_llevar BOOLEAN;
  v_recargo_unit NUMERIC(12, 2);
  v_env_nombre TEXT;
  v_subtotal_productos NUMERIC(12, 2) := 0;
  v_total_envases NUMERIC(12, 2) := 0;
  v_total NUMERIC(12, 2) := 0;
  v_items_resueltos JSONB := '[]'::jsonb;
  v_resumen_partes TEXT[] := ARRAY[]::TEXT[];
  v_concepto TEXT;
  v_venta_id BIGINT;
  v_mov_caja_id BIGINT;
BEGIN
  v_uid := (select auth.uid());
  v_role := COALESCE((select auth.jwt() -> 'app_metadata' ->> 'role'), '');
  v_email := COALESCE(NULLIF(btrim(p_cajero_nombre), ''), (select auth.jwt() ->> 'email'), 'Caja');

  IF v_uid IS NULL OR v_role NOT IN ('cajero', 'admin') THEN
    RAISE EXCEPTION 'Solo el cajero o administrador puede registrar ventas rápidas'
      USING ERRCODE = '42501';
  END IF;

  IF p_metodo_pago NOT IN ('efectivo', 'nequi', 'datafono') THEN
    RAISE EXCEPTION 'Método de pago inválido: %', p_metodo_pago;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Debes seleccionar al menos un producto para la venta rápida';
  END IF;

  SELECT id INTO v_turno_id
  FROM public.turnos_caja
  WHERE estado = 'abierto'
  ORDER BY id DESC
  LIMIT 1;

  IF v_turno_id IS NULL THEN
    RAISE EXCEPTION 'No hay turno de caja abierto. Abre el turno en Control de Caja antes de registrar ventas rápidas.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_cantidad := COALESCE((v_item->>'cantidad')::INT, 0);
    IF v_cantidad <= 0 THEN
      RAISE EXCEPTION 'La cantidad de cada producto debe ser mayor a 0';
    END IF;

    v_para_llevar := COALESCE((v_item->>'es_para_llevar')::BOOLEAN, false);

    SELECT id, nombre, precio, disponible, envase_id
    INTO v_prod
    FROM public.productos
    WHERE id = (v_item->>'producto_id')::BIGINT;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'El producto #% no existe', (v_item->>'producto_id');
    END IF;

    IF v_prod.disponible = false THEN
      RAISE EXCEPTION 'El producto "%" está agotado', v_prod.nombre;
    END IF;

    v_recargo_unit := 0;
    v_env_nombre := NULL;

    IF v_para_llevar AND v_prod.envase_id IS NOT NULL THEN
      SELECT id, nombre, precio_adicional
      INTO v_env
      FROM public.envases
      WHERE id = v_prod.envase_id
        AND activo = true;

      IF FOUND THEN
        v_recargo_unit := COALESCE(v_env.precio_adicional, 0);
        v_env_nombre := v_env.nombre;
      END IF;
    END IF;

    v_subtotal_productos := v_subtotal_productos + (v_prod.precio * v_cantidad);
    v_total_envases := v_total_envases + (v_recargo_unit * v_cantidad);

    v_items_resueltos := v_items_resueltos || jsonb_build_array(
      jsonb_build_object(
        'producto_id', v_prod.id,
        'nombre', v_prod.nombre,
        'cantidad', v_cantidad,
        'precio_base', v_prod.precio,
        'es_para_llevar', v_para_llevar,
        'envase_nombre', v_env_nombre,
        'recargo_envase', v_recargo_unit,
        'precio_unitario', v_prod.precio + v_recargo_unit,
        'total_linea', (v_prod.precio + v_recargo_unit) * v_cantidad
      )
    );

    v_resumen_partes := array_append(
      v_resumen_partes,
      v_cantidad::TEXT || 'x ' || v_prod.nombre || CASE WHEN v_recargo_unit > 0 THEN ' (+envase)' ELSE '' END
    );
  END LOOP;

  v_total := ROUND(v_subtotal_productos + v_total_envases);

  INSERT INTO public.ventas_rapidas (
    turno_id,
    usuario_id,
    cajero_nombre,
    metodo_pago,
    subtotal_productos,
    total_envases,
    total,
    nota,
    items
  )
  VALUES (
    v_turno_id,
    v_uid,
    v_email,
    p_metodo_pago,
    v_subtotal_productos,
    v_total_envases,
    v_total,
    NULLIF(btrim(COALESCE(p_nota, '')), ''),
    v_items_resueltos
  )
  RETURNING id INTO v_venta_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_cantidad := COALESCE((v_item->>'cantidad')::INT, 0);
    FOR v_rec IN
      SELECT r.insumo_id, COALESCE(r.cantidad, r.cantidad_usada, 0) AS cant_insumo
      FROM public.receta r
      WHERE r.producto_id = (v_item->>'producto_id')::BIGINT
        AND COALESCE(r.cantidad, r.cantidad_usada, 0) > 0
    LOOP
      UPDATE public.insumos
      SET stock_actual = COALESCE(stock_actual, 0) - (v_rec.cant_insumo * v_cantidad)
      WHERE id = v_rec.insumo_id;

      INSERT INTO public.movimientos_inventario (
        insumo_id,
        tipo,
        cantidad,
        motivo,
        registrado_por
      )
      VALUES (
        v_rec.insumo_id,
        'consumo',
        v_rec.cant_insumo * v_cantidad,
        'Venta rápida #' || v_venta_id::TEXT,
        v_uid
      );
    END LOOP;
  END LOOP;

  v_concepto := 'Venta rápida #' || v_venta_id::TEXT || ': ' || array_to_string(v_resumen_partes, ', ');
  IF p_nota IS NOT NULL AND btrim(p_nota) <> '' THEN
    v_concepto := v_concepto || ' (' || btrim(p_nota) || ')';
  END IF;

  INSERT INTO public.movimientos_caja (
    turno_id,
    tipo,
    categoria,
    concepto,
    monto,
    metodo_pago,
    registrado_por
  )
  VALUES (
    v_turno_id,
    'ingreso',
    'venta_rapida',
    left(v_concepto, 250),
    v_total,
    p_metodo_pago,
    v_uid
  )
  RETURNING id INTO v_mov_caja_id;

  UPDATE public.ventas_rapidas
  SET movimiento_caja_id = v_mov_caja_id
  WHERE id = v_venta_id;

  RETURN jsonb_build_object(
    'success', true,
    'venta_id', v_venta_id,
    'movimiento_caja_id', v_mov_caja_id,
    'turno_id', v_turno_id,
    'total', v_total,
    'subtotal_productos', v_subtotal_productos,
    'total_envases', v_total_envases,
    'metodo_pago', p_metodo_pago
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.registrar_venta_rapida(JSONB, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_venta_rapida(JSONB, TEXT, TEXT, TEXT) TO authenticated;

-- RPC: Anular una Venta Rápida del turno abierto (revierte insumos y cuadra caja)
CREATE OR REPLACE FUNCTION public.anular_venta_rapida(
  p_venta_id BIGINT,
  p_motivo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_email TEXT;
  v_motivo TEXT;
  v_venta RECORD;
  v_turno_estado TEXT;
  v_item JSONB;
  v_rec RECORD;
  v_cantidad INT;
  v_mov_id BIGINT;
BEGIN
  v_uid := (select auth.uid());
  v_role := COALESCE((select auth.jwt() -> 'app_metadata' ->> 'role'), '');
  v_email := COALESCE((select auth.jwt() ->> 'email'), 'Caja');

  IF v_uid IS NULL OR v_role NOT IN ('cajero', 'admin') THEN
    RAISE EXCEPTION 'Solo el cajero o administrador puede anular ventas rápidas'
      USING ERRCODE = '42501';
  END IF;

  v_motivo := btrim(COALESCE(p_motivo, ''));
  IF char_length(v_motivo) < 3 THEN
    RAISE EXCEPTION 'Indica un motivo válido de anulación (mínimo 3 caracteres)';
  END IF;

  SELECT *
  INTO v_venta
  FROM public.ventas_rapidas
  WHERE id = p_venta_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró la venta rápida #% ', p_venta_id;
  END IF;

  IF v_venta.anulada = true THEN
    RAISE EXCEPTION 'Esta venta rápida ya fue anulada previamente';
  END IF;

  SELECT estado INTO v_turno_estado
  FROM public.turnos_caja
  WHERE id = v_venta.turno_id;

  IF COALESCE(v_turno_estado, '') <> 'abierto' THEN
    RAISE EXCEPTION 'Solo se pueden anular ventas rápidas pertenecientes al turno de caja abierto actual';
  END IF;

  -- 1. Devolver insumos al inventario según receta de cada producto vendido
  IF v_venta.items IS NOT NULL AND jsonb_typeof(v_venta.items) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_venta.items)
    LOOP
      v_cantidad := COALESCE((v_item->>'cantidad')::INT, 0);
      IF v_cantidad > 0 THEN
        FOR v_rec IN
          SELECT r.insumo_id, COALESCE(r.cantidad, r.cantidad_usada, 0) AS cant_insumo
          FROM public.receta r
          WHERE r.producto_id = (v_item->>'producto_id')::BIGINT
            AND COALESCE(r.cantidad, r.cantidad_usada, 0) > 0
        LOOP
          UPDATE public.insumos
          SET stock_actual = COALESCE(stock_actual, 0) + (v_rec.cant_insumo * v_cantidad)
          WHERE id = v_rec.insumo_id;

          INSERT INTO public.movimientos_inventario (
            insumo_id,
            tipo,
            cantidad,
            motivo,
            registrado_por
          )
          VALUES (
            v_rec.insumo_id,
            'ajuste_positivo',
            v_rec.cant_insumo * v_cantidad,
            'Anulación venta rápida #' || p_venta_id::TEXT || ': ' || v_motivo,
            v_uid
          );
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- 2. Retirar el ingreso de movimientos_caja para no inflar Total Vendido ni Egresos
  v_mov_id := v_venta.movimiento_caja_id;
  IF v_mov_id IS NULL THEN
    SELECT id INTO v_mov_id
    FROM public.movimientos_caja
    WHERE turno_id = v_venta.turno_id
      AND categoria = 'venta_rapida'
      AND concepto LIKE 'Venta rápida #' || p_venta_id::TEXT || ':%'
    ORDER BY id DESC
    LIMIT 1;
  END IF;

  IF v_mov_id IS NOT NULL THEN
    DELETE FROM public.movimientos_caja
    WHERE id = v_mov_id;
  END IF;

  -- 3. Marcar venta rápida como anulada conservando auditoría completa
  UPDATE public.ventas_rapidas
  SET anulada = true,
      motivo_anulacion = v_motivo,
      anulada_por = v_uid,
      anulada_por_nombre = v_email,
      anulada_at = now(),
      movimiento_caja_id = NULL
  WHERE id = p_venta_id;

  RETURN jsonb_build_object(
    'success', true,
    'venta_id', p_venta_id,
    'anulada', true
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.anular_venta_rapida(BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anular_venta_rapida(BIGINT, TEXT) TO authenticated;

-- RPC: Corregir método de pago de una Venta Rápida activa sin tener que anularla
CREATE OR REPLACE FUNCTION public.cambiar_metodo_pago_venta_rapida(
  p_venta_id BIGINT,
  p_nuevo_metodo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_venta RECORD;
  v_turno_estado TEXT;
  v_mov_id BIGINT;
BEGIN
  v_uid := (select auth.uid());
  v_role := COALESCE((select auth.jwt() -> 'app_metadata' ->> 'role'), '');

  IF v_uid IS NULL OR v_role NOT IN ('cajero', 'admin') THEN
    RAISE EXCEPTION 'Solo el cajero o administrador puede corregir ventas rápidas'
      USING ERRCODE = '42501';
  END IF;

  IF p_nuevo_metodo NOT IN ('efectivo', 'nequi', 'datafono') THEN
    RAISE EXCEPTION 'Método de pago inválido: %', p_nuevo_metodo;
  END IF;

  SELECT *
  INTO v_venta
  FROM public.ventas_rapidas
  WHERE id = p_venta_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró la venta rápida #% ', p_venta_id;
  END IF;

  IF v_venta.anulada = true THEN
    RAISE EXCEPTION 'No se puede cambiar el método de pago de una venta anulada';
  END IF;

  SELECT estado INTO v_turno_estado
  FROM public.turnos_caja
  WHERE id = v_venta.turno_id;

  IF COALESCE(v_turno_estado, '') <> 'abierto' THEN
    RAISE EXCEPTION 'Solo se pueden corregir ventas rápidas del turno abierto actual';
  END IF;

  v_mov_id := v_venta.movimiento_caja_id;
  IF v_mov_id IS NULL THEN
    SELECT id INTO v_mov_id
    FROM public.movimientos_caja
    WHERE turno_id = v_venta.turno_id
      AND categoria = 'venta_rapida'
      AND concepto LIKE 'Venta rápida #' || p_venta_id::TEXT || ':%'
    ORDER BY id DESC
    LIMIT 1;
  END IF;

  IF v_mov_id IS NOT NULL THEN
    UPDATE public.movimientos_caja
    SET metodo_pago = p_nuevo_metodo
    WHERE id = v_mov_id;
  END IF;

  UPDATE public.ventas_rapidas
  SET metodo_pago = p_nuevo_metodo,
      movimiento_caja_id = COALESCE(v_venta.movimiento_caja_id, v_mov_id)
  WHERE id = p_venta_id;

  RETURN jsonb_build_object(
    'success', true,
    'venta_id', p_venta_id,
    'metodo_pago', p_nuevo_metodo
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cambiar_metodo_pago_venta_rapida(BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cambiar_metodo_pago_venta_rapida(BIGINT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. ADMINISTRACIÓN DE MESAS DESDE LA APP (EXCLUSIVO ADMIN)
-- ----------------------------------------------------------------------------
ALTER TABLE public.mesas
  ADD COLUMN IF NOT EXISTS activa BOOLEAN NOT NULL DEFAULT true;

GRANT SELECT, INSERT, UPDATE ON public.mesas TO authenticated;

DO $$
DECLARE
  v_seq TEXT;
BEGIN
  v_seq := pg_get_serial_sequence('public.mesas', 'id');
  IF v_seq IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated', v_seq);
  END IF;
END $$;

DROP POLICY IF EXISTS "mesas_insert_admin" ON public.mesas;
CREATE POLICY "mesas_insert_admin"
  ON public.mesas
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- RPC segura para crear o editar una mesa validando duplicados y ocupación
CREATE OR REPLACE FUNCTION public.guardar_mesa_admin(
  p_id BIGINT DEFAULT NULL,
  p_numero TEXT DEFAULT NULL,
  p_zona TEXT DEFAULT 'Salón',
  p_capacidad INT DEFAULT 4,
  p_activa BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_numero TEXT;
  v_zona TEXT;
  v_capacidad INT;
  v_mesa_actual RECORD;
  v_duplicada BIGINT;
  v_mesa_id BIGINT;
BEGIN
  v_uid := (select auth.uid());
  v_role := COALESCE((select auth.jwt() -> 'app_metadata' ->> 'role'), '');

  IF v_uid IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'Solo el administrador puede crear o editar mesas'
      USING ERRCODE = '42501';
  END IF;

  v_numero := btrim(COALESCE(p_numero, ''));
  IF v_numero = '' THEN
    RAISE EXCEPTION 'El número o identificador de la mesa es obligatorio';
  END IF;

  v_zona := COALESCE(NULLIF(btrim(COALESCE(p_zona, '')), ''), 'Salón');
  v_capacidad := COALESCE(p_capacidad, 4);
  IF v_capacidad < 1 OR v_capacidad > 100 THEN
    RAISE EXCEPTION 'La capacidad debe estar entre 1 y 100 personas';
  END IF;

  SELECT id INTO v_duplicada
  FROM public.mesas
  WHERE lower(btrim(numero)) = lower(v_numero)
    AND (p_id IS NULL OR id <> p_id)
  LIMIT 1;

  IF v_duplicada IS NOT NULL THEN
    RAISE EXCEPTION 'Ya existe una mesa registrada con el identificador "%"', v_numero;
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_mesa_actual
    FROM public.mesas
    WHERE id = p_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No se encontró la mesa #% ', p_id;
    END IF;

    IF COALESCE(p_activa, true) = false AND v_mesa_actual.estado = 'ocupada' THEN
      RAISE EXCEPTION 'No puedes desactivar la mesa "%" mientras está ocupada. Cóbrala o libérala primero.', v_mesa_actual.numero;
    END IF;

    UPDATE public.mesas
    SET numero = v_numero,
        zona = v_zona,
        capacidad = v_capacidad,
        activa = COALESCE(p_activa, v_mesa_actual.activa, true)
    WHERE id = p_id
    RETURNING id INTO v_mesa_id;
  ELSE
    INSERT INTO public.mesas (numero, zona, capacidad, estado, activa)
    VALUES (v_numero, v_zona, v_capacidad, 'libre', COALESCE(p_activa, true))
    RETURNING id INTO v_mesa_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'mesa_id', v_mesa_id,
    'numero', v_numero,
    'zona', v_zona,
    'capacidad', v_capacidad,
    'activa', COALESCE(p_activa, true)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guardar_mesa_admin(BIGINT, TEXT, TEXT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_mesa_admin(BIGINT, TEXT, TEXT, INT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. LISTADO SEGURO DE EMPLEADOS PARA EL MÓDULO DE PERSONAL (EXCLUSIVO ADMIN)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listar_empleados_admin()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_result JSONB;
BEGIN
  v_uid := (select auth.uid());
  v_role := COALESCE((select auth.jwt() -> 'app_metadata' ->> 'role'), '');

  IF v_uid IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'Solo el administrador puede consultar la lista de personal'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'nombre', COALESCE(
          NULLIF(btrim(u.raw_user_meta_data->>'nombre'), ''),
          split_part(COALESCE(u.email, ''), '@', 1)
        ),
        'role', COALESCE(
          NULLIF(btrim(u.raw_app_meta_data->>'role'), ''),
          NULLIF(btrim(u.raw_user_meta_data->>'role'), ''),
          'mesero'
        ),
        'activo', (
          (u.banned_until IS NULL OR u.banned_until <= now())
          AND COALESCE((u.raw_app_meta_data->>'activo')::BOOLEAN, true)
        ),
        'last_sign_in_at', u.last_sign_in_at,
        'created_at', u.created_at
      )
      ORDER BY u.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM auth.users u
  WHERE u.deleted_at IS NULL;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.listar_empleados_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_empleados_admin() TO authenticated;
