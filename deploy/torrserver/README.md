# Despliegue Online de Prisma Web (Vercel + Cloudflare + Motor Torrent Remoto)

Prisma Web funciona **100% online** con **0% de dependencia del ordenador personal del usuario**.

## 1. Desplegar el frontend en Vercel (0 €)

Ya se incluye [vercel.json](../../vercel.json) con la configuración SPA (`rewrites` a `/index.html`).

1. Sube el repositorio a GitHub/GitLab/Bitbucket.
2. En **Vercel → Add New Project**, importa el repositorio y configura:
   - **Root Directory**: `web`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. *(Opcional)* Variable de entorno en Vercel si despliegas un motor remoto:
   - `VITE_TORRSERVER_URL` = `https://torrent.tudominio.com`
4. Pulsa **Deploy**. Vercel proporciona HTTPS y CDN global gratis.

## 2. Configuración DNS en Cloudflare (0 €)

1. **Frontend (Prisma Web)**:
   - Añade el dominio en Vercel (`prisma.tudominio.com`).
   - En Cloudflare DNS crea un registro `CNAME` → `prisma` → `cname.vercel-dns.com`.
   - SSL/TLS: modo **Full (strict)**.
2. **Motor Torrent remoto (si usas VPS como Oracle Cloud)**:
   - Registro `A` → `torrent` → IP pública del VPS.
   - Usa un proxy inverso (Nginx/Caddy) con certificado Let's Encrypt.
   - **CORS restringido** (para evitar proxy abierto):
     ```nginx
     add_header Access-Control-Allow-Origin "https://prisma.tudominio.com" always;
     add_header Access-Control-Allow-Methods "GET, POST, OPTIONS" always;
     add_header Access-Control-Allow-Headers "Content-Type, Range" always;
     ```
   - Recomendado añadir **rate limiting** (`limit_req_zone`) y/o autenticación (`TS_HTTPAUTH=1` en TorrServer) para que terceros no abusen del servidor.

> Nota de Cloudflare: para streaming de vídeo de gran volumen, suele recomendarse dejar el registro `A` del motor Torrent en modo **DNS only (nube gris)** respetando los términos de servicio de Cloudflare.

## 3. Alojamiento gratuito del motor Torrent convencional (TCP/UDP)

| Plataforma | Coste | Límites reales | ¿Apto 24/7 para BitTorrent TCP/UDP? |
| :--- | :--- | :--- | :--- |
| **Oracle Cloud Always Free (Ampere ARM)** | 0 € | Hasta 4 OCPU / 24 GB RAM, 10 TB/mes, sin suspensión | **Sí** (VPS completo para contenido autorizado). Requiere tarjeta de verificación y disponibilidad de capacidad en la región. |
| **Render / Koyeb (Free)** | 0 € | 512 MB RAM, suspensión por inactividad | **No adecuado**: suspensión en frío y restricciones de tráfico P2P en sus ToS. |
| **Hugging Face Spaces (Docker)** | 0 € | Suspensión tras inactividad | **No recomendado**: diseñado para apps de IA, no tráfico P2P. |

### Docker en el VPS (Oracle Cloud u otro)

```bash
cd web/deploy/torrserver
docker compose up -d
```

## 4. Seguridad

- **Nunca** pongas tokens/contraseñas de servidor en variables `VITE_*` del frontend.
- Usa solo `https://` en producción para evitar bloqueos de *mixed content*.
- Restringe `Access-Control-Allow-Origin` a tu dominio de Vercel en lugar de `*`.
