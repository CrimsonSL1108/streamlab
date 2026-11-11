# StreamLab

Plataforma ligera de streaming en vivo (estilo Twitch) con fines didácticos.
Express + node-media-server (RTMP → HLS + VOD) + Socket.io (chat) + SQLite.

## Requisitos
- Node.js 22.13 o superior
- ffmpeg (`/usr/bin/ffmpeg` en Linux)
- OBS Studio para transmitir

## Arrancar en local
```bash
cp .env.example .env     # ajusta FFMPEG_PATH si hace falta
npm install
npm start                # web en http://localhost:3000
```

## Transmitir con OBS
1. Regístrate en `http://localhost:3000` y entra a **Mi canal**.
2. OBS → Ajustes → Emisión → Servicio: **Personalizado**.
3. Servidor `rtmp://localhost:1935/live` y la clave que muestra el panel (`usuario?key=sk_...`).
4. Añade una fuente de vídeo y pulsa **Iniciar transmisión**.

## Estructura
- `server.js` · API, chat y servidor RTMP/HLS
- `db.js` · esquema SQLite (se crea en `data/`, no se sube a git)
- `public/` · páginas del frontend (explorar, canal, login, panel)
- `deploy/setup-ec2.sh` · instalación automática en AWS EC2 (Ubuntu 24.04)
- `prototipo_estatico/` · maqueta anterior solo de interfaz (sin backend)

## Importante
`.env`, `data/` (usuarios, claves de transmisión) y `media/` (grabaciones) están en
`.gitignore`: nunca los subas al repositorio.
