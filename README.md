# Tienda oficial · Escorpiones de Belén

Tienda web de merch del club (Escorpiones S.A.D., Primera División de Costa Rica).

- **Pago:** únicamente SINPE Móvil (el cliente adjunta el comprobante).
- **Entrega:** únicamente retiro en el Polideportivo de Belén.
- **Frontend:** HTML + CSS + JS sin frameworks, publicado gratis en GitHub Pages.
- **Backend:** Google Apps Script + Google Sheets + Google Drive (gratis).

👉 **Instalación paso a paso:** [GUIA.md](GUIA.md) · **Pruebas antes de lanzar:** [PRUEBAS.md](PRUEBAS.md)

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Página de la tienda (catálogo, checkout y confirmación), con SEO y Open Graph. |
| `styles.css` | Estilos mobile-first con los colores del club. |
| `app.js` | Lógica: catálogo, carrito en `localStorage`, validaciones, compresión del comprobante y envío. **Única configuración: `API_URL` al inicio.** |
| `apps-script/Code.gs` | Backend para pegar en Apps Script: `doGet` (catálogo), `doPost` (pedido), activador de Estado, correos y `configurarTienda()`. |
| `img/productos/` | Fotos de productos. |
| `img/marca/` | Escudos e imagen para compartir (`og-tienda.jpg`). |

## Cómo funciona

```
Cliente (celular) ──GET──▶ Apps Script doGet ──▶ hoja Productos + Config  (solo catálogo, nada de clientes)
                  ──POST─▶ Apps Script doPost (Content-Type: text/plain, comprobante en base64)
                              1. valida datos y comprobante
                              2. guarda el comprobante en Drive (Tienda Escorpiones / Comprobantes SINPE)
                              3. LockService: revalida y descuenta stock, asigna ESC-0001, registra en Pedidos
                              4. correo a la Dirección Comercial + confirmación HTML al cliente
Hoja Pedidos ── Estado = Cancelado ──▶ devuelve stock · Estado = Reservado ──▶ correo "ya podés retirar"
```

Para probar en tu computadora: `python3 -m http.server` en esta carpeta y abrí <http://localhost:8000>.
Con `API_URL` vacía funciona en modo demostración.
