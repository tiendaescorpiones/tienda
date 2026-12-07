/* =========================================================================
   Tienda Escorpiones FC · lógica del frontend (JS sin frameworks)
   =========================================================================

   ▶ ÚNICA CONFIGURACIÓN DEL FRONTEND:
     Pegue entre las comillas la URL del Web App de Apps Script
     (termina en /exec). Si se deja vacía, la tienda funciona en
     "modo demostración" con datos de ejemplo y NO registra pedidos.

     Todo lo demás (productos, precios, stock, número SINPE, titular,
     correo, umbral de pocas unidades, retiro, WhatsApp) se edita en el
     Google Sheet, no aquí.
   ========================================================================= */
const API_URL = 'https://script.google.com/macros/s/AKfycbzsk8_1tIG4aib2FHcGfS_dHIDX3EGxCtHSg9nGBQmP3eZfp1nM099pTKLpdpemIkqTZA/exec';

/* ------------------------------------------------------------------------ */

const CLAVE_CARRITO = 'escorpiones_carrito_v1';
const MAX_ARCHIVO = 5 * 1024 * 1024;      // 5 MB
const MAX_ANCHO_IMAGEN = 1600;            // px
const IMAGEN_RESPALDO = 'img/marca/escudo-azul.png';

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

const estado = {
  config: {},
  productos: [],
  variantes: {},        // id → { producto, v }
  seleccion: {},        // índice de producto → id de variante elegida
  categoria: 'Todas',
  carrito: leerCarrito(),
  comprobante: null,    // { blob, tipo, nombre, previewUrl }
  enviando: false,
  modoDemo: !API_URL
};

/* ============================ Utilidades ============================ */

function colones(n) {
  return '₡' + Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function formatoTel(t) {
  const d = String(t || '').replace(/\D/g, '');
  return d.length === 8 ? d.slice(0, 4) + '-' + d.slice(4) : d;
}
function esUnica(v) { return !v || /^única$|^unica$|^$/i.test(String(v).trim()); }
function nombreConVariante(producto, v) { return producto.nombre + (esUnica(v.variante) ? '' : ' (' + v.variante + ')'); }

let avisoTimer;
function aviso(texto, ms = 2600) {
  const el = $('[data-aviso]');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { el.hidden = true; }, ms);
}

async function fetchConTiempo(url, opciones = {}, ms = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opciones, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/* ============================ Carrito (localStorage) ============================ */

function leerCarrito() {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_CARRITO) || '[]');
    return Array.isArray(c) ? c.filter(i => i && i.id && i.cantidad > 0) : [];
  } catch { return []; }
}
function guardarCarrito() {
  try { localStorage.setItem(CLAVE_CARRITO, JSON.stringify(estado.carrito)); } catch { /* modo privado */ }
}
function cantidadEnCarrito(id) {
  const l = estado.carrito.find(i => i.id === id);
  return l ? l.cantidad : 0;
}
function lineasCarrito() {
  return estado.carrito
    .map(i => ({ ...i, info: estado.variantes[i.id] }))
    .filter(i => i.info);
}
function totalCarrito() {
  return lineasCarrito().reduce((s, l) => s + l.info.v.precio * l.cantidad, 0);
}
function unidadesCarrito() {
  return lineasCarrito().reduce((s, l) => s + l.cantidad, 0);
}

/** Quita lo que ya no existe y ajusta cantidades al disponible. Devuelve avisos. */
function conciliarCarrito() {
  const avisos = [];
  estado.carrito = estado.carrito.filter(i => {
    const info = estado.variantes[i.id];
    if (!info) { avisos.push('Un producto de tu carrito ya no está disponible y lo quitamos.'); return false; }
    if (info.v.max <= 0) { avisos.push(nombreConVariante(info.producto, info.v) + ' se agotó y lo quitamos del carrito.'); return false; }
    if (i.cantidad > info.v.max) {
      i.cantidad = info.v.max;
      avisos.push('Ajustamos la cantidad de ' + nombreConVariante(info.producto, info.v) + ' a lo disponible.');
    }
    return true;
  });
  guardarCarrito();
  return avisos;
}

function agregar(id) {
  const info = estado.variantes[id];
  if (!info || info.v.estado === 'agotado') return false;
  const actual = cantidadEnCarrito(id);
  if (actual + 1 > info.v.max) {
    aviso('No hay más unidades disponibles de este producto.');
    return false;
  }
  const linea = estado.carrito.find(i => i.id === id);
  if (linea) linea.cantidad++; else estado.carrito.push({ id, cantidad: 1 });
  guardarCarrito();
  pintarCarrito();
  const cont = $('[data-contador]');
  cont.classList.remove('pulso'); void cont.offsetWidth; cont.classList.add('pulso');
  return true;
}

function cambiarCantidad(id, delta) {
  const linea = estado.carrito.find(i => i.id === id);
  const info = estado.variantes[id];
  if (!linea || !info) return;
  const nueva = linea.cantidad + delta;
  if (nueva > info.v.max) { aviso('No hay más unidades disponibles de este producto.'); return; }
  if (nueva <= 0) return quitar(id);
  linea.cantidad = nueva;
  guardarCarrito();
  pintarCarrito();
}

function quitar(id) {
  estado.carrito = estado.carrito.filter(i => i.id !== id);
  guardarCarrito();
  pintarCarrito();
}

/* ============================ Catálogo ============================ */

async function cargarCatalogo({ silencioso = false } = {}) {
  const grid = $('[data-grid]');
  if (!silencioso) grid.innerHTML = '<div class="cargando"><span class="spinner"></span>Cargando productos…</div>';
  try {
    let datos;
    if (estado.modoDemo) {
      datos = DEMO;
    } else {
      const r = await fetchConTiempo(API_URL + (API_URL.includes('?') ? '&' : '?') + 't=' + Date.now(), {}, 25000);
      datos = await r.json();
    }
    if (!datos || !datos.ok) throw new Error((datos && datos.mensaje) || 'Respuesta inválida');
    aplicarCatalogo(datos);
    return true;
  } catch (err) {
    console.error(err);
    if (!silencioso) {
      grid.innerHTML = `<div class="error-carga"><strong>No pudimos cargar la tienda</strong>
        Revisá tu conexión a internet e intentá de nuevo.<br><br>
        <button type="button" class="btn btn-pri" data-reintentar>Reintentar</button></div>`;
    }
    return false;
  }
}

function aplicarCatalogo(datos) {
  estado.config = datos.config || {};
  estado.productos = datos.productos || [];
  estado.variantes = {};
  estado.productos.forEach((p, i) => {
    p.variantes.forEach(v => { estado.variantes[v.id] = { producto: p, v, indice: i }; });
    const elegida = estado.seleccion[i];
    if (!elegida || !p.variantes.some(v => v.id === elegida)) {
      const disponible = p.variantes.find(v => v.estado !== 'agotado');
      estado.seleccion[i] = (disponible || p.variantes[0]).id;
    }
  });
  const avisos = conciliarCarrito();
  if (avisos.length) aviso(avisos[0], 4500);
  pintarConfig();
  pintarFiltros();
  pintarCatalogo();
  pintarCarrito();
}

function pintarConfig() {
  const c = estado.config;
  $$('[data-cfg]').forEach(el => {
    const k = el.dataset.cfg;
    let v = c[k];
    if (k === 'sinpeNumero' || k === 'whatsapp') v = formatoTel(v);
    if (v) el.textContent = v;
  });
  const wa = String(c.whatsapp || '').replace(/\D/g, '');
  if (wa.length === 8) {
    $('[data-whatsapp]').href = 'https://wa.me/506' + wa + '?text=' + encodeURIComponent('¡Hola! Tengo una consulta sobre mi pedido de la tienda de Escorpiones. Mi número de pedido es: ');
  }
  $('[data-demo]').hidden = !estado.modoDemo;
}

function pintarFiltros() {
  const cats = ['Todas', ...new Set(estado.productos.map(p => p.categoria))];
  const nav = $('[data-filtros]');
  nav.hidden = cats.length <= 2;
  if (!cats.includes(estado.categoria)) estado.categoria = 'Todas';
  nav.innerHTML = cats.map(c =>
    `<button type="button" class="chip" data-categoria="${esc(c)}" aria-pressed="${c === estado.categoria}">${esc(c)}</button>`).join('');
}

function pintarCatalogo() {
  const grid = $('[data-grid]');
  const lista = estado.productos
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => estado.categoria === 'Todas' || p.categoria === estado.categoria);
  if (!lista.length) {
    grid.innerHTML = '<div class="vacio">Pronto vamos a tener productos aquí. ¡Volvé pronto!</div>';
    return;
  }
  grid.innerHTML = lista.map(({ p, i }) => tarjetaProducto(p, i)).join('');
}

function tarjetaProducto(p, i) {
  const v = estado.variantes[estado.seleccion[i]].v;
  const mostrarVariantes = p.variantes.length > 1 || !esUnica(p.variantes[0].variante);
  const etiqueta = v.estado === 'agotado' ? '<span class="etiqueta agotado">Agotado</span>'
    : v.estado === 'pocas' ? '<span class="etiqueta pocas">¡Quedan pocas unidades!</span>' : '';
  const botones = mostrarVariantes ? `<div class="variantes" role="group" aria-label="Variante">${p.variantes.map(x =>
    `<button type="button" class="variante${x.estado === 'agotado' ? ' sin-stock' : ''}" data-variante="${esc(x.id)}" data-producto="${i}" aria-pressed="${x.id === v.id}"${x.estado === 'agotado' ? ' title="Agotado"' : ''}>${esc(x.variante)}</button>`).join('')}</div>` : '';
  return `<article class="producto" data-tarjeta="${i}">
    <div class="producto-foto">${etiqueta}
      <img src="${esc(v.imagen || IMAGEN_RESPALDO)}" alt="${esc(p.nombre)}" loading="lazy" width="600" height="600" onerror="this.onerror=null;this.src='${IMAGEN_RESPALDO}'">
    </div>
    <div class="producto-info">
      <h3 class="producto-nombre">${esc(p.nombre)}</h3>
      ${p.descripcion ? `<p class="producto-desc">${esc(p.descripcion)}</p>` : ''}
      <div class="producto-precio">${colones(v.precio)}</div>
      ${botones}
      <button type="button" class="btn btn-pri" data-agregar="${esc(v.id)}" ${v.estado === 'agotado' ? 'disabled' : ''}>
        ${v.estado === 'agotado' ? 'Agotado' : 'Agregar al carrito'}
      </button>
    </div>
  </article>`;
}

function repintarTarjeta(i) {
  const vieja = $(`[data-tarjeta="${i}"]`);
  if (!vieja) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = tarjetaProducto(estado.productos[i], i);
  vieja.replaceWith(tmp.firstElementChild);
}

/* ============================ Panel del carrito ============================ */

function pintarCarrito() {
  const lineas = lineasCarrito();
  const total = totalCarrito();
  const unidades = unidadesCarrito();

  const cont = $('[data-contador]');
  cont.textContent = unidades;
  cont.hidden = unidades === 0;
  $$('[data-total]').forEach(el => { el.textContent = colones(total); });
  $('[data-barra-cant]').textContent = unidades === 1 ? '1 artículo' : unidades + ' artículos';
  $('[data-ir-pagar]').disabled = unidades === 0;

  const enCatalogo = !$('[data-vista="catalogo"]').hidden;
  $('[data-barra-total]').hidden = unidades === 0 || !enCatalogo || panelAbierto();

  const items = $('[data-items]');
  if (!lineas.length) {
    items.innerHTML = '<div class="carrito-vacio">Tu carrito está vacío.<br>¡Agregá algo del Escorpión! 🦂</div>';
  } else {
    items.innerHTML = lineas.map(l => {
      const { producto, v } = l.info;
      const enMax = l.cantidad >= v.max;
      return `<div class="item">
        <img src="${esc(v.imagen || IMAGEN_RESPALDO)}" alt="" onerror="this.onerror=null;this.src='${IMAGEN_RESPALDO}'">
        <div><div class="item-nombre">${esc(producto.nombre)}</div>
          ${esUnica(v.variante) ? '' : `<div class="item-var">${esc(v.variante)}</div>`}
          <div class="item-var">${colones(v.precio)} c/u</div></div>
        <div class="item-precio">${colones(v.precio * l.cantidad)}</div>
        <div class="item-acciones">
          <div class="cantidad">
            <button type="button" data-menos="${esc(l.id)}" aria-label="Quitar uno">−</button>
            <span aria-live="polite">${l.cantidad}</span>
            <button type="button" data-mas="${esc(l.id)}" aria-label="Agregar uno" ${enMax ? 'disabled' : ''}>+</button>
          </div>
          <button type="button" class="quitar" data-quitar="${esc(l.id)}">Eliminar</button>
        </div>
        ${enMax && v.estado !== 'disponible' ? '<div class="item-aviso">Tenés en el carrito todas las unidades disponibles.</div>' : ''}
      </div>`;
    }).join('');
  }
  if (!$('[data-vista="pagar"]').hidden) pintarResumen();
}

function panelAbierto() { return $('[data-panel]').classList.contains('abierto'); }
function abrirCarrito() {
  $('[data-velo]').hidden = false;
  const p = $('[data-panel]');
  p.classList.add('abierto');
  p.setAttribute('aria-hidden', 'false');
  $('[data-barra-total]').hidden = true;
  setTimeout(() => $('[data-cerrar-carrito]').focus(), 50);
}
function cerrarCarrito() {
  $('[data-velo]').hidden = true;
  const p = $('[data-panel]');
  p.classList.remove('abierto');
  p.setAttribute('aria-hidden', 'true');
  pintarCarrito();
}

/* ============================ Navegación ============================ */

function mostrarVista(nombre) {
  if (nombre === 'pagar' && !unidadesCarrito()) nombre = 'catalogo';
  if (nombre === 'listo' && !$('[data-numero]').dataset.ok) nombre = 'catalogo';
  $$('[data-vista]').forEach(v => { v.hidden = v.dataset.vista !== nombre; });
  if (nombre === 'pagar') {
    pintarResumen();
    // Refrescar stock en segundo plano para avisar antes de pagar
    if (!estado.modoDemo) cargarCatalogo({ silencioso: true });
  }
  pintarCarrito();
  window.scrollTo(0, 0);
}

function ir(nombre) {
  cerrarCarrito();
  const hash = nombre === 'catalogo' ? '' : '#' + nombre;
  if (location.hash !== hash) {
    history.pushState(null, '', hash || location.pathname + location.search);
  }
  mostrarVista(nombre);
}

window.addEventListener('popstate', () => mostrarVista(location.hash.slice(1) || 'catalogo'));

/* ============================ Checkout ============================ */

function pintarResumen() {
  const lineas = lineasCarrito();
  $('[data-resumen]').innerHTML = lineas.map(l =>
    `<div class="resumen-linea"><span>${l.cantidad} × ${esc(nombreConVariante(l.info.producto, l.info.v))}</span><span>${colones(l.info.v.precio * l.cantidad)}</span></div>`
  ).join('') + `<div class="resumen-total"><span>Total</span><span>${colones(totalCarrito())}</span></div>`;
  $('[data-total-pago]').textContent = colones(totalCarrito());
}

function normalizarCedula(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 10 && d[0] === '0') d = d.slice(1);
  if (/^[1-9]\d{8}$/.test(d)) return d;   // nacional
  if (/^\d{11,12}$/.test(d)) return d;    // DIMEX
  return '';
}
function normalizarTelefono(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('506')) d = d.slice(3);
  return /^[245678]\d{7}$/.test(d) ? d : '';
}

const VALIDADORES = {
  nombre: v => {
    const t = v.trim().replace(/\s+/g, ' ');
    if (!t) return 'Escribí tu nombre completo.';
    if (t.length < 5 || !t.includes(' ')) return 'Escribí nombre y apellidos.';
    return '';
  },
  cedula: v => {
    if (!v.trim()) return 'La cédula es obligatoria.';
    return normalizarCedula(v) ? '' : 'Usá 9 dígitos (cédula, ej. 1-1234-0567) o 11–12 dígitos (DIMEX).';
  },
  telefono: v => {
    if (!v.trim()) return 'El teléfono es obligatorio.';
    return normalizarTelefono(v) ? '' : 'Escribí un teléfono de 8 dígitos.';
  },
  correo: v => {
    if (!v.trim()) return 'El correo es obligatorio (ahí te llega la confirmación).';
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Revisá el correo, parece incompleto.';
  }
};

function validarCampo(input) {
  const fn = VALIDADORES[input.name];
  if (!fn) return true;
  const msg = fn(input.value);
  const campo = input.closest('.campo');
  campo.classList.toggle('invalido', !!msg);
  $('.error-campo', campo).textContent = msg;
  return !msg;
}

/* ----- Comprobante: validar, comprimir y vista previa ----- */

function tipoArchivo(file) {
  const t = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (t === 'image/jpeg' || t === 'image/jpg' || ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (t === 'image/png' || ext === 'png') return 'image/png';
  if (t === 'image/heic' || t === 'image/heif' || ext === 'heic' || ext === 'heif') return 'image/heic';
  if (t === 'application/pdf' || ext === 'pdf') return 'application/pdf';
  if (t === 'image/webp' || ext === 'webp') return 'image/webp'; // se convierte a JPG
  return '';
}

function cargarImagen(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

async function comprimirImagen(file) {
  const img = await cargarImagen(file);   // falla con HEIC en Chrome/Android
  const escala = Math.min(1, MAX_ANCHO_IMAGEN / img.naturalWidth);
  const w = Math.round(img.naturalWidth * escala);
  const h = Math.round(img.naturalHeight * escala);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
  if (!blob) throw new Error('No se pudo comprimir');
  return blob;
}

async function alElegirArchivo(input) {
  const file = input.files && input.files[0];
  const zona = $('[data-zona-subir]');
  const err = $('[data-error-archivo]');
  limpiarComprobante();
  err.textContent = '';
  zona.classList.remove('invalido');
  if (!file) return;

  const tipo = tipoArchivo(file);
  if (!tipo) {
    return errorArchivo('Ese tipo de archivo no sirve. Adjuntá una imagen (JPG, PNG, HEIC) o un PDF.');
  }

  $('.subir-texto strong', zona).textContent = 'Procesando…';
  let blob = file, tipoFinal = tipo, preview = null;

  if (tipo.startsWith('image/')) {
    try {
      const comprimida = await comprimirImagen(file);
      if (comprimida.size < file.size || tipo === 'image/heic' || tipo === 'image/webp') {
        blob = comprimida; tipoFinal = 'image/jpeg';
      }
      preview = URL.createObjectURL(blob);
    } catch (e) {
      // HEIC que el navegador no puede abrir: se envía tal cual
      if (tipo === 'image/webp') return errorArchivo('No pudimos leer esa imagen. Probá con una captura de pantalla en JPG o PNG.');
      blob = file; tipoFinal = tipo;
    }
  }

  if (blob.size > MAX_ARCHIVO) {
    return errorArchivo(tipoFinal === 'application/pdf'
      ? 'El PDF pesa más de 5 MB. Enviá una captura de pantalla del comprobante.'
      : 'La imagen pesa más de 5 MB. Enviá una captura de pantalla del comprobante.');
  }

  estado.comprobante = { blob, tipo: tipoFinal, nombre: file.name, previewUrl: preview };
  zona.classList.add('con-archivo');
  $('.subir-texto strong', zona).textContent = '✓ Comprobante adjuntado';
  $('.subir-texto small', zona).textContent = 'Tocá aquí si querés cambiarlo';

  const cont = $('[data-preview]');
  const kb = Math.max(1, Math.round(blob.size / 1024));
  const miniatura = preview ? `<img src="${preview}" alt="Vista previa del comprobante">`
    : `<span class="pdf">${tipoFinal === 'application/pdf' ? 'PDF' : 'IMG'}</span>`;
  cont.innerHTML = `${miniatura}<div><strong>${esc(file.name)}</strong>${kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'}
    ${preview ? '' : '<br><small>Vista previa no disponible en este navegador; se enviará igual.</small>'}
    <br><button type="button" data-quitar-archivo>Quitar</button></div>`;
  cont.hidden = false;

  function errorArchivo(msg) {
    input.value = '';
    zona.classList.add('invalido');
    resetZona();
    err.textContent = msg;
  }
}

function resetZona() {
  const zona = $('[data-zona-subir]');
  zona.classList.remove('con-archivo');
  $('.subir-texto strong', zona).textContent = 'Tocá para adjuntar el comprobante';
  $('.subir-texto small', zona).textContent = 'Captura de pantalla (JPG, PNG, HEIC) o PDF · máx. 5 MB';
}

function limpiarComprobante() {
  if (estado.comprobante && estado.comprobante.previewUrl) URL.revokeObjectURL(estado.comprobante.previewUrl);
  estado.comprobante = null;
  const cont = $('[data-preview]');
  cont.hidden = true;
  cont.innerHTML = '';
  resetZona();
}

function blobABase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(blob);
  });
}

/* ----- Envío del pedido ----- */

function mostrarErrorGeneral(html) {
  const el = $('[data-error-general]');
  el.innerHTML = html;
  el.hidden = !html;
  if (html) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function pantallaEnvio(visible, texto) {
  $('[data-enviando]').hidden = !visible;
  if (texto) $('[data-enviando-texto]').textContent = texto;
}

async function enviarPedido(ev) {
  ev.preventDefault();
  if (estado.enviando) return;
  const form = ev.target;
  mostrarErrorGeneral('');

  // Validaciones
  let ok = true;
  ['nombre', 'cedula', 'telefono', 'correo'].forEach(n => { if (!validarCampo(form.elements[n])) ok = false; });
  if (!estado.comprobante) {
    ok = false;
    $('[data-zona-subir]').classList.add('invalido');
    $('[data-error-archivo]').textContent = 'Adjuntá el comprobante del SINPE Móvil para poder registrar tu pedido.';
  }
  const acepta = form.elements.acepta.checked;
  $('[data-error-acepta]').textContent = acepta ? '' : 'Marcá esta casilla para continuar.';
  if (!acepta) ok = false;
  if (!unidadesCarrito()) { ok = false; mostrarErrorGeneral('Tu carrito está vacío.'); }

  if (!ok) {
    const primero = form.querySelector('.invalido, .subir.invalido') || $('[data-error-acepta]');
    if (primero) primero.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  estado.enviando = true;
  $('[data-enviar]').disabled = true;
  pantallaEnvio(true, 'Preparando tu comprobante…');
  const lento = setTimeout(() => pantallaEnvio(true, 'Esto está tardando un poco más de lo normal… seguimos enviando.'), 15000);

  try {
    const base64 = await blobABase64(estado.comprobante.blob);
    pantallaEnvio(true, 'Enviando tu pedido…');
    const cuerpo = {
      cliente: {
        nombre: form.elements.nombre.value.trim().replace(/\s+/g, ' '),
        cedula: normalizarCedula(form.elements.cedula.value),
        telefono: normalizarTelefono(form.elements.telefono.value),
        correo: form.elements.correo.value.trim()
      },
      entrega: 'retiro',
      items: estado.carrito.map(i => ({ id: i.id, cantidad: i.cantidad })),
      totalMostrado: totalCarrito(),
      comprobante: { tipo: estado.comprobante.tipo, nombre: estado.comprobante.nombre, base64 },
      acepta: true,
      sitioWeb: form.elements.sitioWeb.value
    };

    let res;
    if (estado.modoDemo) {
      await new Promise(r => setTimeout(r, 1200));
      res = { ok: true, pedido: 'ESC-DEMO', correo: cuerpo.cliente.correo };
    } else {
      const r = await fetchConTiempo(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita el preflight CORS
        body: JSON.stringify(cuerpo)
      }, 120000);
      res = await r.json();
    }

    if (res.ok) {
      exito(res);
      form.reset();
      limpiarComprobante();
      return;
    }

    if (res.error === 'sin_stock') {
      await cargarCatalogo({ silencioso: true });
      (res.detalles || []).forEach(d => {
        const linea = estado.carrito.find(i => i.id === d.id);
        if (!linea) return;
        if (d.disponible > 0) linea.cantidad = Math.min(linea.cantidad, d.disponible);
        else estado.carrito = estado.carrito.filter(i => i.id !== d.id);
      });
      guardarCarrito();
      pintarCarrito();
      const lista = (res.detalles || []).map(d => `<li>${esc(d.nombre)}: ${d.disponible > 0 ? 'quedan menos unidades de las que pediste' : 'agotado'}</li>`).join('');
      mostrarErrorGeneral(`${esc(res.mensaje)}<ul>${lista}</ul><small>Tu SINPE no se pierde: si ya pagaste el monto anterior, escribinos por WhatsApp.</small>`);
    } else {
      mostrarErrorGeneral(esc(res.mensaje || 'No pudimos registrar tu pedido. Intentá de nuevo.'));
    }
  } catch (err) {
    console.error(err);
    const tiempo = err && err.name === 'AbortError';
    mostrarErrorGeneral((tiempo ? 'El envío tardó demasiado. ' : 'No pudimos conectar con la tienda. ') +
      'Revisá tu conexión e intentá de nuevo. <br><small>Si ya te llegó un correo de confirmación, tu pedido sí quedó registrado: no lo envíes otra vez.</small>');
  } finally {
    clearTimeout(lento);
    estado.enviando = false;
    $('[data-enviar]').disabled = false;
    pantallaEnvio(false);
  }
}

function exito(res) {
  const num = $('[data-numero]');
  num.textContent = res.pedido;
  num.dataset.ok = '1';
  $('[data-correo-cliente]').textContent = res.correo || 'tu correo';
  estado.carrito = [];
  guardarCarrito();
  ir('listo');
  if (!estado.modoDemo) cargarCatalogo({ silencioso: true });
}

/* ============================ Eventos ============================ */

document.addEventListener('click', ev => {
  const t = ev.target.closest('button, a');
  if (!t) return;

  if (t.matches('[data-agregar]')) {
    if (agregar(t.dataset.agregar)) {
      t.classList.add('btn-agregado');
      t.textContent = '✓ Agregado';
      setTimeout(() => { t.classList.remove('btn-agregado'); t.textContent = 'Agregar al carrito'; }, 1200);
    }
  } else if (t.matches('[data-variante]')) {
    const i = Number(t.dataset.producto);
    estado.seleccion[i] = t.dataset.variante;
    repintarTarjeta(i);
  } else if (t.matches('[data-categoria]')) {
    estado.categoria = t.dataset.categoria;
    pintarFiltros();
    pintarCatalogo();
  } else if (t.matches('[data-abrir-carrito]')) {
    abrirCarrito();
  } else if (t.matches('[data-cerrar-carrito]')) {
    cerrarCarrito();
  } else if (t.matches('[data-mas]')) {
    cambiarCantidad(t.dataset.mas, +1);
  } else if (t.matches('[data-menos]')) {
    cambiarCantidad(t.dataset.menos, -1);
  } else if (t.matches('[data-quitar]')) {
    quitar(t.dataset.quitar);
  } else if (t.matches('[data-ir]')) {
    ev.preventDefault();
    ir(t.dataset.ir);
  } else if (t.matches('[data-reintentar]')) {
    cargarCatalogo();
  } else if (t.matches('[data-copiar]')) {
    copiarSinpe(t);
  } else if (t.matches('[data-quitar-archivo]')) {
    $('[data-archivo]').value = '';
    limpiarComprobante();
  }
});

$('[data-velo]').addEventListener('click', cerrarCarrito);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && panelAbierto()) cerrarCarrito(); });

async function copiarSinpe(btn) {
  const numero = String(estado.config.sinpeNumero || '').replace(/\D/g, '');
  if (!numero) return;
  let ok = false;
  try { await navigator.clipboard.writeText(numero); ok = true; } catch {
    const ta = document.createElement('textarea');
    ta.value = numero; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  if (ok) {
    btn.textContent = '✓ Copiado';
    aviso('Número SINPE copiado: ' + formatoTel(numero));
    setTimeout(() => { btn.textContent = 'Copiar número'; }, 2000);
  } else {
    aviso('Copiá el número a mano: ' + formatoTel(numero), 4000);
  }
}

const form = $('[data-form]');
form.addEventListener('submit', enviarPedido);
form.addEventListener('focusout', ev => { if (VALIDADORES[ev.target.name] && ev.target.value) validarCampo(ev.target); });
form.addEventListener('input', ev => {
  if (ev.target.closest('.campo.invalido')) validarCampo(ev.target);
  if (ev.target.name === 'acepta' && ev.target.checked) $('[data-error-acepta]').textContent = '';
});
form.addEventListener('change', ev => { if (ev.target.name === 'acepta' && ev.target.checked) $('[data-error-acepta]').textContent = ''; });
$('[data-archivo]').addEventListener('change', ev => alElegirArchivo(ev.target));

// Si otra pestaña cambia el carrito, sincronizar
window.addEventListener('storage', ev => {
  if (ev.key === CLAVE_CARRITO) { estado.carrito = leerCarrito(); pintarCarrito(); }
});

/* ============================ Datos de demostración ============================ */
/* Solo se usan si API_URL está vacía. Los datos reales vienen del Google Sheet. */
const DEMO = {
  ok: true,
  config: {
    sinpeNumero: '86038395', sinpeTitular: 'Escorpiones',
    retiroLugar: 'Polideportivo de Belén', retiroHorario: 'Lunes a viernes: de 9:00 a.m. a 12:00 p.m. y de 2:00 p.m. a 6:00 p.m.',
    whatsapp: '83655378', whatsappNombre: 'Antonio Rodríguez'
  },
  productos: [
    ['gorra-blanca', 'Gorra blanca · escudo amarillo', 'Blanca con visera azul y cordón.', 'disponible', 11],
    ['gorra-negra', 'Gorra negra deportiva · escudo amarillo', 'Negra / gris oxford, perforada.', 'disponible', 10],
    ['gorra-blanca-total', 'Gorra toda blanca · escudo azul', 'Blanca, cordón rojo y azul.', 'disponible', 12],
    ['gorra-crema', 'Gorra crema · escudo azul', 'Crema con visera azul.', 'pocas', 3],
    ['gorra-azul', 'Gorra azul · escudo amarillo', 'Azul acero, Flexfit talla S/M.', 'disponible', 11],
    ['gorra-negra-lona', 'Gorra negra de lona · escudo amarillo', 'Negra, tela de algodón.', 'disponible', 11],
    ['gorra-trucker', 'Gorra trucker · escudo azul', 'Azul con malla crema, snapback.', 'agotado', 0],
    ['gorra-negra-escudo-azul', 'Gorra negra deportiva · escudo azul', 'Negra, perforada.', 'disponible', 12]
  ].map(([id, nombre, descripcion, est, max]) => ({
    nombre, categoria: 'Gorras', descripcion,
    variantes: [{ id, variante: 'Única', precio: 20000, imagen: 'img/productos/' + id + '.webp', estado: est, max }]
  }))
};

/* ============================ Inicio ============================ */
pintarCarrito();
cargarCatalogo().then(() => mostrarVista(location.hash.slice(1) || 'catalogo'));
