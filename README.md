# ParkingAPP — PWA Chatbot Independiente para Odoo 18 (`parking_management`)

Aplicación web PWA independiente (React + Vite + TypeScript) con un mini-servidor proxy Node.js/Express para conectarse a cualquier servidor Odoo 18 Community que tenga instalado el módulo `parking_management`.

## Características

- **Chatbot operativo completo:**
  - Registro de entrada con validación en tiempo real de placa duplicada activa, selección dinámica de tipos de vehículo según configuración de compañía en Odoo y custodia de cascos (solo para motos).
  - Listado interactivo de vehículos activos con duración en tiempo real.
  - Registro de salida con selección de diario de pago (`bank`/`cash`), creación opcional de cliente o Consumidor Final, facturación y pago automático.
  - Cancelación controlada de tickets activos con confirmación.
- **Validación automática del módulo `parking_management`:** Al iniciar sesión (y al reanudar una sesión guardada), verifica que la base de datos Odoo tenga instalado el módulo `parking_management`. Si no lo tiene, destruye la sesión y bloquea el acceso informando al usuario.
- **Proxy Node.js integrado:** Evita problemas de CORS y cookies `SameSite` al conectar contra servidores Odoo externos sin modificar el backend de Odoo. La sesión `session_id` de Odoo se mantiene de forma segura en una cookie `HttpOnly`.
- **Impresión Térmica Bluetooth BLE (57mm / PT-120 / PT-210):** Envío ESC/POS directo en bloques de 20 bytes con sanitización ASCII/NFD. *(Requiere HTTPS en producción o `localhost` en desarrollo).*
- **Accesibilidad:** Modo noche/día y escala dinámica de fuente (`A-` / `A+`).

## Estructura del Proyecto

```text
ParkingAPP/
├── server/
│   └── index.js                 # Proxy Express (/api/odoo/rpc + archivos estáticos dist/)
├── public/
│   ├── manifest.json            # Manifiesto PWA instalable
│   └── icon.svg                 # Ícono corporativo
├── src/
│   ├── components/
│   │   ├── AccessibilityControls.tsx
│   │   ├── ChatScreen.tsx
│   │   ├── LoginScreen.tsx
│   │   ├── PrintModal.tsx
│   │   └── SettingsScreen.tsx
│   ├── hooks/
│   │   └── useParkingChat.ts    # Motor de flujos del chatbot
│   ├── services/
│   │   ├── blePrinter.ts        # Impresión térmica ESC/POS vía Web Bluetooth
│   │   ├── odooClient.ts        # Cliente JSON-RPC hacia el proxy
│   │   └── parkingApi.ts        # API Odoo 18 + validación de módulo instalado
│   ├── styles/
│   │   └── app.css              # Paleta corporativa Naranja/Grafito + Día/Noche
│   ├── types/
│   │   ├── parking.ts
│   │   └── web-bluetooth.d.ts
│   ├── utils/
│   │   ├── formatters.ts
│   │   └── storage.ts
│   ├── App.tsx
│   └── main.tsx
├── Dockerfile
└── docker-compose.yml
```

## Ejecución Local con Docker

### Modo Producción Local (recomendado)
```bash
docker compose up -d --build
```
- App disponible en `http://localhost:8085` *(puedes cambiar el puerto con `APP_PORT=...`)*
- Healthcheck: `http://localhost:8085/api/health`
- Si tu Odoo corre localmente en tu equipo (por ejemplo `http://localhost:8069`), el proxy traduce automáticamente `localhost` / `127.0.0.1` a `host.docker.internal` gracias a `REWRITE_LOCALHOST_TO=host.docker.internal`.

### Modo Desarrollo con Hot-Reload en Docker
```bash
docker compose -f docker-compose.dev.yml up
```
- Frontend Vite con recarga en caliente: `http://localhost:5173`
- Proxy Node.js con `--watch`: `http://localhost:3001`

## Desarrollo Local (sin Docker)

```bash
npm install
npm run dev
```

- Frontend Vite: `http://localhost:5173`
- Proxy Node.js: `http://localhost:3001`

> **Nota sobre Bluetooth BLE y Cámara QR:** En desarrollo local sobre `http://localhost:8085` o `http://localhost:5173`, Chrome/Edge habilita Web Bluetooth y cámara automáticamente. En producción es obligatorio publicar bajo **HTTPS**.

## Despliegue en Producción (`https://parkingbot.solucionesos.com`)

Repositorio oficial: `https://github.com/solucionesos/parking-app`

### 1. DNS
Crea un registro **A** para `parkingbot.solucionesos.com` apuntando a la IP pública del servidor Ubuntu.

### 2. Clonar y levantar contenedor en el servidor
```bash
mkdir -p /home/ubuntu/docker
cd /home/ubuntu/docker
git clone https://github.com/solucionesos/parking-app.git
cd parking-app
docker compose -f docker-compose.prod.yml up -d --build
curl http://127.0.0.1:3085/api/health
```
*(El contenedor escucha únicamente en `127.0.0.1:3085` para quedar protegido detrás de Nginx).*

### 3. Configurar Nginx + Certificado SSL (Let's Encrypt)
```bash
sudo cp deploy/nginx/parkingbot.solucionesos.com.conf /etc/nginx/sites-available/parkingbot.solucionesos.com
sudo ln -sf /etc/nginx/sites-available/parkingbot.solucionesos.com /etc/nginx/sites-enabled/parkingbot.solucionesos.com
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d parkingbot.solucionesos.com --redirect
```

### 4. Actualizaciones futuras
```bash
cd /home/ubuntu/docker/parking-app
chmod +x deploy/deploy.sh
./deploy/deploy.sh
```
