# Guía paso a paso · Tienda Escorpiones FC

Esta guía es para alguien sin conocimientos técnicos. Seguila en orden; la primera vez toma unos **30 minutos**.
Hacelo desde una **computadora** (no desde el celular), con la sesión iniciada en la cuenta de Google del club
(**antonio@scorpionacademy.org**).

---

## ¿Qué se edita y dónde?

| Quiero cambiar…                                        | Dónde                                                     |
|--------------------------------------------------------|-----------------------------------------------------------|
| Productos, variantes, precios, stock, fotos, activar/desactivar | Google Sheet → hoja **Productos**                  |
| Número SINPE, titular, correo de avisos, umbral de "pocas unidades", horario de retiro, WhatsApp | Google Sheet → hoja **Config** |
| Estado de un pedido (verificado, entregado, cancelado) | Google Sheet → hoja **Pedidos**, columna **Estado**       |
| Fotos de productos (archivos)                          | GitHub → carpeta `img/productos/`                         |
| La dirección del backend (solo una vez)               | GitHub → archivo `app.js`, línea `const API_URL = '...'`  |

Los cambios en el Sheet se ven en la tienda **al recargar la página**. No hay que volver a publicar nada.

---

## Paso 1 · Crear el Google Sheet

1. Entrá a <https://sheets.new> (crea una hoja nueva en blanco).
2. Arriba a la izquierda, donde dice "Hoja de cálculo sin título", escribí: **Tienda Escorpiones**.

## Paso 2 · Pegar el código (Apps Script)

1. En el Sheet, menú **Extensiones → Apps Script**. Se abre una pestaña nueva.
2. Arriba a la izquierda, cambiá "Proyecto sin título" por **Tienda Escorpiones**.
3. Vas a ver un archivo `Código.gs` con unas líneas (`function myFunction() {…}`). **Borrá todo** ese contenido.
4. Abrí el archivo [`apps-script/Code.gs`](apps-script/Code.gs) de este repositorio, tocá el botón **Copy raw file**
   (ícono de dos cuadritos, arriba a la derecha) y pegalo en el editor de Apps Script.
5. Tocá el ícono de **disquete (Guardar)** o `Ctrl + S`.

## Paso 3 · Configurar todo automáticamente (y autorizar permisos)

1. En la barra de arriba del editor hay un selector de función. Elegí **`configurarTienda`**.
2. Tocá **▶ Ejecutar**.
3. Aparece "Se necesita autorización" → **Revisar permisos** → elegí la cuenta **antonio@scorpionacademy.org**.
4. Si sale "Google no verificó esta app": tocá **Configuración avanzada** → **Ir a Tienda Escorpiones (no seguro)**.
   Es normal: la "app" es tu propio código y solo vos la usás.
5. Tocá **Permitir**. Los permisos que pide son:
   - **Hojas de cálculo**: leer productos y escribir pedidos.
   - **Google Drive**: guardar los comprobantes de SINPE en tu Drive.
   - **Enviar correos en tu nombre**: avisarte a vos y confirmarle al cliente.
   - **Activadores**: devolver el stock cuando cancelás un pedido.
6. Esperá a que abajo diga "Ejecución completada".

Volvé a la pestaña del Sheet y recargala. Ahora tiene 3 hojas:

- **Pedidos**: vacía, con encabezados y la columna Estado con lista desplegable.
- **Productos**: las 8 gorras a ₡20.000 (con el stock en 0).
- **Config**: SINPE 8603-8395 a nombre de Escorpiones, tu correo, umbral 5, horario de retiro (lunes a viernes, de 9:00 a.m. a 12:00 p.m. y de 2:00 p.m. a 6:00 p.m.) y WhatsApp.

También se crea en tu Drive la carpeta **Tienda Escorpiones / Comprobantes SINPE**, y aparece un menú nuevo
**Tienda** en el Sheet.

👉 **Ingresá el stock** en la hoja Productos (columna **Stock**). Viene en **0**, así que mientras no lo llenés
   todas las gorras salen como **Agotado** y nadie puede comprarlas.

## Paso 4 · Publicar el backend como "Aplicación web"

1. En el editor de Apps Script, botón azul **Implementar → Nueva implementación**.
2. Tocá el engranaje ⚙️ junto a "Seleccionar tipo" y elegí **Aplicación web**.
3. Llená así:
   - Descripción: `Tienda v1`
   - **Ejecutar como: Yo (antonio@scorpionacademy.org)**
   - **Quién tiene acceso: Cualquier persona**
4. Tocá **Implementar**. Si te vuelve a pedir permisos, autorizá igual que en el paso 3.
5. Copiá la **URL de la aplicación web**. Se ve así:
   `https://script.google.com/macros/s/AKfycb…larguísimo…/exec`
6. Prueba rápida: pegá esa URL en el navegador. Tenés que ver texto que empieza con `{"ok":true,…` y
   la lista de gorras. Si lo ves, el backend funciona.

> ⚠️ Si en "Quién tiene acceso" **no aparece "Cualquier persona"** (solo "Cualquier persona de
> scorpionacademy.org"), el administrador de Google Workspace del dominio tiene bloqueado compartir apps
> fuera de la organización. Hay que pedirle que lo permita en la Consola de administración
> (Apps → Google Workspace → Drive y Docs → Configuración de uso compartido), o usar una cuenta Gmail
> personal del club para el Sheet.

## Paso 5 · Conectar la tienda con el backend

1. En GitHub, abrí el repositorio **tiendaescorpiones/tiendaescorpiones.github.io** y entrá al archivo **`app.js`**.
2. Tocá el ícono del **lápiz ✏️** (Edit this file).
3. Cerca de la línea 15 está:
   ```js
   const API_URL = '';
   ```
   Pegá tu URL **entre las comillas**:
   ```js
   const API_URL = 'https://script.google.com/macros/s/AKfycb…/exec';
   ```
4. Tocá **Commit changes…** → **Commit changes**.

Mientras `API_URL` esté vacía, la tienda funciona en **modo demostración**: muestra una franja amarilla y los
pedidos **no se registran**.

## Paso 6 · Publicar en GitHub Pages

1. En el repositorio, **Settings → Pages** (menú de la izquierda).
2. En "Build and deployment": Source **Deploy from a branch**, Branch **main**, carpeta **/ (root)** → **Save**.
3. Esperá 1–2 minutos y recargá. Arriba aparece: *Your site is live at*
   **https://tiendaescorpiones.github.io/**

Cada cambio que guardes en GitHub se publica solo en 1–2 minutos.

## Paso 7 · Probar antes de lanzar

1. En el Sheet: menú **Tienda → Enviar correo de prueba**. Te tiene que llegar un correo con los colores del club.
2. Hacé la lista completa de [`PRUEBAS.md`](PRUEBAS.md).

---

## Operación del día a día

1. **Entra un pedido**: te llega un correo "🛒 Nuevo pedido ESC-0001…" con los datos del cliente, el detalle, el
   total y dos botones: **Ver comprobante en Drive** y **Abrir pedido en el Sheet**. El stock ya se descontó.
2. **Verificá el SINPE** en tu banco: que el monto y el nombre coincidan con el comprobante.
3. En la hoja **Pedidos**, cambiá **Estado** a **Reservado**. El cliente recibe automáticamente el correo
   "✅ Pago verificado, ya podés retirar". (Si no querés mandar ese correo, desmarcá `ENVIAR_CORREO_RESERVADO` en Config.)
4. Cuando el cliente retire (con su **cédula** y **número de pedido**), cambiá Estado a **Entregado**.
5. Si el pago no llega o el comprobante es falso: Estado → **Cancelado**. **El stock se devuelve solo**
   (en la columna "Stock devuelto" queda la marca). Contactá al cliente por WhatsApp (su teléfono está en el pedido).

Las columnas **"Correo pago verificado enviado"**, **"Stock devuelto"** y la oculta **"Datos internos"** las maneja el
sistema: no las edités. Si por error ponés Cancelado y lo devolvés a otro estado, el stock se vuelve a descontar.

---

## Fase 2 · Cargar productos reales

En la hoja **Productos**, **una fila por cada variante** (talla, color o combinación):

| ID              | Producto              | Categoría  | Variante | Precio | Stock | Imagen_URL                         | Activo | Descripción         |
|-----------------|-----------------------|------------|----------|--------|-------|------------------------------------|--------|---------------------|
| camiseta-2027-s | Camiseta oficial 2027 | Camisetas  | S        | 25000  | 10    | img/productos/camiseta-2027.webp   | ☑      | Tela dry-fit.       |
| camiseta-2027-m | Camiseta oficial 2027 | Camisetas  | M        | 25000  | 15    | img/productos/camiseta-2027.webp   | ☑      |                     |
| camiseta-2027-xxl | Camiseta oficial 2027 | Camisetas | XXL    | 27000  | 4     | img/productos/camiseta-2027.webp   | ☑      |                     |

Reglas:

- **ID**: único, sin espacios ni tildes (usá guiones). **No cambiés el ID** de un producto que ya tiene pedidos.
- **Producto**: las filas con **exactamente el mismo nombre** se agrupan en una sola tarjeta con botones de variante.
- **Variante**: lo que ve el cliente en el botón (`S`, `M`, `Azul`, `M · Azul`). Si el producto no tiene variantes,
  poné `Única` y no se muestran botones.
- **Precio**: número sin símbolo ni puntos (`25000`). Cada variante puede tener su precio.
- **Stock**: unidades disponibles para vender. El sistema lo **descuenta solo** con cada pedido y lo **devuelve** si cancelás.
  Con stock ≤ umbral (Config) sale "¡Quedan pocas unidades!"; con 0 sale "Agotado". El número nunca se muestra.
- **Imagen_URL**: cada variante puede tener su propia foto (por ejemplo, otro color). Dos opciones:
  - **Recomendada**: subí la foto a GitHub en `img/productos/` (en el repo: entrá a la carpeta → **Add file → Upload files**)
    y poné la ruta, por ejemplo `img/productos/camiseta-2027.webp`. Fotos cuadradas, fondo claro, menos de 300 KB.
  - Link de Google Drive: compartí la foto como **"Cualquier persona con el enlace"** y pegá el link. El sistema lo convierte.
- **Activo**: desmarcalo para ocultar una variante sin borrarla.
- **Categoría**: si hay más de una, aparecen filtros arriba del catálogo (Gorras, Camisetas, Hoodies…).
- **No cambiés los nombres de los encabezados** (sí podés mover columnas de lugar).

---

## Si cambiás el código de Apps Script más adelante

Después de pegar una versión nueva de `Code.gs`: **Implementar → Administrar implementaciones → ✏️ (editar) →
Versión: "Nueva versión" → Implementar**. Así **se mantiene la misma URL** y no hay que tocar `app.js`.
(Si hacés "Nueva implementación", la URL cambia y hay que actualizar `app.js`.)

## Límites a tener en cuenta (cuentas gratuitas de Google)

- **Correos**: cada pedido manda 2 correos (más 1 al marcarlo Reservado). Con Google Workspace el límite es de ~1.500
  destinatarios por día; con Gmail gratuito, ~100 por día.
- **Velocidad**: el envío del pedido tarda de 3 a 10 segundos (Google procesa el comprobante). Es normal.
- **Comprobantes**: quedan **privados** en tu Drive; solo vos (y quien vos compartás) los ve.

## Problemas comunes

| Síntoma | Solución |
|---|---|
| La tienda dice "No pudimos cargar la tienda" | Revisá que `API_URL` termine en `/exec` y que la implementación tenga acceso "Cualquier persona". |
| La tienda sigue en "Modo demostración" | `API_URL` está vacía en `app.js`. Esperá 2 minutos después de guardar y recargá. |
| No llegan los correos | Menú Tienda → Enviar correo de prueba. Revisá spam. Revisá `CORREO_NOTIFICACION` en Config. |
| Al cancelar no se devuelve el stock | Menú Tienda → **Reinstalar activador de Estado**. |
| Cambié el código y no se refleja | Falta "Administrar implementaciones → Nueva versión" (ver arriba). |
| Una foto no aparece | Revisá la ruta exacta (mayúsculas y extensión) o que el link de Drive sea público. |
