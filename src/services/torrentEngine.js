/**
 * Motor híbrido Torrent/P2P para Prisma Web.
 * Soporta dos motores integrados dentro del mismo reproductor <video>:
 *  1) "webtorrent": 100% en navegador mediante WebRTC (sin instalar nada ni backend).
 *     Limitación real del navegador: solo conecta con peers compatibles con WebRTC.
 *  2) "remote": Motor HTTP remoto compatible con TorrServer (soporta todos los torrents
 *     convencionales TCP/UDP sin que el usuario final instale programas locales).
 */

const WEBTORRENT_SCRIPT_URL = 'https://cdn.jsdelivr.net/npm/webtorrent@2/dist/webtorrent.min.js';

const WEBRTC_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.btorrent.xyz',
];

const VIDEO_EXT_RE = /\.(mp4|webm|mkv|mov|m4v|ogg|ogv|avi)$/i;
const BROWSER_FRIENDLY_EXT_RE = /\.(mp4|webm|ogg|ogv|mov|m4v)$/i;

let webtorrentLoadPromise = null;
let sharedClient = null;

export function formatBytesPerSec(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB/s`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB/s`;
  return `${Math.round(n)} B/s`;
}

export function normalizeMagnet(rawInput, infoHash = null) {
  const input = String(rawInput || '').trim();
  if (input.startsWith('magnet:')) return input;
  const hash = infoHash || (/^[a-fA-F0-9]{40}$/.test(input) ? input : null);
  if (!hash) return '';
  const trParams = WEBRTC_TRACKERS.map((tr) => `tr=${encodeURIComponent(tr)}`).join('&');
  return `magnet:?xt=urn:btih:${hash}&${trParams}`;
}

export function ensureWebRtcTrackers(magnetUrl) {
  if (!magnetUrl || !magnetUrl.startsWith('magnet:')) return magnetUrl;
  let out = magnetUrl;
  for (const tr of WEBRTC_TRACKERS) {
    const encoded = encodeURIComponent(tr);
    if (!out.includes(encoded) && !out.includes(tr)) {
      out += `&tr=${encoded}`;
    }
  }
  return out;
}

/**
 * Carga WebTorrent bajo demanda (evita engordar el bundle inicial).
 */
export async function loadWebTorrent() {
  if (typeof window === 'undefined') {
    throw new Error('WebTorrent solo funciona en el navegador.');
  }
  if (window.WebTorrent) return window.WebTorrent;
  if (webtorrentLoadPromise) return webtorrentLoadPromise;

  webtorrentLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = WEBTORRENT_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (window.WebTorrent) resolve(window.WebTorrent);
      else reject(new Error('No se pudo inicializar WebTorrent en el navegador.'));
    };
    script.onerror = () => {
      webtorrentLoadPromise = null;
      reject(new Error('No se pudo descargar el módulo WebTorrent desde el CDN.'));
    };
    document.head.appendChild(script);
  });

  return webtorrentLoadPromise;
}

function getSharedClient(WebTorrentCtor) {
  if (!sharedClient) {
    sharedClient = new WebTorrentCtor({
      tracker: {
        announce: WEBRTC_TRACKERS,
      },
    });
  }
  return sharedClient;
}

function pickVideoFile(files = [], fileIdx = null) {
  const videoFiles = files.filter((f) => VIDEO_EXT_RE.test(f.name));
  if (videoFiles.length === 0) {
    return files.sort((a, b) => b.length - a.length)[0] || null;
  }
  if (fileIdx !== null && fileIdx !== undefined && files[fileIdx] && VIDEO_EXT_RE.test(files[fileIdx].name)) {
    return files[fileIdx];
  }
  // Preferir formatos compatibles nativamente con <video> si hay equivalentes
  const friendly = videoFiles.filter((f) => BROWSER_FRIENDLY_EXT_RE.test(f.name));
  const pool = friendly.length > 0 ? friendly : videoFiles;
  return [...pool].sort((a, b) => b.length - a.length)[0];
}

/**
 * Inicia reproducción WebTorrent (WebRTC) directamente en un elemento <video>.
 * Devuelve un controlador con { stop() }.
 */
export function startWebTorrentPlayback({ magnetUrl, fileIdx = null, videoEl, onStatus, onFilesReady }) {
  let stopped = false;
  let activeTorrent = null;
  let statTimer = null;
  let metadataTimeout = null;
  let createdBlobUrl = null;

  const emit = (patch) => {
    if (stopped) return;
    onStatus?.(patch);
  };

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (statTimer) clearInterval(statTimer);
    if (metadataTimeout) clearTimeout(metadataTimeout);
    if (createdBlobUrl) {
      try {
        URL.revokeObjectURL(createdBlobUrl);
      } catch {
        // Ignorar
      }
      createdBlobUrl = null;
    }
    if (activeTorrent) {
      try {
        activeTorrent.destroy();
      } catch {
        // Ignorar
      }
      activeTorrent = null;
    }
  };

  (async () => {
    try {
      emit({
        engine: 'webtorrent',
        state: 'connecting',
        statusText: 'Cargando motor WebTorrent (WebRTC)...',
        peers: 0,
        downloadSpeed: 0,
        progress: 0,
      });

      const WebTorrentCtor = await loadWebTorrent();
      if (stopped) return;

      const client = getSharedClient(WebTorrentCtor);
      const finalMagnet = ensureWebRtcTrackers(magnetUrl);

      emit({
        engine: 'webtorrent',
        state: 'metadata',
        statusText: 'Buscando peers WebRTC y metadatos del torrent...',
        peers: 0,
        downloadSpeed: 0,
        progress: 0,
      });

      // Aviso claro si no hay peers WebRTC disponibles tras 20s
      metadataTimeout = setTimeout(() => {
        if (!stopped && activeTorrent && !activeTorrent.ready) {
          emit({
            engine: 'webtorrent',
            state: 'error',
            statusText:
              'No se encontraron peers WebRTC compatibles tras 20 segundos. Los torrents BitTorrent convencionales (TCP/UDP) requieren un motor remoto TorrServer.',
            peers: activeTorrent.numPeers || 0,
            downloadSpeed: activeTorrent.downloadSpeed || 0,
            progress: Math.round((activeTorrent.progress || 0) * 100),
          });
        }
      }, 20000);

      activeTorrent = client.add(finalMagnet, { announce: WEBRTC_TRACKERS }, (torrent) => {
        if (stopped) {
          torrent.destroy();
          return;
        }
        if (metadataTimeout) clearTimeout(metadataTimeout);

        const videoFiles = torrent.files
          .map((f, idx) => ({ file: f, idx, name: f.name, length: f.length }))
          .filter((entry) => VIDEO_EXT_RE.test(entry.name));
        if (videoFiles.length > 0 && onFilesReady) {
          onFilesReady(videoFiles.map(({ idx, name, length }) => ({ idx, name, length })));
        }

        const file = pickVideoFile(torrent.files, fileIdx);
        if (!file) {
          emit({
            engine: 'webtorrent',
            state: 'error',
            statusText: 'El torrent no contiene ningún archivo de vídeo compatible.',
          });
          return;
        }

        emit({
          engine: 'webtorrent',
          state: 'buffering',
          statusText: `Buffering: ${file.name}`,
          fileName: file.name,
          peers: torrent.numPeers || 0,
          downloadSpeed: torrent.downloadSpeed || 0,
          progress: Math.round((torrent.progress || 0) * 100),
        });

        try {
          if (typeof file.renderTo === 'function' && videoEl) {
            file.renderTo(videoEl, { autoplay: true, controls: true }, (err) => {
              if (err && !stopped) {
                emit({
                  engine: 'webtorrent',
                  state: 'error',
                  statusText: `El navegador no pudo reproducir "${file.name}".`,
                });
              }
            });
          } else if (typeof file.getBlobURL === 'function' && videoEl) {
            file.getBlobURL((err, url) => {
              if (err || stopped) return;
              createdBlobUrl = url;
              videoEl.src = url;
              videoEl.play().catch(() => {});
            });
          }
        } catch {
          emit({
            engine: 'webtorrent',
            state: 'error',
            statusText: 'No se pudo conectar el flujo de vídeo WebTorrent al reproductor.',
          });
        }

        statTimer = setInterval(() => {
          if (stopped || !activeTorrent) return;
          const pct = Math.min(100, Math.round((torrent.progress || 0) * 100));
          const speed = torrent.downloadSpeed || 0;
          const peers = torrent.numPeers || 0;
          emit({
            engine: 'webtorrent',
            state: videoEl && !videoEl.paused && videoEl.readyState >= 3 ? 'playing' : 'buffering',
            statusText:
              videoEl && !videoEl.paused && videoEl.readyState >= 3
                ? `Reproduciendo vía WebRTC · ${file.name}`
                : `Buffering · ${pct}%`,
            fileName: file.name,
            peers,
            downloadSpeed: speed,
            progress: pct,
          });
        }, 1200);
      });

      activeTorrent.on('error', (err) => {
        emit({
          engine: 'webtorrent',
          state: 'error',
          statusText: err?.message || 'Error en el motor WebTorrent.',
        });
      });
    } catch (err) {
      emit({
        engine: 'webtorrent',
        state: 'error',
        statusText: err?.message || 'No se pudo iniciar WebTorrent.',
      });
    }
  })();

  return { stop: cleanup };
}

/**
 * Sondea estadísticas en vivo desde un motor remoto TorrServer.
 */
export function startRemoteTorrentStats({ baseUrl, magnetUrl, onStatus }) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean || !magnetUrl) return { stop: () => {} };

  let stopped = false;
  const poll = async () => {
    if (stopped) return;
    try {
      const res = await fetch(
        `${clean}/stream/stat?link=${encodeURIComponent(magnetUrl)}&stat`
      );
      if (!res.ok) return;
      const data = await res.json();
      const peers = data.active_peers ?? data.total_peers ?? 0;
      const speed = data.download_speed ?? 0;
      const loaded = data.bytes_written ?? data.loaded_size ?? 0;
      const total = data.torrent_size ?? 0;
      const progress = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      onStatus?.({
        engine: 'remote',
        state: speed > 0 || peers > 0 ? 'playing' : 'buffering',
        statusText: 'Reproduciendo mediante motor Torrent remoto',
        peers,
        downloadSpeed: speed,
        progress,
      });
    } catch {
      // Silencio: el reproductor HTTP puede seguir reproduciendo aunque /stat no responda por CORS
    }
  };

  poll();
  const timer = setInterval(poll, 2500);
  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
