/**
 * Cliente de protocolo Stremio v3 para Prisma Web (100% navegador, sin backend).
 * Porta la lógica original de:
 *  - app/stremio/manifest_client.py
 *  - app/stremio/catalog_service.py
 *  - app/stremio/metadata_service.py
 *  - app/stremio/stream_resolver.py (prioridad idioma, resolución, seeders, tamaño, trackers)
 *  - app/stremio/subtitle_service.py
 *
 * IMPORTANTE: NO precarga addons ni catálogos. Empieza vacío.
 */

import { cacheGet, cacheSet, getAddons } from './storage.js';

const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://explodie.org:6969/announce',
];

export function normalizeManifestUrl(rawUrl) {
  let url = String(rawUrl || '').trim();
  if (!url) throw new Error('Introduce una URL válida.');
  if (url.startsWith('stremio://')) {
    url = 'https://' + url.slice('stremio://'.length);
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('La URL debe empezar por http://, https:// o stremio://');
  }
  if (!/manifest\.json(\?.*)?$/i.test(url)) {
    url = url.replace(/\/+$/, '') + '/manifest.json';
  }
  return url;
}

function getBaseUrl(transportUrl) {
  return String(transportUrl || '')
    .replace(/\/manifest\.json(\?.*)?$/i, '')
    .replace(/\/+$/, '');
}

function hasResource(manifest, resourceNames) {
  const resources = manifest?.resources || [];
  return resources.some((r) => {
    const name = typeof r === 'string' ? r : r?.name;
    return resourceNames.includes(name);
  });
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    return value.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function normalizeMetaItem(item, defaultType = 'series') {
  if (!item) return null;
  const yearMatch = String(item.releaseInfo || item.year || '').match(/\d{4}/);
  return {
    id: item.id,
    type: item.type || defaultType,
    title: String(item.name || item.title || 'Sin título').trim(),
    description: String(item.description || '').trim(),
    poster: item.poster || '',
    background: item.background || '',
    logo: item.logo || '',
    year: yearMatch ? yearMatch[0] : '',
    releaseInfo: String(item.releaseInfo || item.year || '').trim(),
    rating: item.imdbRating ? String(item.imdbRating).trim() : '',
    genres: toArray(item.genres),
    runtime: String(item.runtime || '').trim(),
    country: String(item.country || '').trim(),
    cast: toArray(item.cast),
    director: toArray(item.director),
    videos: Array.isArray(item.videos) ? item.videos : [],
  };
}

/**
 * Descarga y valida un manifest.json de un addon desde su URL.
 */
export async function fetchManifest(rawUrl) {
  const transportUrl = normalizeManifestUrl(rawUrl);
  let res;
  try {
    res = await fetch(transportUrl, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error(
      'No se pudo conectar con la URL. En el navegador, el servidor del addon debe permitir CORS.'
    );
  }
  if (!res.ok) {
    throw new Error(`El servidor respondió con error HTTP ${res.status}.`);
  }
  const manifest = await res.json();
  if (!manifest || !manifest.id || !manifest.name) {
    throw new Error('El manifest.json no tiene el formato válido de addon Stremio (falta "id" o "name").');
  }
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version || '1.0.0',
    description: manifest.description || '',
    transportUrl,
    baseUrl: getBaseUrl(transportUrl),
    manifest,
  };
}

export function getAddonCapabilities(manifest) {
  const caps = [];
  if (hasResource(manifest, ['catalog', 'catalogs']) || (manifest?.catalogs || []).length > 0) {
    caps.push('Catálogo');
  }
  if (hasResource(manifest, ['meta', 'metadata'])) caps.push('Metadatos');
  if (hasResource(manifest, ['stream', 'streams'])) caps.push('Streams');
  if (hasResource(manifest, ['subtitles', 'subtitle'])) caps.push('Subtítulos');
  return caps;
}

export function getCatalogAddons() {
  return getAddons({ activeOnly: true }).filter(
    (a) => hasResource(a.manifest, ['catalog', 'catalogs']) || (a.manifest?.catalogs || []).length > 0
  );
}

export function getMetaAddons() {
  return getAddons({ activeOnly: true }).filter((a) =>
    hasResource(a.manifest, ['meta', 'metadata'])
  );
}

export function getStreamAddons() {
  return getAddons({ activeOnly: true }).filter((a) =>
    hasResource(a.manifest, ['stream', 'streams'])
  );
}

export function getSubtitleAddons() {
  return getAddons({ activeOnly: true }).filter((a) =>
    hasResource(a.manifest, ['subtitles', 'subtitle'])
  );
}

/**
 * Consulta todos los catálogos disponibles de los addons activos (múltiples filas).
 */
export async function fetchAllCatalogRows({ contentTypeFilter = 'all', maxRows = 6 } = {}) {
  const addons = getCatalogAddons();
  const rows = [];

  for (const addon of addons) {
    const catalogs = addon.manifest?.catalogs || [];
    for (const c of catalogs) {
      if (rows.length >= maxRows) break;
      if (c.type !== 'series' && c.type !== 'movie') continue;
      if (contentTypeFilter !== 'all' && c.type !== contentTypeFilter) continue;

      const url = `${addon.baseUrl}/catalog/${encodeURIComponent(c.type)}/${encodeURIComponent(
        c.id
      )}.json`;

      const cached = cacheGet('catalog', url);
      if (cached && cached.length > 0) {
        rows.push({
          key: `${addon.id}:${c.type}:${c.id}`,
          title: c.name || c.id,
          type: c.type,
          addonName: addon.name,
          items: cached,
        });
        continue;
      }

      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = await res.json();
        const items = Array.isArray(data?.metas)
          ? data.metas.map((m) => normalizeMetaItem(m, c.type)).filter(Boolean)
          : [];
        if (items.length > 0) {
          cacheSet('catalog', url, items, 900);
          rows.push({
            key: `${addon.id}:${c.type}:${c.id}`,
            title: c.name || c.id,
            type: c.type,
            addonName: addon.name,
            items,
          });
        }
      } catch {
        // Ignorar fallo individual de addon
      }
    }
  }
  return rows;
}

/**
 * Busca series y películas en todos los catálogos con soporte de búsqueda.
 */
export async function searchCatalogs(query, contentTypeFilter = 'all') {
  const q = String(query || '').trim();
  if (!q) return [];
  const addons = getCatalogAddons();
  const seen = new Set();
  const results = [];

  await Promise.all(
    addons.map(async (addon) => {
      const catalogs = addon.manifest?.catalogs || [];
      for (const c of catalogs) {
        if (c.type !== 'series' && c.type !== 'movie') continue;
        if (contentTypeFilter !== 'all' && c.type !== contentTypeFilter) continue;
        const supportsSearch = (c.extra || []).some((e) => e.name === 'search');
        if (!supportsSearch) continue;
        const url = `${addon.baseUrl}/catalog/${encodeURIComponent(c.type)}/${encodeURIComponent(
          c.id
        )}/search=${encodeURIComponent(q)}.json`;
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const data = await res.json();
          for (const m of data?.metas || []) {
            if (!m?.id || seen.has(m.id)) continue;
            seen.add(m.id);
            results.push(normalizeMetaItem(m, c.type));
          }
        } catch {
          // Ignorar errores de red individuales
        }
      }
    })
  );
  return results;
}

/**
 * Obtiene metadatos detallados (sinopsis, reparto, temporadas, episodios) con caché 24h.
 */
export async function fetchMeta(type, id) {
  const addons = getMetaAddons();
  for (const addon of addons) {
    const url = `${addon.baseUrl}/meta/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
    const cached = cacheGet('meta', url);
    if (cached) return cached;

    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.meta) {
        const normalized = normalizeMetaItem(data.meta, type);
        if (normalized) cacheSet('meta', url, normalized, 86400);
        return normalized;
      }
    } catch {
      // Probar siguiente addon
    }
  }
  return null;
}

/* --------------------------------------------------------------------------
   CLASIFICACIÓN Y PRIORIZACIÓN DE STREAMS (PORTADO DE stream_resolver.py)
   -------------------------------------------------------------------------- */
export function detectLanguage(text) {
  const t = String(text || '').toLowerCase();
  if (
    ['castellano', 'español españa', 'spanish spain', '[esp]', '[spa]', ' spa ', 'cast', 'es-es', '🇪🇸'].some(
      (w) => t.includes(w)
    )
  ) {
    return { code: 'es-ES', label: 'Castellano', priority: 1 };
  }
  if (
    ['latino', 'español latino', 'latin spanish', '[lat]', 'dual lat', 'es-la', 'es-419', '🇲🇽'].some(
      (w) => t.includes(w)
    )
  ) {
    return { code: 'es-LAT', label: 'Latino', priority: 2 };
  }
  if (
    ['vose', 'v.o.', 'original', '[eng]', 'english', 'inglés', 'ingles', 'en-us', 'en-gb', '🇬🇧', '🇺🇸'].some(
      (w) => t.includes(w)
    )
  ) {
    return { code: 'en', label: 'V.O. / Inglés', priority: 3 };
  }
  return { code: 'unknown', label: 'Idioma n/d', priority: 4 };
}

export const QUALITY_RANK = {
  '8K UHD': 7,
  '4K UHD': 6,
  '1440p QHD': 5,
  '1080p FHD': 4,
  '720p HD': 3,
  Auto: 2,
  '480p SD': 1,
  '360p': 0,
};

export function detectResolution(text) {
  const t = String(text || '').toUpperCase();
  if (/\b(8K|4320P?|7680[Xx]4320)\b/.test(t)) return '8K UHD';
  if (/\b(4K|2160P?|UHD|3840[Xx]2160)\b/.test(t)) return '4K UHD';
  if (/\b(1440P?|2K|QHD|2560[Xx]1440)\b/.test(t)) return '1440p QHD';
  if (/\b(1080P?|1080I|FHD|FULL[- ]?HD|1920[Xx]1080)\b/.test(t)) return '1080p FHD';
  if (
    /\b(720P?|720I|1280[Xx]720)\b/.test(t) ||
    (/\bHD\b/.test(t) && !t.includes('FULL') && !t.includes('FHD') && !t.includes('UHD') && !t.includes('QHD'))
  ) {
    return '720p HD';
  }
  if (/\b(480P?|480I|SD|DVDRIP|CAM|HDCAM|TELESYNC|TS|SCREENER|SCR)\b/.test(t)) {
    return '480p SD';
  }
  if (/\b(360P?|240P?)\b/.test(t)) return '360p';
  return 'Auto';
}

function matchesPreferredQuality(resolution, preferredQuality) {
  if (!preferredQuality || preferredQuality === 'auto') return false;
  return String(resolution || '').toUpperCase().startsWith(String(preferredQuality).toUpperCase());
}

function buildMagnetUrl(infoHash, name, sources = []) {
  const trackers = [];
  for (const src of sources || []) {
    if (typeof src === 'string' && src.startsWith('tracker:')) {
      trackers.push(src.slice('tracker:'.length));
    }
  }
  const finalTrackers = trackers.length > 0 ? trackers : DEFAULT_TRACKERS;
  const trParams = finalTrackers.map((tr) => `tr=${encodeURIComponent(tr)}`).join('&');
  return `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(name || infoHash)}&${trParams}`;
}

function normalizeStream(s, addonName) {
  if (!s || typeof s !== 'object') return null;

  let kind = 'unknown';
  let label = 'Desconocido';
  let playableInBrowser = false;
  let url = '';
  let infoHash = s.infoHash || null;
  let magnetUrl = null;
  const rawUrl = s.url || s.externalUrl || '';

  if (infoHash) {
    kind = 'torrent';
    label = 'Torrent / P2P';
    magnetUrl = buildMagnetUrl(infoHash, s.title || s.name || infoHash, s.sources);
  } else if (rawUrl.startsWith('magnet:')) {
    kind = 'torrent';
    label = 'Torrent / P2P';
    magnetUrl = rawUrl;
    const m = rawUrl.match(/urn:btih:([a-zA-Z0-9]{32,40})/i);
    if (m) infoHash = m[1].toLowerCase();
  } else if (rawUrl.toLowerCase().includes('.m3u8')) {
    kind = 'hls';
    label = 'HLS';
    playableInBrowser = true;
    url = rawUrl;
  } else if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(rawUrl)) {
    kind = 'direct';
    label = 'Directo';
    playableInBrowser = true;
    url = rawUrl;
  } else if (/^https?:\/\//i.test(rawUrl)) {
    if (s.externalUrl && !s.url) {
      kind = 'external';
      label = 'Enlace externo';
      url = rawUrl;
    } else {
      kind = 'direct';
      label = 'HTTP';
      playableInBrowser = true;
      url = rawUrl;
    }
  } else {
    return null;
  }

  const name = String(s.name || 'Stream').trim();
  const title = String(s.title || s.description || name).trim();
  const fullText = `${name} ${title}`;

  const lang = detectLanguage(fullText);
  const resolution = detectResolution(fullText);

  let seeders = null;
  const mSeeders = fullText.match(/(?:👤|peers|seeds?|s:)\s*(\d+)/i);
  if (mSeeders) seeders = Number(mSeeders[1]);

  let size = null;
  const mSize = fullText.match(/(?:💾|size:)\s*([0-9.]+\s*(?:GB|MB|GiB|MiB))/i);
  if (mSize) size = mSize[1];

  return {
    addonName,
    name,
    title,
    kind,
    label,
    playableInBrowser,
    url,
    externalUrl: s.externalUrl || '',
    infoHash,
    fileIdx: s.fileIdx ?? null,
    magnetUrl,
    languageCode: lang.code,
    languageLabel: lang.label,
    languagePriority: lang.priority,
    resolution,
    seeders,
    size,
    behaviorHints: s.behaviorHints || {},
  };
}

export function sortStreams(streams, userLangPref = 'es-ES', preferredQuality = 'auto') {
  const candidates = [...streams];

  return candidates.sort((a, b) => {
    // 1. Si el usuario eligió una calidad concreta, priorizarla sin ocultar el resto
    if (preferredQuality && preferredQuality !== 'auto') {
      const mA = matchesPreferredQuality(a.resolution, preferredQuality);
      const mB = matchesPreferredQuality(b.resolution, preferredQuality);
      if (mA !== mB) return Number(mB) - Number(mA);
    }

    // 2. Prioridad de idioma
    let prioA = a.languagePriority;
    let prioB = b.languagePriority;
    if (userLangPref === 'es-LAT' || userLangPref === 'es-MX') {
      if (prioA === 2) prioA = 1;
      else if (prioA === 1) prioA = 2;
      if (prioB === 2) prioB = 1;
      else if (prioB === 1) prioB = 2;
    } else if (userLangPref === 'en-US') {
      if (prioA === 3) prioA = 0;
      if (prioB === 3) prioB = 0;
    }

    if (prioA !== prioB) return prioA - prioB;

    // 3. Resolución real (sin límites artificiales: 8K > 4K > 1440p > 1080p > 720p > Auto > 480p > 360p)
    const rA = QUALITY_RANK[a.resolution] ?? 2;
    const rB = QUALITY_RANK[b.resolution] ?? 2;
    if (rA !== rB) return rB - rA;

    // 4. Seeders (torrents)
    const sA = a.seeders ?? 0;
    const sB = b.seeders ?? 0;
    if (sA !== sB) return sB - sA;

    return Number(b.playableInBrowser) - Number(a.playableInBrowser);
  });
}

/**
 * Resuelve y ordena streams de todos los addons activos sin descartar ninguna calidad.
 */
export async function fetchStreams(
  type,
  id,
  { userLangPref = 'es-ES', preferredQuality = 'auto' } = {}
) {
  const addons = getStreamAddons();
  const collected = [];

  await Promise.all(
    addons.map(async (addon) => {
      const url = `${addon.baseUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
      const cached = cacheGet('stream', url);
      if (cached) {
        collected.push(...cached);
        return;
      }

      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        const rawStreams = Array.isArray(data?.streams) ? data.streams : [];
        const normalized = rawStreams.map((s) => normalizeStream(s, addon.name)).filter(Boolean);
        cacheSet('stream', url, normalized, 900);
        collected.push(...normalized);
      } catch {
        // Ignorar fallo individual de addon
      }
    })
  );

  return sortStreams(collected, userLangPref, preferredQuality);
}

/**
 * Consulta subtítulos en los addons activos con soporte de `subtitles`.
 */
export async function fetchSubtitles(type, id) {
  const addons = getSubtitleAddons();
  const collected = [];

  await Promise.all(
    addons.map(async (addon) => {
      const url = `${addon.baseUrl}/subtitles/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
      const cached = cacheGet('subtitles', url);
      if (cached) {
        collected.push(...cached);
        return;
      }

      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        const subs = Array.isArray(data?.subtitles) ? data.subtitles : [];
        const normalized = subs
          .filter((s) => s && s.url)
          .map((s) => ({
            id: s.id || s.url,
            url: s.url,
            lang: s.lang || 'und',
            addonName: addon.name,
          }));
        cacheSet('subtitles', url, normalized, 3600);
        collected.push(...normalized);
      } catch {
        // Ignorar fallo individual de addon
      }
    })
  );

  return collected;
}

/**
 * Agrupa los episodios de una serie por temporada.
 */
export function groupEpisodesBySeason(videos = []) {
  const map = new Map();
  for (const v of videos) {
    const season = Number(v.season ?? 1);
    if (!map.has(season)) map.set(season, []);
    map.get(season).push({
      id: v.id,
      season,
      episode: Number(v.episode ?? v.number ?? 0),
      title: v.title || v.name || `Episodio ${v.episode ?? v.number ?? ''}`,
      overview: v.overview || v.description || '',
      thumbnail: v.thumbnail || '',
      released: v.released || '',
    });
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([season, episodes]) => ({
      season,
      episodes: episodes.sort((a, b) => a.episode - b.episode),
    }));
}

/* --------------------------------------------------------------------------
   INTEGRACIÓN OPCIONAL CON TORRSERVER (STREAMING P2P/TORRENT EN NAVEGADOR)
   -------------------------------------------------------------------------- */
export async function checkTorrServer(baseUrl) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return { ok: false, message: 'No configurado.' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${clean}/echo`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const text = await res.text();
      return { ok: true, message: `Conectado (${text.trim() || 'TorrServer activo'}).` };
    }
    return { ok: false, message: `El servidor respondió HTTP ${res.status}.` };
  } catch {
    return {
      ok: false,
      message:
        'No se pudo conectar con TorrServer. Verifica que esté iniciado y permita CORS.',
    };
  }
}

export function buildTorrServerStreamUrl(baseUrl, stream) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  const link = stream.magnetUrl || (stream.infoHash ? `magnet:?xt=urn:btih:${stream.infoHash}` : '');
  if (!link) return '';
  const index = stream.fileIdx !== null && stream.fileIdx !== undefined ? Number(stream.fileIdx) + 1 : 1;
  return `${clean}/stream/video?link=${encodeURIComponent(link)}&index=${index}&play`;
}
