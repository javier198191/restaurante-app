export interface Categoria {
  id: number
  nombre: string
  created_at?: string
}

export interface Envase {
  id: number
  nombre: string
  descripcion?: string | null
  precio_adicional: number
  activo: boolean
  created_at?: string
}

export interface GrupoOpciones {
  id: number
  nombre: string
  opciones: string[]
  obligatorio: boolean
  multiple: boolean
  activo: boolean
}

export interface Producto {
  /** Preguntas que se hacen al pedir el plato (ej. término de la carne) */
  grupos_opciones?: GrupoOpciones[]
  id: number
  nombre: string
  precio: number
  categoria_id: number
  disponible: boolean
  envase_id?: number | null
  categorias?: Categoria | null
  envases?: Envase | null
  created_at?: string
}

export interface Database {
  public: {
    Tables: {
      mesas: {
        Row: {
          id: number
          numero: string
          zona: string
          capacidad: number
          estado?: string
          activa?: boolean
        }
        Insert: {
          id?: number
          numero: string
          zona: string
          capacidad: number
          estado?: string
          activa?: boolean
        }
        Update: {
          id?: number
          numero?: string
          zona?: string
          capacidad?: number
          estado?: string
          activa?: boolean
        }
      }
      categorias: {
        Row: Categoria
        Insert: Partial<Categoria>
        Update: Partial<Categoria>
      }
      productos: {
        Row: Producto
        Insert: Partial<Producto>
        Update: Partial<Producto>
      }
      pedidos: {
        Row: {
          id: number
          cliente_uuid?: string | null
          mesa_id: number
          usuario_id: string
          fecha_apertura?: string
          estado: string
        }
        Insert: {
          id?: number
          cliente_uuid?: string | null
          mesa_id: number
          usuario_id: string
          fecha_apertura?: string
          estado?: string
        }
        Update: {
          id?: number
          cliente_uuid?: string | null
          mesa_id?: number
          usuario_id?: string
          fecha_apertura?: string
          estado?: string
        }
      }
      detalle_pedido: {
        Row: {
          id: number
          pedido_id: number
          producto_id: number
          cantidad: number
          nota?: string | null
          impreso?: boolean
          es_para_llevar?: boolean
          envase_id?: number | null
          envase_nombre?: string | null
          precio_base?: number | null
          recargo_envase?: number
          precio_unitario?: number | null
        }
        Insert: {
          id?: number
          pedido_id: number
          producto_id: number
          cantidad: number
          nota?: string | null
          impreso?: boolean
          es_para_llevar?: boolean
          envase_id?: number | null
          envase_nombre?: string | null
          precio_base?: number | null
          recargo_envase?: number
          precio_unitario?: number | null
        }
        Update: {
          id?: number
          pedido_id?: number
          producto_id?: number
          cantidad?: number
          nota?: string | null
          impreso?: boolean
          es_para_llevar?: boolean
          envase_id?: number | null
          envase_nombre?: string | null
          precio_base?: number | null
          recargo_envase?: number
          precio_unitario?: number | null
        }
      }
      envases: {
        Row: Envase
        Insert: {
          id?: number
          nombre: string
          descripcion?: string | null
          precio_adicional: number
          activo?: boolean
          created_at?: string
        }
        Update: {
          id?: number
          nombre?: string
          descripcion?: string | null
          precio_adicional?: number
          activo?: boolean
          created_at?: string
        }
        Relationships: []
      }
      ventas_rapidas: {
        Row: VentaRapida
        Insert: {
          id?: number
          turno_id: number
          usuario_id?: string | null
          cajero_nombre?: string | null
          metodo_pago: 'efectivo' | 'nequi' | 'datafono'
          subtotal_productos?: number
          total_envases?: number
          total: number
          nota?: string | null
          items?: VentaRapidaItem[]
          created_at?: string
        }
        Update: Partial<VentaRapida>
        Relationships: []
      }
      insumos: {
        Row: Insumo
        Insert: {
          id?: number
          nombre: string
          unidad: string
          stock_actual?: number
          stock_minimo?: number
          costo_unitario?: number
          activo?: boolean
          created_at?: string
        }
        Update: {
          id?: number
          nombre?: string
          unidad?: string
          stock_actual?: number
          stock_minimo?: number
          costo_unitario?: number
          activo?: boolean
          created_at?: string
        }
        Relationships: []
      }
      receta: {
        Row: Receta
        Insert: {
          id?: number
          producto_id: number
          insumo_id: number
          cantidad: number
          created_at?: string
        }
        Update: {
          id?: number
          producto_id?: number
          insumo_id?: number
          cantidad?: number
          created_at?: string
        }
        Relationships: []
      }
      movimientos_inventario: {
        Row: MovimientoInventario
        Insert: {
          id?: number
          insumo_id: number
          tipo: string
          cantidad: number
          motivo?: string | null
          pedido_id?: number | null
          fecha?: string
        }
        Update: {
          id?: number
          insumo_id?: number
          tipo?: string
          cantidad?: number
          motivo?: string | null
          pedido_id?: number | null
          fecha?: string
        }
        Relationships: []
      }
    }
  }
}

export interface Insumo {
  id: number
  nombre: string
  unidad: 'porcion' | 'und' | 'g' | 'kg' | 'ml' | 'l' | string
  stock_actual: number
  stock_minimo: number
  costo_unitario: number
  activo: boolean
  created_at?: string
}

export interface Receta {
  id: number
  producto_id: number
  insumo_id: number
  cantidad: number
  created_at?: string
  insumos?: Insumo | null
  productos?: Producto | null
}

export interface MovimientoInventario {
  id: number
  insumo_id: number
  tipo: 'entrada' | 'merma' | 'consumo' | 'ajuste_positivo' | 'ajuste_negativo' | string
  cantidad: number
  motivo?: string | null
  pedido_id?: number | null
  fecha?: string
  insumos?: Insumo | null
}

export interface VentaRapidaItem {
  producto_id: number
  nombre: string
  cantidad: number
  precio_base: number
  es_para_llevar: boolean
  envase_nombre?: string | null
  recargo_envase: number
  precio_unitario: number
  total_linea: number
}

export interface VentaRapida {
  id: number
  turno_id: number
  movimiento_caja_id?: number | null
  usuario_id?: string | null
  cajero_nombre?: string | null
  metodo_pago: 'efectivo' | 'nequi' | 'datafono' | string
  subtotal_productos: number
  total_envases: number
  total: number
  nota?: string | null
  items: VentaRapidaItem[]
  anulada?: boolean
  motivo_anulacion?: string | null
  anulada_por_nombre?: string | null
  anulada_at?: string | null
  created_at?: string
}

