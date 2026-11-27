/**
 * ============================================================================
 *  TIENDA ESCORPIONES DE BELÉN · Backend (Google Apps Script)
 * ============================================================================
 *  Pegue este archivo completo en Extensiones > Apps Script del Google Sheet
 *  de la tienda. Los pasos están en GUIA.md.
 *
 *  NO hace falta editar este archivo para el día a día. Todo lo editable vive
 *  en el Google Sheet:
 *    - Hoja "Productos": productos, variantes, precios, stock, fotos, activo.
 *    - Hoja "Config":    número SINPE, titular, correo de avisos, umbral de
 *                        "pocas unidades", indicaciones de retiro, WhatsApp.
 *    - Hoja "Pedidos":   los pedidos que entran. Cambie la columna "Estado".
 *
 *  Funciones que se ejecutan a mano (menú "Tienda" del Sheet o editor):
 *    configurarTienda()   → crea hojas, encabezados, validaciones, productos
 *                           de ejemplo, carpeta de Drive y el activador.
 *    probarCorreo()       → manda un correo de prueba a su correo de avisos.
 * ============================================================================
 */

// ---------------------------------------------------------------------------
// Constantes internas (no hace falta tocarlas)
// ---------------------------------------------------------------------------
var HOJA_PRODUCTOS = 'Productos';
var HOJA_PEDIDOS = 'Pedidos';
var HOJA_CONFIG = 'Config';

var CARPETA_PRINCIPAL = 'Tienda Escorpiones';
var CARPETA_COMPROBANTES = 'Comprobantes SINPE';

var PREFIJO_PEDIDO = 'ESC-';
var MAX_COMPROBANTE_BYTES = 6 * 1024 * 1024; // ~5 MB + margen
var MAX_UNIDADES_POR_LINEA = 20;

var ESTADOS = ['Pendiente de verificar', 'Reservado', 'Entregado', 'Cancelado'];

// Columnas de "Pedidos" (1 = columna A)
var COL = {
  PEDIDO: 1, FECHA: 2, NOMBRE: 3, CEDULA: 4, TELEFONO: 5, CORREO: 6,
  DETALLE: 7, TOTAL: 8, COMPROBANTE: 9, ESTADO: 10, NOTAS: 11,
  CORREO_VERIFICADO: 12, STOCK_DEVUELTO: 13, ITEMS_JSON: 14
};
var ENCABEZADOS_PEDIDOS = [
  'N.º pedido', 'Fecha', 'Nombre', 'Cédula', 'Teléfono', 'Correo',
  'Productos (detalle)', 'Total', 'Comprobante (link)', 'Estado', 'Notas',
  'Correo "pago verificado" enviado', 'Stock devuelto', 'Datos internos (no editar)'
];

var ENCABEZADOS_PRODUCTOS = [
  'ID', 'Producto', 'Categoría', 'Variante', 'Precio', 'Stock',
  'Imagen_URL', 'Activo', 'Descripción'
];

// Colores del club
var AZUL = '#003399';
var AMARILLO = '#FFDC00';
var CELESTE = '#009FE3';

// ===========================================================================
//  WEB APP
// ===========================================================================

/** GET → catálogo público (solo productos activos + configuración pública). */
function doGet(e) {
  try {
    var cfg = leerConfig_();
    var umbral = Number(cfg.UMBRAL_POCAS_UNIDADES) || 5;
    var filas = leerProductos_();
    var productos = [];
    var indice = {};

    filas.forEach(function (p) {
      if (!p.activo || !p.id || !p.producto) return;
      var clave = p.producto;
      if (!indice[clave]) {
        indice[clave] = {
          nombre: p.producto,
          categoria: p.categoria || 'Otros',
          descripcion: p.descripcion || '',
          variantes: []
        };
        productos.push(indice[clave]);
      }
      if (!indice[clave].descripcion && p.descripcion) indice[clave].descripcion = p.descripcion;
      var stock = Math.max(0, Math.floor(p.stock));
      indice[clave].variantes.push({
        id: p.id,
        variante: p.variante || 'Única',
        precio: p.precio,
        imagen: p.imagen,
        estado: stock <= 0 ? 'agotado' : (stock <= umbral ? 'pocas' : 'disponible'),
        // Límite para el carrito. No se muestra en pantalla.
        max: Math.min(stock, MAX_UNIDADES_POR_LINEA)
      });
    });

    return json_({
      ok: true,
      actualizado: new Date().toISOString(),
      config: {
        sinpeNumero: String(cfg.SINPE_NUMERO || ''),
        sinpeTitular: String(cfg.SINPE_TITULAR || ''),
        retiroLugar: String(cfg.RETIRO_LUGAR || ''),
        retiroHorario: String(cfg.RETIRO_HORARIO || ''),
        retiroIndicaciones: String(cfg.RETIRO_INDICACIONES || ''),
        whatsapp: String(cfg.WHATSAPP || ''),
        whatsappNombre: String(cfg.WHATSAPP_NOMBRE || '')
      },
      productos: productos
    });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'error_interno', mensaje: 'No pudimos cargar el catálogo. Intentá de nuevo en un momento.' });
  }
}

/** POST → nuevo pedido. El cuerpo es JSON enviado como text/plain. */
function doPost(e) {
  var archivo = null;
  try {
    var datos;
    try {
      datos = JSON.parse(e.postData.contents);
    } catch (x) {
      return error_('datos_invalidos', 'No pudimos leer el pedido. Recargá la página e intentá de nuevo.');
    }

    // Campo trampa anti-spam: los humanos no lo ven ni lo llenan.
    if (datos.sitioWeb) return error_('datos_invalidos', 'No pudimos procesar el pedido.');

    // ---- 1. Validar datos del cliente ----
    var c = datos.cliente || {};
    var cliente = {
      nombre: limpiarTexto_(c.nombre, 120),
      cedula: normalizarCedula_(c.cedula),
      telefono: normalizarTelefono_(c.telefono),
      correo: limpiarTexto_(c.correo, 120).toLowerCase()
    };
    if (cliente.nombre.length < 5 || cliente.nombre.indexOf(' ') < 0) return error_('validacion', 'Escribí tu nombre completo.');
    if (!cliente.cedula) return error_('validacion', 'La cédula no es válida. Usá 9 dígitos (cédula nacional) o 11–12 dígitos (DIMEX).');
    if (!cliente.telefono) return error_('validacion', 'El teléfono debe tener 8 dígitos.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cliente.correo)) return error_('validacion', 'El correo electrónico no es válido.');
    if (datos.acepta !== true) return error_('validacion', 'Debés aceptar las condiciones de reserva.');

    // ---- 2. Validar carrito (cantidades) ----
    var pedidoItems = {};
    (datos.items || []).forEach(function (it) {
      var id = String(it.id || '').trim();
      var cant = Math.floor(Number(it.cantidad));
      if (!id || !(cant > 0)) return;
      pedidoItems[id] = (pedidoItems[id] || 0) + cant;
    });
    var ids = Object.keys(pedidoItems);
    if (!ids.length) return error_('carrito_vacio', 'Tu carrito está vacío.');

    // ---- 3. Validar comprobante ----
    var comp = datos.comprobante || {};
    var tipo = String(comp.tipo || '').toLowerCase();
    var tiposOk = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' };
    if (!comp.base64 || !tiposOk[tipo]) return error_('comprobante', 'Adjuntá el comprobante de SINPE Móvil (JPG, PNG, HEIC o PDF).');
    var bytes;
    try {
      bytes = Utilities.base64Decode(String(comp.base64).replace(/^data:[^,]+,/, ''));
    } catch (x) {
      return error_('comprobante', 'El comprobante llegó dañado. Intentá adjuntarlo de nuevo.');
    }
    if (bytes.length < 500) return error_('comprobante', 'El comprobante parece estar vacío. Adjuntalo de nuevo.');
    if (bytes.length > MAX_COMPROBANTE_BYTES) return error_('comprobante', 'El comprobante pesa demasiado (máximo 5 MB).');

    // ---- 4. Guardar el comprobante en Drive ANTES de tocar el stock ----
    //      (si Drive falla, no se descuenta nada)
    var carpeta = carpetaComprobantes_();
    var ext = tiposOk[tipo];
    archivo = carpeta.createFile(Utilities.newBlob(bytes, tipo, 'pendiente_' + Date.now() + '.' + ext));

    // ---- 5. Sección crítica: revalidar y descontar stock con candado ----
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) {
      borrarArchivo_(archivo);
      return error_('ocupado', 'Hay muchas compras en este momento. Esperá unos segundos e intentá de nuevo.');
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var numero, fila, lineas = [], total = 0, hojaPedidos;
    try {
      var hojaProd = ss.getSheetByName(HOJA_PRODUCTOS);
      var mapa = mapaProductos_(hojaProd);
      var sinStock = [];

      ids.forEach(function (id) {
        var p = mapa.porId[id];
        var cant = pedidoItems[id];
        if (!p || !p.activo) {
          sinStock.push({ id: id, nombre: 'Producto no disponible', disponible: 0 });
          return;
        }
        if (cant > MAX_UNIDADES_POR_LINEA || p.stock < cant) {
          sinStock.push({ id: id, nombre: nombreLinea_(p), disponible: Math.max(0, Math.min(p.stock, MAX_UNIDADES_POR_LINEA)) });
          return;
        }
        lineas.push({ id: id, producto: p.producto, variante: p.variante, precio: p.precio, cantidad: cant, fila: p.fila });
        total += p.precio * cant;
      });

      if (sinStock.length) {
        borrarArchivo_(archivo);
        return json_({
          ok: false,
          error: 'sin_stock',
          mensaje: 'Algunos productos ya no tienen suficientes unidades. Ajustamos tu carrito; revisalo y volvé a enviar.',
          detalles: sinStock
        });
      }

      // Descontar stock
      lineas.forEach(function (l) {
        var celda = hojaProd.getRange(l.fila, mapa.colStock);
        celda.setValue(Number(celda.getValue()) - l.cantidad);
      });

      // Número de pedido correlativo
      var props = PropertiesService.getScriptProperties();
      var n = Number(props.getProperty('ULTIMO_PEDIDO') || 0) + 1;
      props.setProperty('ULTIMO_PEDIDO', String(n));
      numero = PREFIJO_PEDIDO + ('0000' + n).slice(-Math.max(4, String(n).length));

      // Registrar pedido
      hojaPedidos = ss.getSheetByName(HOJA_PEDIDOS);
      fila = hojaPedidos.getLastRow() + 1;
      var detalle = lineas.map(function (l) {
        return l.cantidad + ' × ' + l.producto + (l.variante && l.variante !== 'Única' ? ' (' + l.variante + ')' : '') + ' — ' + colones_(l.precio * l.cantidad);
      }).join('\n');
      var itemsJson = JSON.stringify(lineas.map(function (l) { return { id: l.id, cantidad: l.cantidad }; }));

      // Renombrar el comprobante con el número de pedido
      archivo.setName(numero + '_' + nombreArchivo_(cliente.nombre) + '.' + ext);

      var valores = [
        numero, new Date(), cliente.nombre, cliente.cedula, cliente.telefono, cliente.correo,
        detalle, total, archivo.getUrl(), ESTADOS[0], '', '', '', itemsJson
      ];
      hojaPedidos.getRange(fila, 1, 1, valores.length).setValues([valores]);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    // ---- 6. Correos (fuera del candado; si fallan, el pedido ya quedó) ----
    var pedido = {
      numero: numero, cliente: cliente, lineas: lineas, total: total,
      comprobanteUrl: archivo.getUrl(),
      filaUrl: ss.getUrl() + '#gid=' + hojaPedidos.getSheetId() + '&range=A' + fila
    };
    var cfg = leerConfig_();
    try { correoAdmin_(pedido, cfg); } catch (x) { console.error('Correo admin', x); anotar_(hojaPedidos, fila, 'No se pudo enviar el correo de aviso: ' + x.message); }
    try { correoCliente_(pedido, cfg); } catch (x) { console.error('Correo cliente', x); anotar_(hojaPedidos, fila, 'No se pudo enviar la confirmación al cliente: ' + x.message); }

    return json_({ ok: true, pedido: numero, total: total, correo: cliente.correo });
  } catch (err) {
    console.error(err);
    // Si el pedido no se registró, no dejar el archivo huérfano
    if (archivo && /^pendiente_/.test(archivo.getName())) borrarArchivo_(archivo);
    return error_('error_interno', 'Algo salió mal al registrar tu pedido. No se cobró nada extra: intentá de nuevo o escribinos por WhatsApp.');
  }
}

// ===========================================================================
//  ACTIVADOR AL EDITAR "Pedidos" (instalable; lo crea configurarTienda)
// ===========================================================================

/**
 * - Estado → "Cancelado": devuelve el stock (una sola vez).
 * - Estado sale de "Cancelado": vuelve a descontar el stock.
 * - Estado → "Reservado": manda el correo "Pago verificado" (una sola vez),
 *   si en Config ENVIAR_CORREO_RESERVADO = TRUE.
 */
function alEditarPedidos(e) {
  if (!e || !e.range) return;
  var hoja = e.range.getSheet();
  if (hoja.getName() !== HOJA_PEDIDOS) return;

  var colIni = e.range.getColumn(), colFin = e.range.getLastColumn();
  if (COL.ESTADO < colIni || COL.ESTADO > colFin) return;

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var filaIni = Math.max(2, e.range.getRow());
    var filaFin = e.range.getLastRow();
    for (var f = filaIni; f <= filaFin; f++) procesarEstado_(hoja, f);
  } finally {
    lock.releaseLock();
  }
}

function procesarEstado_(hoja, fila) {
  var v = hoja.getRange(fila, 1, 1, ENCABEZADOS_PEDIDOS.length).getValues()[0];
  var numero = v[COL.PEDIDO - 1];
  if (!numero) return;
  var estado = String(v[COL.ESTADO - 1]);
  var devuelto = String(v[COL.STOCK_DEVUELTO - 1]) !== '';
  var items = [];
  try { items = JSON.parse(v[COL.ITEMS_JSON - 1] || '[]'); } catch (x) { items = []; }

  if (estado === 'Cancelado' && !devuelto) {
    ajustarStock_(items, +1);
    hoja.getRange(fila, COL.STOCK_DEVUELTO).setValue('Sí · ' + fechaCorta_(new Date()));
    anotar_(hoja, fila, 'Stock devuelto por cancelación.');
  } else if (estado !== 'Cancelado' && devuelto) {
    ajustarStock_(items, -1);
    hoja.getRange(fila, COL.STOCK_DEVUELTO).setValue('');
    anotar_(hoja, fila, 'Pedido reactivado: stock descontado de nuevo. Revise que no quede negativo.');
  }

  if (estado === 'Reservado' && String(v[COL.CORREO_VERIFICADO - 1]) === '') {
    var cfg = leerConfig_();
    if (esVerdadero_(cfg.ENVIAR_CORREO_RESERVADO)) {
      try {
        correoPagoVerificado_({
          numero: numero, nombre: v[COL.NOMBRE - 1], correo: v[COL.CORREO - 1],
          detalle: v[COL.DETALLE - 1], total: v[COL.TOTAL - 1]
        }, cfg);
        hoja.getRange(fila, COL.CORREO_VERIFICADO).setValue('Sí · ' + fechaCorta_(new Date()));
      } catch (x) {
        anotar_(hoja, fila, 'No se pudo enviar el correo de pago verificado: ' + x.message);
      }
    }
  }
}

function ajustarStock_(items, signo) {
  if (!items.length) return;
  var hojaProd = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_PRODUCTOS);
  var mapa = mapaProductos_(hojaProd);
  items.forEach(function (it) {
    var p = mapa.porId[it.id];
    if (!p) return;
    var celda = hojaProd.getRange(p.fila, mapa.colStock);
    celda.setValue(Number(celda.getValue()) + signo * Number(it.cantidad));
  });
}

// ===========================================================================
//  CORREOS
// ===========================================================================

function correoAdmin_(p, cfg) {
  var destino = String(cfg.CORREO_NOTIFICACION || Session.getEffectiveUser().getEmail());
  var filas = p.lineas.map(function (l) {
    return '<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">' + esc_(l.producto) +
      (l.variante && l.variante !== 'Única' ? ' <span style="color:#666">(' + esc_(l.variante) + ')</span>' : '') +
      '</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center">' + l.cantidad +
      '</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">' + colones_(l.precio * l.cantidad) + '</td></tr>';
  }).join('');
  var html =
    '<div style="font-family:Arial,sans-serif;max-width:600px;color:#1a1a1a">' +
    '<h2 style="color:' + AZUL + ';margin:0 0 4px">Nuevo pedido ' + p.numero + '</h2>' +
    '<p style="margin:0 0 16px;color:#555">Pendiente de verificar el SINPE Móvil.</p>' +
    '<table style="border-collapse:collapse;margin-bottom:16px">' +
    filaDato_('Nombre', esc_(p.cliente.nombre)) +
    filaDato_('Cédula', esc_(p.cliente.cedula)) +
    filaDato_('Teléfono', '<a href="https://wa.me/506' + p.cliente.telefono + '">' + formatoTel_(p.cliente.telefono) + '</a>') +
    filaDato_('Correo', '<a href="mailto:' + esc_(p.cliente.correo) + '">' + esc_(p.cliente.correo) + '</a>') +
    '</table>' +
    '<table style="border-collapse:collapse;width:100%;margin-bottom:8px"><tr style="background:' + AZUL + ';color:#fff">' +
    '<th style="padding:6px 8px;text-align:left">Producto</th><th style="padding:6px 8px">Cant.</th><th style="padding:6px 8px;text-align:right">Subtotal</th></tr>' +
    filas + '</table>' +
    '<p style="font-size:18px;text-align:right;margin:0 0 20px"><strong>Total: ' + colones_(p.total) + '</strong></p>' +
    '<p><a href="' + p.comprobanteUrl + '" style="display:inline-block;background:' + CELESTE + ';color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;margin:0 8px 8px 0">Ver comprobante en Drive</a>' +
    '<a href="' + p.filaUrl + '" style="display:inline-block;background:' + AZUL + ';color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Abrir pedido en el Sheet</a></p>' +
    '<p style="color:#666;font-size:13px">Cuando verifiqués el pago, cambiá el Estado a <b>Reservado</b>. Si lo cancelás, el stock se devuelve solo.</p>' +
    '</div>';
  MailApp.sendEmail({
    to: destino,
    subject: '🛒 Nuevo pedido ' + p.numero + ' · ' + colones_(p.total) + ' · ' + p.cliente.nombre,
    htmlBody: html,
    replyTo: p.cliente.correo,
    name: 'Tienda Escorpiones'
  });
}

function correoCliente_(p, cfg) {
  var resumen = p.lineas.map(function (l) {
    return '<tr><td style="padding:8px 0;border-bottom:1px solid #e6e9f2">' + l.cantidad + ' × ' + esc_(l.producto) +
      (l.variante && l.variante !== 'Única' ? ' <span style="color:#5b6478">(' + esc_(l.variante) + ')</span>' : '') +
      '</td><td style="padding:8px 0;border-bottom:1px solid #e6e9f2;text-align:right;white-space:nowrap">' + colones_(l.precio * l.cantidad) + '</td></tr>';
  }).join('');
  var cuerpo =
    '<p style="font-size:16px;margin:0 0 12px">¡Hola, ' + esc_(primerNombre_(p.cliente.nombre)) + '! 💛💙</p>' +
    '<p style="margin:0 0 16px">Recibimos tu pedido y tu comprobante de SINPE Móvil. <strong>Estamos verificando tu pago.</strong> ' +
    'Cuando lo confirmemos, tu pedido queda reservado y te avisamos por correo.</p>' +
    cajaNumero_(p.numero) +
    '<h3 style="color:' + AZUL + ';margin:24px 0 8px;font-size:16px">Resumen</h3>' +
    '<table style="width:100%;border-collapse:collapse;font-size:15px">' + resumen +
    '<tr><td style="padding:12px 0 0;font-weight:bold">Total</td><td style="padding:12px 0 0;text-align:right;font-weight:bold;font-size:18px;color:' + AZUL + '">' + colones_(p.total) + '</td></tr></table>' +
    bloqueRetiro_(cfg);
  MailApp.sendEmail({
    to: p.cliente.correo,
    subject: 'Recibimos tu pedido ' + p.numero + ' · Tienda Escorpiones de Belén',
    htmlBody: plantilla_('Recibimos tu pedido', cuerpo, cfg),
    replyTo: String(cfg.CORREO_NOTIFICACION || ''),
    name: 'Tienda Escorpiones de Belén'
  });
}

function correoPagoVerificado_(p, cfg) {
  if (!p.correo) return;
  var detalle = esc_(String(p.detalle || '')).replace(/\n/g, '<br>');
  var cuerpo =
    '<p style="font-size:16px;margin:0 0 12px">¡Hola, ' + esc_(primerNombre_(p.nombre)) + '! 🎉</p>' +
    '<p style="margin:0 0 16px"><strong>Pago verificado.</strong> Tu pedido ya está reservado y <strong>ya podés retirarlo</strong>.</p>' +
    cajaNumero_(p.numero) +
    '<p style="margin:16px 0 4px;color:#5b6478;font-size:14px">' + detalle + '</p>' +
    '<p style="margin:0;font-weight:bold;color:' + AZUL + '">Total: ' + colones_(Number(p.total)) + '</p>' +
    bloqueRetiro_(cfg);
  MailApp.sendEmail({
    to: p.correo,
    subject: '✅ Pago verificado · Pedido ' + p.numero + ' listo para retirar',
    htmlBody: plantilla_('¡Ya podés retirar!', cuerpo, cfg),
    replyTo: String(cfg.CORREO_NOTIFICACION || ''),
    name: 'Tienda Escorpiones de Belén'
  });
}

function plantilla_(titulo, cuerpo, cfg) {
  var escudo = String(cfg.URL_TIENDA || '').replace(/\/?$/, '/') + 'img/marca/escudo-amarillo.png';
  var wa = String(cfg.WHATSAPP || '').replace(/\D/g, '');
  return '<!DOCTYPE html><html><body style="margin:0;background:#eef2f9;font-family:Arial,Helvetica,sans-serif;color:#1a1f36">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f9;padding:24px 12px"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden">' +
    '<tr><td style="background:' + AZUL + ';padding:24px;text-align:center">' +
    (cfg.URL_TIENDA ? '<img src="' + escudo + '" alt="Escorpiones de Belén" width="64" style="display:block;margin:0 auto 10px;height:auto">' : '') +
    '<div style="color:' + AMARILLO + ';font-size:12px;letter-spacing:2px;font-weight:bold;text-transform:uppercase">Tienda oficial · Escorpiones de Belén</div>' +
    '<div style="color:#ffffff;font-size:22px;font-weight:bold;margin-top:6px">' + esc_(titulo) + '</div></td></tr>' +
    '<tr><td style="height:6px;background:' + CELESTE + '"></td></tr>' +
    '<tr><td style="padding:24px">' + cuerpo + '</td></tr>' +
    '<tr><td style="background:#f6f8fc;padding:16px 24px;font-size:13px;color:#5b6478;text-align:center">' +
    (wa ? '¿Dudas? Escribinos por <a href="https://wa.me/506' + wa + '" style="color:' + AZUL + ';font-weight:bold">WhatsApp ' + formatoTel_(wa) + '</a><br>' : '') +
    'Escorpiones S.A.D. · Belén, Heredia, Costa Rica</td></tr>' +
    '</table></td></tr></table></body></html>';
}

function cajaNumero_(numero) {
  return '<div style="background:' + AMARILLO + ';border-radius:10px;padding:14px;text-align:center">' +
    '<div style="font-size:12px;color:' + AZUL + ';text-transform:uppercase;letter-spacing:1px">Número de pedido</div>' +
    '<div style="font-size:28px;font-weight:bold;color:' + AZUL + ';letter-spacing:1px">' + esc_(numero) + '</div></div>';
}

function bloqueRetiro_(cfg) {
  return '<div style="margin-top:24px;border-left:4px solid ' + CELESTE + ';background:#f0f8fd;padding:14px 16px;border-radius:6px">' +
    '<div style="font-weight:bold;color:' + AZUL + ';margin-bottom:6px">📍 Retiro: ' + esc_(cfg.RETIRO_LUGAR || 'Polideportivo de Belén') + '</div>' +
    (cfg.RETIRO_HORARIO ? '<div style="margin-bottom:6px">🕒 ' + esc_(cfg.RETIRO_HORARIO) + '</div>' : '') +
    (cfg.RETIRO_INDICACIONES ? '<div style="margin-bottom:6px">' + esc_(cfg.RETIRO_INDICACIONES) + '</div>' : '') +
    '<div><strong>Presentá tu cédula y tu número de pedido.</strong></div></div>';
}

function filaDato_(k, v) {
  return '<tr><td style="padding:3px 12px 3px 0;color:#666">' + k + '</td><td style="padding:3px 0"><strong>' + v + '</strong></td></tr>';
}

// ===========================================================================
//  CONFIGURACIÓN INICIAL
// ===========================================================================

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Tienda')
    .addItem('1. Configurar tienda (primera vez)', 'configurarTienda')
    .addItem('2. Enviar correo de prueba', 'probarCorreo')
    .addSeparator()
    .addItem('Reinstalar activador de Estado', 'instalarActivador')
    .addToUi();
}

/** Crea todo lo necesario. Se puede correr de nuevo sin borrar datos. */
function configurarTienda() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetLocale('es_CR');
  ss.setSpreadsheetTimeZone('America/Costa_Rica');

  // ---- Config ----
  var hc = obtenerHoja_(ss, HOJA_CONFIG);
  if (hc.getLastRow() === 0) {
    var cfg = [
      ['Clave', 'Valor', '¿Qué es?'],
      ['SINPE_NUMERO', '8603-8395', 'Número de SINPE Móvil al que el cliente transfiere.'],
      ['SINPE_TITULAR', 'Escorpiones', 'Nombre que le aparece al cliente al hacer el SINPE.'],
      ['CORREO_NOTIFICACION', 'antonio@scorpionacademy.org', 'Correo que recibe el aviso de cada pedido nuevo.'],
      ['UMBRAL_POCAS_UNIDADES', 5, 'Con este stock o menos se muestra "¡Quedan pocas unidades!".'],
      ['RETIRO_LUGAR', 'Polideportivo de Belén', 'Lugar de retiro.'],
      ['RETIRO_HORARIO', 'Coordinamos el día y la hora por WhatsApp.', 'Horario de retiro (se muestra en la tienda y en los correos). EDITAR.'],
      ['RETIRO_INDICACIONES', 'Te avisamos por correo cuando tu pago esté verificado.', 'Indicaciones extra para el retiro.'],
      ['WHATSAPP', '8365-5378', 'WhatsApp para consultas (botón de la tienda).'],
      ['WHATSAPP_NOMBRE', 'Antonio Rodríguez', 'Nombre del contacto de WhatsApp.'],
      ['ENVIAR_CORREO_RESERVADO', true, 'Marcado = al pasar un pedido a "Reservado" se le avisa al cliente que ya puede retirar.'],
      ['URL_TIENDA', 'https://escorpionescomercial.github.io/tienda/', 'Dirección pública de la tienda (para el escudo en los correos).']
    ];
    // Texto plano para que Sheets no convierta los teléfonos en fechas o números
    hc.getRange(1, 1, cfg.length, 3).setNumberFormat('@');
    hc.getRange(1, 1, cfg.length, 3).setValues(cfg);
    hc.getRange('B5').setNumberFormat('0').setValue(5);
    hc.getRange('B11').setNumberFormat('General').insertCheckboxes().setValue(true);
    estiloEncabezado_(hc, 3);
    hc.setColumnWidth(1, 220); hc.setColumnWidth(2, 340); hc.setColumnWidth(3, 460);
    hc.getRange('A2:A').setFontWeight('bold').setFontColor(AZUL);
    hc.getRange('C2:C').setFontColor('#666666').setWrap(true);
  }

  // ---- Productos ----
  var hp = obtenerHoja_(ss, HOJA_PRODUCTOS);
  if (hp.getLastRow() === 0) {
    var g = 'Gorras';
    var d = 'img/productos/';
    var prods = [
      ENCABEZADOS_PRODUCTOS,
      ['gorra-blanca', 'Gorra blanca · escudo amarillo', g, 'Única', 20000, 11, d + 'gorra-blanca.webp', true, 'Blanca con visera azul y cordón.'],
      ['gorra-negra', 'Gorra negra deportiva · escudo amarillo', g, 'Única', 20000, 10, d + 'gorra-negra.webp', true, 'Negra / gris oxford, perforada.'],
      ['gorra-blanca-total', 'Gorra toda blanca · escudo azul', g, 'Única', 20000, 12, d + 'gorra-blanca-total.webp', true, 'Blanca, cordón rojo y azul.'],
      ['gorra-crema', 'Gorra crema · escudo azul', g, 'Única', 20000, 10, d + 'gorra-crema.webp', true, 'Crema con visera azul.'],
      ['gorra-azul', 'Gorra azul · escudo amarillo', g, 'Única', 20000, 11, d + 'gorra-azul.webp', true, 'Azul acero, Flexfit talla S/M.'],
      ['gorra-negra-lona', 'Gorra negra de lona · escudo amarillo', g, 'Única', 20000, 11, d + 'gorra-negra-lona.webp', true, 'Negra, tela de algodón.'],
      ['gorra-trucker', 'Gorra trucker · escudo azul', g, 'Única', 20000, 12, d + 'gorra-trucker.webp', true, 'Azul con malla crema, snapback.'],
      ['gorra-negra-escudo-azul', 'Gorra negra deportiva · escudo azul', g, 'Única', 20000, 12, d + 'gorra-negra-escudo-azul.webp', true, 'Negra, perforada.']
    ];
    hp.getRange(1, 1, prods.length, prods[0].length).setValues(prods);
    estiloEncabezado_(hp, ENCABEZADOS_PRODUCTOS.length);
    hp.getRange('E2:E').setNumberFormat('"₡"#,##0');
    hp.getRange('F2:F').setNumberFormat('0');
    hp.getRange('H2:H').insertCheckboxes();
    hp.getRange('H2:H' + prods.length).setValue(true);
    hp.setColumnWidth(1, 190); hp.setColumnWidth(2, 300); hp.setColumnWidth(3, 110);
    hp.setColumnWidth(4, 110); hp.setColumnWidth(7, 280); hp.setColumnWidth(9, 280);
    // Stock bajo en amarillo, agotado en rojo
    var rStock = hp.getRange('F2:F');
    hp.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND(F2<>"",F2<=0)').setBackground('#f8d7da').setRanges([rStock]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND(F2<>"",F2<=INDIRECT("Config!B5"))').setBackground('#fff3b0').setRanges([rStock]).build()
    ]);
    hp.getRange('E2:F').setDataValidation(SpreadsheetApp.newDataValidation().requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(true).setHelpText('Número mayor o igual a 0').build());
  }

  // ---- Pedidos ----
  var hped = obtenerHoja_(ss, HOJA_PEDIDOS);
  if (hped.getLastRow() === 0) {
    hped.getRange(1, 1, 1, ENCABEZADOS_PEDIDOS.length).setValues([ENCABEZADOS_PEDIDOS]);
    estiloEncabezado_(hped, ENCABEZADOS_PEDIDOS.length);
    hped.getRange('B2:B').setNumberFormat('dd/mm/yyyy hh:mm');
    hped.getRange('D2:E').setNumberFormat('@');
    hped.getRange('H2:H').setNumberFormat('"₡"#,##0');
    hped.getRange('G2:G').setWrap(true);
    hped.getRange('J2:J').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(ESTADOS, true).setAllowInvalid(false).build());
    var rEstado = hped.getRange('J2:J');
    hped.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Pendiente de verificar').setBackground('#fff3b0').setRanges([rEstado]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Reservado').setBackground('#cfeefd').setRanges([rEstado]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Entregado').setBackground('#d4edda').setRanges([rEstado]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Cancelado').setBackground('#f8d7da').setRanges([rEstado]).build()
    ]);
    hped.setColumnWidth(COL.PEDIDO, 100); hped.setColumnWidth(COL.FECHA, 130); hped.setColumnWidth(COL.NOMBRE, 200);
    hped.setColumnWidth(COL.CORREO, 200); hped.setColumnWidth(COL.DETALLE, 340); hped.setColumnWidth(COL.COMPROBANTE, 160);
    hped.setColumnWidth(COL.ESTADO, 170); hped.setColumnWidth(COL.NOTAS, 260);
    hped.hideColumns(COL.ITEMS_JSON);
    // Proteger columnas internas con advertencia
    hped.getRange(1, COL.CORREO_VERIFICADO, hped.getMaxRows(), 3).protect()
      .setDescription('Columnas internas de la tienda').setWarningOnly(true);
  }

  // Orden de pestañas
  ss.setActiveSheet(hped); ss.moveActiveSheet(1);
  ss.setActiveSheet(hp); ss.moveActiveSheet(2);
  ss.setActiveSheet(hc); ss.moveActiveSheet(3);
  var sobrante = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1') || ss.getSheetByName('Hoja1');
  if (sobrante && ss.getSheets().length > 3 && sobrante.getLastRow() === 0) ss.deleteSheet(sobrante);

  carpetaComprobantes_();
  instalarActivador();

  try {
    SpreadsheetApp.getUi().alert('✅ Tienda configurada',
      'Se crearon las hojas Pedidos, Productos y Config, la carpeta de Drive "' + CARPETA_PRINCIPAL + ' / ' + CARPETA_COMPROBANTES +
      '" y el activador de Estado.\n\nSiguiente paso: Implementar > Nueva implementación (ver GUIA.md).', SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (x) { /* ejecutado desde el editor */ }
}

function instalarActivador() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'alEditarPedidos') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('alEditarPedidos').forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create();
}

function probarCorreo() {
  var cfg = leerConfig_();
  var destino = String(cfg.CORREO_NOTIFICACION || Session.getEffectiveUser().getEmail());
  correoCliente_({
    numero: 'ESC-PRUEBA',
    cliente: { nombre: 'Cliente de Prueba', correo: destino },
    lineas: [{ producto: 'Gorra de ejemplo', variante: 'Única', precio: 20000, cantidad: 1 }],
    total: 20000
  }, cfg);
  try { SpreadsheetApp.getUi().alert('Correo de prueba enviado a ' + destino); } catch (x) { }
}

// ===========================================================================
//  UTILIDADES
// ===========================================================================

function leerConfig_() {
  var h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_CONFIG);
  var out = {};
  if (!h || h.getLastRow() < 2) return out;
  h.getRange(2, 1, h.getLastRow() - 1, 2).getValues().forEach(function (r) {
    if (r[0]) out[String(r[0]).trim()] = r[1];
  });
  return out;
}

/** Lee "Productos" por NOMBRE de encabezado (se pueden reordenar columnas). */
function mapaProductos_(hoja) {
  var datos = hoja.getDataRange().getValues();
  var enc = datos[0].map(function (h) { return normalizar_(h); });
  function col(nombre) { return enc.indexOf(normalizar_(nombre)); }
  var c = {
    id: col('ID'), producto: col('Producto'), categoria: col('Categoría'), variante: col('Variante'),
    precio: col('Precio'), stock: col('Stock'), imagen: col('Imagen_URL'), activo: col('Activo'), descripcion: col('Descripción')
  };
  if (c.id < 0 || c.stock < 0 || c.precio < 0) throw new Error('Faltan columnas ID, Precio o Stock en la hoja Productos.');
  var lista = [], porId = {};
  for (var i = 1; i < datos.length; i++) {
    var r = datos[i];
    var id = String(r[c.id] || '').trim();
    if (!id) continue;
    var p = {
      fila: i + 1,
      id: id,
      producto: String(c.producto >= 0 ? r[c.producto] : '').trim(),
      categoria: String(c.categoria >= 0 ? r[c.categoria] : '').trim(),
      variante: String(c.variante >= 0 ? r[c.variante] : '').trim(),
      precio: Number(r[c.precio]) || 0,
      stock: Number(r[c.stock]) || 0,
      imagen: String(c.imagen >= 0 ? r[c.imagen] : '').trim(),
      activo: c.activo < 0 ? true : esVerdadero_(r[c.activo]),
      descripcion: String(c.descripcion >= 0 ? r[c.descripcion] : '').trim()
    };
    p.imagen = urlImagen_(p.imagen);
    lista.push(p);
    porId[id] = p;
  }
  return { lista: lista, porId: porId, colStock: c.stock + 1 };
}

function leerProductos_() {
  return mapaProductos_(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_PRODUCTOS)).lista;
}

/** Convierte enlaces "compartir" de Google Drive en enlaces de imagen directos. */
function urlImagen_(u) {
  var m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
  return m ? 'https://lh3.googleusercontent.com/d/' + m[1] + '=w800' : u;
}

function carpetaComprobantes_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CARPETA_COMPROBANTES_ID');
  if (id) {
    try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (x) { }
  }
  var raiz = obtenerCarpeta_(DriveApp.getRootFolder(), CARPETA_PRINCIPAL);
  var carpeta = obtenerCarpeta_(raiz, CARPETA_COMPROBANTES);
  props.setProperty('CARPETA_COMPROBANTES_ID', carpeta.getId());
  return carpeta;
}

function obtenerCarpeta_(padre, nombre) {
  var it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

function obtenerHoja_(ss, nombre) {
  return ss.getSheetByName(nombre) || ss.insertSheet(nombre);
}

function estiloEncabezado_(hoja, n) {
  hoja.getRange(1, 1, 1, n).setBackground(AZUL).setFontColor('#ffffff').setFontWeight('bold');
  hoja.setFrozenRows(1);
}

function normalizarCedula_(v) {
  var d = String(v || '').replace(/\D/g, '');
  if (d.length === 10 && d.charAt(0) === '0') d = d.slice(1); // 01-1234-0567
  if (/^[1-9]\d{8}$/.test(d)) return d;      // Cédula nacional: 9 dígitos
  if (/^\d{11,12}$/.test(d)) return d;       // DIMEX: 11 o 12 dígitos
  return '';
}

function normalizarTelefono_(v) {
  var d = String(v || '').replace(/\D/g, '');
  if (d.length === 11 && d.indexOf('506') === 0) d = d.slice(3);
  return /^[245678]\d{7}$/.test(d) ? d : '';
}

function limpiarTexto_(v, max) {
  return String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function nombreArchivo_(nombre) {
  return String(nombre).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '').trim().replace(/\s+/g, '') .slice(0, 40) || 'Cliente';
}

function primerNombre_(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }

function nombreLinea_(p) { return p.producto + (p.variante && p.variante !== 'Única' ? ' (' + p.variante + ')' : ''); }

function normalizar_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function esVerdadero_(v) {
  return v === true || /^(true|verdadero|si|sí|1|x)$/i.test(String(v).trim());
}

function colones_(n) {
  return '₡' + Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatoTel_(t) {
  var d = String(t).replace(/\D/g, '');
  return d.length === 8 ? d.slice(0, 4) + '-' + d.slice(4) : d;
}

function fechaCorta_(d) {
  return Utilities.formatDate(d, 'America/Costa_Rica', 'dd/MM/yyyy HH:mm');
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function anotar_(hoja, fila, texto) {
  var celda = hoja.getRange(fila, COL.NOTAS);
  var previo = String(celda.getValue() || '');
  celda.setValue((previo ? previo + '\n' : '') + '[' + fechaCorta_(new Date()) + '] ' + texto);
}

function borrarArchivo_(f) {
  try { f.setTrashed(true); } catch (x) { }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function error_(codigo, mensaje) {
  return json_({ ok: false, error: codigo, mensaje: mensaje });
}
