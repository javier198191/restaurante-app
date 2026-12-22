---
name: pos-restaurante
description: Reglas de diseño del sistema POS de este restaurante (pantalla táctil, sencillo, rápido, apto para personas mayores). Úsala SIEMPRE que se cree, cambie o revise cualquier pantalla, botón, color, texto o flujo del frontend - mesas, toma de pedido, comanda, cobro, caja, inventario, panel o ajustes.
---

# Diseño del POS del restaurante

**La prueba que decide todo:** una persona de 80 años que nunca ha usado el sistema debe poder tomar un pedido y cobrarlo sin que nadie le explique. Si una decisión hace la pantalla más bonita pero menos obvia, se descarta.

Si también se usa `frontend-design`, estas reglas mandan: aquí la personalidad está en el orden y la claridad, no en sorprender.

## 1. Quién lo usa y dónde

| Rol | Equipo | Su tarea principal | Lo primero que ve |
|---|---|---|---|
| Mesero | Celular, de pie, con una mano | Tomar el pedido | Las mesas |
| Cajero | PC o tablet de caja, a veces celular | Tomar pedidos y cobrar | Las mesas; cobrar a un toque |
| Admin | PC o celular | Ver cómo va el negocio | El panel |

Cada rol ve solo lo que usa. Lo que no puede hacer no se muestra, ni siquiera deshabilitado.

## 2. Distribución

**PC y tablet horizontal (desde 1024 px): pantalla dividida.**

```
┌───────────────────────────────┬──────────────────┐
│ Categorías                    │ Mesa 5           │
│ ┌───────┐ ┌───────┐ ┌───────┐ │ 2 Churrasco      │
│ │ Plato │ │ Plato │ │ Plato │ │   Término: 3/4   │
│ └───────┘ └───────┘ └───────┘ │ 1 Gaseosa        │
│ ┌───────┐ ┌───────┐ ┌───────┐ │                  │
│ │ Plato │ │ Plato │ │ Plato │ │ Total   $ 81.000 │
│ └───────┘ └───────┘ └───────┘ │ [Enviar a cocina]│
└───────────────────────────────┴──────────────────┘
  Menú a la izquierda (~65%)      Comanda fija (~35%)
```

- La comanda siempre está visible a la derecha, entre 360 y 440 px de ancho. Solo se desplaza su lista: el total y el botón principal nunca se salen de la pantalla.
- Tocar un plato lo agrega de inmediato a la comanda, sin pantalla intermedia, salvo que tenga opciones obligatorias.

**Celular: la división no cabe, así que se conserva la idea.** El menú ocupa la pantalla y la comanda es una barra fija abajo con cantidad, total y botón de enviar; al tocarla se abre completa. Nunca encoger las dos columnas para que quepan. Lo importante va abajo, al alcance del pulgar.

**Siempre:** cada botón conserva su lugar entre pantallas. Nada se desplaza a los lados, salvo la fila de categorías.

## 3. Tamaños táctiles

| Elemento | Mínimo |
|---|---|
| Cualquier cosa que se toque | 48 × 48 px |
| Botón principal (Enviar, Cobrar) | 64 px de alto y todo el ancho de su columna |
| Tarjeta de plato o mesa | 96 px de alto; se toca toda la tarjeta |
| Separación entre botones | 8 px; 16 px entre uno normal y uno que anula |

- Texto normal 18 px; nombres de plato y mesa 20 px o más; totales 32 px o más. Nada por debajo de 16 px.
- Nada depende de pasar el mouse, doble toque, mantener presionado o deslizar.
- Todo botón responde al toque al instante. Mientras guarda, dice lo que hace ("Cobrando...") y no se puede tocar dos veces.
- Los campos de dinero abren teclado numérico. Los valores frecuentes son botones (10%, sin servicio).

## 4. Color: cada uno significa una sola cosa

El color es para entender sin leer: todo lo importante lleva el suyo. Los valores ya definidos están en `frontend/src/lib/estilos.ts`; usarlos, no inventar otros.

| Qué | Color |
|---|---|
| Cobrar, enviar, confirmar | Verde (botón principal) |
| Dinero: precios y totales | Texto verde |
| Anular, eliminar, liberar sin cobrar | Rojo |
| Mesa libre | Fondo verde claro |
| Mesa ocupada | Azul índigo oscuro |
| Mesa demorada (2 horas o más) | Toda la tarjeta ámbar |
| Término y notas de cocina | Resaltado ámbar |
| Para llevar | Resaltado naranja |
| Cantidad de un plato | Número blanco en cuadro oscuro |
| Medios de pago | Efectivo verde, Nequi morado, Datáfono azul, Varios naranja, cada uno con ícono |
| Seleccionado, navegación, agregar | Color del negocio (clases `blue-*`) |
| Todo lo demás | Neutro |

- Un solo botón verde grande por pantalla.
- El rojo se reserva para anular o para un error. Una mesa ocupada no es un problema: no va en rojo.
- El color nunca va solo: siempre con palabra o ícono, porque hay personas que no distinguen rojo y verde.
- Contraste mínimo 7:1 en texto y 3:1 en bordes de controles. Prohibido el gris tenue sobre fondo oscuro y el texto transparente.
- Fondo claro y texto casi negro, letra Atkinson Hyperlegible.
- El color del negocio se cambia en "Tu negocio" (`lib/marca.ts`). Si es verde o rojo, cobrar y anular deben seguir distinguiéndose por texto, ícono y posición.

## 5. Sin ruido visual

- Una tarea por pantalla. Antes de agregar algo: ¿el usuario lo necesita en este momento? Si no, se quita o va detrás de "Más".
- Sin degradados, brillos, sombras decorativas, animaciones de adorno ni insignias que no cambien una decisión.
- Sin subtítulos que expliquen lo evidente. Si un botón necesita explicación, se cambia el botón.
- Bordes solo para separar cosas distintas. No meter tarjetas dentro de tarjetas.
- Un ícono siempre va con su palabra. Excepciones: + y – junto a una cantidad.

## 6. Palabras

- Español de Colombia, corto y cotidiano: "Cobrar", "Enviar a cocina", "Anular", "Volver".
- El botón dice lo que va a pasar, con el valor: "Cobrar $ 81.000". Nunca "Aceptar", "OK" ni "Procesar".
- La misma acción se llama igual en todas partes.
- Prohibido en pantalla: ids internos, "stock", "RPC", "sync", "pax" o nombres técnicos. Se muestra el número de la mesa, nunca su id.
- Los errores dicen qué pasó y qué hacer: "No hay internet. El pedido quedó guardado y se enviará solo."
- El servicio voluntario sugerido es el 10% redondeado hacia abajo a miles (`servicioSugerido`): $ 10.800 queda en $ 10.000.
- No preguntar con qué billetes paga el cliente ni calcular el vuelto: a la caja entra lo mismo.
- Dinero sin decimales: `$ 81.000` (usar `formatCOP` de `lib/formato.ts`).

## 7. Rapidez y errores

- Pedido sencillo: máximo 3 toques desde la mesa hasta el primer plato agregado. Cobro en efectivo exacto: máximo 3 toques desde la mesa.
- Al terminar una tarea se vuelve solo a las mesas, con un aviso de lo que pasó (enviar a cocina no deja a nadie en la pantalla del pedido).
- Lo peligroso y poco usado (liberar sin cobrar) va pequeño, lejos del botón Cobrar, y muestra una advertencia en rojo con el valor que se pierde antes de pedir el motivo.
- Lo reversible se hace sin preguntar y se puede deshacer. Solo se confirma lo que mueve dinero o no tiene vuelta atrás.
- La confirmación nombra la consecuencia: "¿Anular 2 Churrasco de la mesa 5?", con "Sí, anular" y "No, volver".
- Anular nunca queda pegado a Cobrar ni en el mismo lugar donde estaba el botón anterior, para evitar toques accidentales.
- Un pedido a medio tomar no se pierde por tocar Volver sin querer.

## 8. Antes de dar por terminada una pantalla

Revísala con capturas reales a 390×844 (celular), 1024×768 (tablet) y 1366×768 (PC de caja):

- [ ] En 3 segundos se entiende qué hacer primero.
- [ ] Hay un solo botón principal y se ve sin desplazarse.
- [ ] Todo lo tocable mide 48 px o más; ningún texto mide menos de 16 px.
- [ ] En PC la comanda está fija a la derecha con el total a la vista.
- [ ] En blanco y negro todavía se distingue cobrar de anular.
- [ ] Nada se corta, se monta ni se desborda, con nombres largos y valores de 7 cifras.
- [ ] Cada rol ve solo lo suyo.
- [ ] Se quitó por lo menos una cosa que sobraba.
