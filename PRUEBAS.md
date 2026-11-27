# Lista de pruebas antes del lanzamiento

Marcá cada punto. Usá tu celular (datos móviles y Wi-Fi) y, si podés, un iPhone y un Android.
Para las compras de prueba hacé un SINPE real de bajo monto, o subí cualquier captura y después cancelá el pedido.

> Consejo: antes de empezar, creá una fila de prueba en **Productos**: `prueba-1 | Producto de prueba | Pruebas | Única | 100 | 3 | | ☑`.
> Al terminar, desmarcá **Activo** o borrá la fila.

## A. Backend y publicación
- [ ] Abrir la URL `/exec` en el navegador muestra `{"ok":true,…}` con los productos.
- [ ] Esa respuesta **no** contiene nombres, cédulas, teléfonos ni correos de clientes (solo el catálogo).
- [ ] Menú **Tienda → Enviar correo de prueba**: llega el correo con los colores del club y el escudo.
- [ ] La tienda abre en `https://escorpionescomercial.github.io/tienda/` y **no** muestra la franja de "Modo demostración".

## B. Catálogo
- [ ] Se ven todos los productos activos con foto, nombre, precio en formato `₡20.000`.
- [ ] Un producto con **Activo** desmarcado desaparece al recargar.
- [ ] Poner Stock = **3** en un producto → al recargar aparece "**¡Quedan pocas unidades!**" (sin número).
- [ ] Cambiar `UMBRAL_POCAS_UNIDADES` a 2 → la etiqueta desaparece. Volver a 5.
- [ ] Poner Stock = **0** → aparece "**Agotado**" y el botón no deja agregar.
- [ ] Producto con varias variantes: tocar cada variante cambia foto, precio y etiqueta.

## C. Carrito
- [ ] Agregar productos: el contador del carrito sube y la barra azul de abajo muestra el **total**.
- [ ] Subir/bajar cantidad y eliminar funcionan; el total se recalcula.
- [ ] Con Stock = 3, no deja poner más de 3 unidades (sale "No hay más unidades disponibles").
- [ ] Cerrar el navegador y volver a abrir: el carrito sigue ahí.
- [ ] Desactivar en el Sheet un producto que está en el carrito y recargar: se quita del carrito con un aviso.

## D. Checkout
- [ ] Enviar vacío muestra un error en cada campo obligatorio, en el comprobante y en la casilla.
- [ ] Cédula `1-1234-0567` ✔ · `112340567` ✔ · DIMEX de 12 dígitos ✔ · `12345` ✘.
- [ ] Teléfono `8888-8888` ✔ · `+506 8888 8888` ✔ · `1234` ✘.
- [ ] Correo sin `@` ✘.
- [ ] El monto a transferir coincide con el total del carrito.
- [ ] Se ven el número SINPE **8603-8395** y el titular **Escorpiones**; **Copiar número** lo copia (pegalo en la app del banco).
- [ ] Adjuntar captura **PNG/JPG**: se ve la vista previa.
- [ ] Adjuntar **foto HEIC del iPhone**: se acepta.
- [ ] Adjuntar **PDF**: se acepta (muestra el ícono PDF).
- [ ] Adjuntar un archivo `.docx` o un PDF de más de 5 MB: se rechaza con un mensaje claro.
- [ ] Sin marcar "Entiendo que mi pedido queda reservado…" no deja enviar.

## E. Compra de prueba completa
- [ ] Enviar el pedido: aparece la pantalla "Enviando tu pedido…" y luego la confirmación con **ESC-0001**.
- [ ] El carrito queda vacío.
- [ ] **Correo para vos** (`CORREO_NOTIFICACION`): n.º de pedido, datos del cliente, productos, total, botón
      **Ver comprobante en Drive** (abre la imagen) y **Abrir pedido en el Sheet** (lleva a la fila).
- [ ] **Correo para el cliente**: n.º de pedido, resumen, total, "Estamos verificando tu pago" e instrucciones de retiro.
      Revisá cómo se ve en Gmail del celular.
- [ ] **Drive**: en `Tienda Escorpiones / Comprobantes SINPE` está `ESC-0001_NombreCliente.jpg`.
- [ ] **Hoja Pedidos**: nueva fila con todos los datos, Estado = "Pendiente de verificar".
- [ ] **Hoja Productos**: el stock bajó exactamente en las unidades compradas.
- [ ] Un segundo pedido sale como **ESC-0002**.

## F. Estados del pedido
- [ ] Cambiar Estado a **Reservado** → el cliente recibe "✅ Pago verificado… listo para retirar" y la columna
      "Correo pago verificado enviado" queda marcada. Volver a ponerlo en Reservado **no** manda otro correo.
- [ ] Cambiar Estado a **Cancelado** → el stock vuelve a subir y "Stock devuelto" queda marcado.
      Ponerlo otra vez en Cancelado **no** devuelve stock dos veces.
- [ ] Cambiar Estado a **Entregado** → no pasa nada más (solo queda registrado).

## G. Stock al límite (dos compras al mismo tiempo)
- [ ] Poner Stock = **1** en el producto de prueba. Abrir la tienda en **dos celulares**, agregar el producto en ambos,
      llenar todo y tocar **Enviar** casi al mismo tiempo.
- [ ] Uno recibe confirmación; el otro ve "Algunos productos ya no tienen suficientes unidades…" y su carrito se ajusta.
- [ ] El stock queda en **0** (nunca negativo) y solo hay **un** pedido nuevo.

## H. Errores
- [ ] Modo avión justo antes de tocar **Enviar**: sale un mensaje amigable y el pedido **no** se registra.
- [ ] Al volver la conexión, enviar de nuevo funciona.

## I. Compartir y SEO
- [ ] Mandar el link por WhatsApp: se ve la tarjeta azul con el escudo y "Tienda Oficial · Escorpiones de Belén".
- [ ] Probar el link en <https://www.opengraph.xyz/> (vista previa de Facebook/Instagram).
- [ ] El ícono de la pestaña es el escudo.

## J. Limpieza antes de lanzar
- [ ] Borrar las filas de prueba de **Pedidos** y los comprobantes de prueba en Drive.
- [ ] Desactivar o borrar el producto de prueba y dejar el stock real.
- [ ] (Opcional) Reiniciar la numeración a ESC-0001: en Apps Script → ⚙️ **Configuración del proyecto** →
      **Propiedades del script** → borrar `ULTIMO_PEDIDO`.
