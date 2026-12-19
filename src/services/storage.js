/**
 * Almacenamiento local para Prisma Web.
 * - Un único perfil automático por dispositivo/navegador (sin registro ni login).
 * - Sin catálogo ni addons precargados.
 * - Persistencia en localStorage + caché temporal con TTL en sessionStorage.
 */

const KEYS = {
  PROFILE: 'prisma_web_profile_v1',
  ADDONS: 'prisma_web_addons_v1',
  FAVORITES: 'prisma_web_favorites_v1',
  HISTORY: 'prisma_web_history_v1',
  PREFERENCES: 'prisma_web_preferences_v1',
};

const CACHE_PREFIX = 'prisma_web_cache_v1:';

const DEFAULT_PREFERENCES = {
  language: 'es-ES',
  subtitleLang: 'es',
  theme: 'theme-glass-full',
  volume: 1,
  autoplayNext: true,
  defaultPlaybackRate: 1,
  maxActiveAddons: 5,
  preferredQuality: 'auto',
  torrentMode: 'webtorrent', // 'webtorrent' (prioritario, sin servidor) | 'auto' | 'remote' (solo nube online)
  torrserverUrl: import.meta?.env?.VITE_TORRSERVER_URL || '',
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('[Prisma Storage] Error al guardar:', key, err);
  }
}

function generateDeviceId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'dev-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
}

/* --------------------------------------------------------------------------
   CACHÉ CON TTL (sessionStorage) — Equivalente a app/stremio/cache_manager.py
   -------------------------------------------------------------------------- */
export function cacheGet(namespace, key) {
  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${namespace}:${key}`);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || Date.now() > entry.expiresAt) {
      sessionStorage.removeItem(`${CACHE_PREFIX}${namespace}:${key}`);
      return null;
    }
    return entry.value;
  } catch {
    return null;
  }
}

export function cacheSet(namespace, key, value, ttlSeconds = 900) {
  try {
    const entry = {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    };
    sessionStorage.setItem(`${CACHE_PREFIX}${namespace}:${key}`, JSON.stringify(entry));
  } catch {
    // Si sessionStorage está lleno, omitimos la caché sin interrumpir la app
  }
}

export function cacheClear(namespace = null) {
  try {
    const prefix = namespace ? `${CACHE_PREFIX}${namespace}:` : CACHE_PREFIX;
    const toRemove = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(prefix)) toRemove.push(k);
    }
    toRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Ignorar errores de almacenamiento
  }
}

/* --------------------------------------------------------------------------
   PERFIL AUTOMÁTICO ÚNICO POR DISPOSITIVO
   -------------------------------------------------------------------------- */
export function getOrCreateProfile() {
  let profile = readJson(KEYS.PROFILE, null);
  if (!profile || !profile.id) {
    profile = {
      id: generateDeviceId(),
      name: 'Mi Dispositivo',
      avatar: 'user',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    writeJson(KEYS.PROFILE, profile);
  }
  return profile;
}

export function updateProfile(patch) {
  const current = getOrCreateProfile();
  const next = {
    ...current,
    ...patch,
    id: current.id,
    updatedAt: new Date().toISOString(),
  };
  writeJson(KEYS.PROFILE, next);
  return next;
}

/* --------------------------------------------------------------------------
   PREFERENCIAS
   -------------------------------------------------------------------------- */
export function getPreferences() {
  return { ...DEFAULT_PREFERENCES, ...readJson(KEYS.PREFERENCES, {}) };
}

export function savePreferences(patch) {
  const next = { ...getPreferences(), ...patch };
  writeJson(KEYS.PREFERENCES, next);
  return next;
}

/* --------------------------------------------------------------------------
   ADDONS (STREMIO-COMPATIBLES) — EMPIEZA VACÍO, SIN PRECARGA
   -------------------------------------------------------------------------- */
export function getAddons({ activeOnly = false } = {}) {
  const list = readJson(KEYS.ADDONS, []);
  if (!Array.isArray(list)) return [];
  return activeOnly ? list.filter((a) => a.isActive) : list;
}

export function upsertAddon(addon) {
  const list = getAddons();
  const idx = list.findIndex((a) => a.id === addon.id);
  const record = {
    id: addon.id,
    name: addon.name || 'Addon',
    version: addon.version || '1.0.0',
    description: addon.description || '',
    transportUrl: addon.transportUrl,
    baseUrl: addon.baseUrl || addon.transportUrl.replace(/\/manifest\.json(\?.*)?$/i, ''),
    manifest: addon.manifest || {},
    isActive: addon.isActive !== undefined ? Boolean(addon.isActive) : true,
    createdAt: addon.createdAt || new Date().toISOString(),
  };
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record };
  } else {
    list.push(record);
  }
  writeJson(KEYS.ADDONS, list);
  cacheClear('catalog');
  return list;
}

export function setAddonActive(addonId, isActive) {
  const prefs = getPreferences();
  const list = getAddons();
  if (isActive) {
    const otherActive = list.filter((a) => a.isActive && a.id !== addonId);
    if (otherActive.length >= prefs.maxActiveAddons) {
      throw new Error(
        `Límite alcanzado: máximo ${prefs.maxActiveAddons} addons activos para mantener un rendimiento óptimo.`
      );
    }
  }
  const next = list.map((a) => (a.id === addonId ? { ...a, isActive: Boolean(isActive) } : a));
  writeJson(KEYS.ADDONS, next);
  cacheClear('catalog');
  return next;
}

export function removeAddon(addonId) {
  const next = getAddons().filter((a) => a.id !== addonId);
  writeJson(KEYS.ADDONS, next);
  cacheClear();
  return next;
}

/* --------------------------------------------------------------------------
   FAVORITOS
   -------------------------------------------------------------------------- */
export function getFavorites() {
  const list = readJson(KEYS.FAVORITES, []);
  return Array.isArray(list) ? list : [];
}

export function isFavorite(itemId) {
  return getFavorites().some((f) => f.id === itemId);
}

export function toggleFavorite(item) {
  const list = getFavorites();
  const exists = list.some((f) => f.id === item.id);
  let next;
  if (exists) {
    next = list.filter((f) => f.id !== item.id);
  } else {
    next = [
      {
        id: item.id,
        type: item.type || 'series',
        title: item.title || item.name || 'Sin título',
        poster: item.poster || '',
        background: item.background || '',
        description: item.description || '',
        year: item.year || '',
        genres: Array.isArray(item.genres) ? item.genres : [],
        rating: item.rating || '',
        createdAt: new Date().toISOString(),
      },
      ...list,
    ];
  }
  writeJson(KEYS.FAVORITES, next);
  return { favorites: next, isFavorite: !exists };
}

/* --------------------------------------------------------------------------
   HISTORIAL Y PROGRESO ("CONTINUAR VIENDO")
   -------------------------------------------------------------------------- */
export function getHistory() {
  const list = readJson(KEYS.HISTORY, []);
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

export function getItemProgress(itemId, season = null, episode = null) {
  const list = getHistory();
  if (season !== null && episode !== null) {
    return (
      list.find(
        (h) =>
          h.itemId === itemId &&
          Number(h.season) === Number(season) &&
          Number(h.episode) === Number(episode)
      ) || null
    );
  }
  return list.find((h) => h.itemId === itemId) || null;
}

export function saveProgress(entry) {
  const list = getHistory();
  const season = entry.season ?? null;
  const episode = entry.episode ?? null;
  const idx = list.findIndex(
    (h) =>
      h.itemId === entry.itemId &&
      (h.season ?? null) === season &&
      (h.episode ?? null) === episode
  );
  const record = {
    itemId: entry.itemId,
    type: entry.type || 'series',
    title: entry.title || 'Sin título',
    poster: entry.poster || '',
    season,
    episode,
    episodeTitle: entry.episodeTitle || '',
    streamUrl: entry.streamUrl || '',
    streamType: entry.streamType || 'direct',
    lastPositionSeconds: Math.max(0, Number(entry.lastPositionSeconds) || 0),
    totalDurationSeconds: Math.max(0, Number(entry.totalDurationSeconds) || 0),
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record };
  } else {
    list.unshift(record);
  }
  writeJson(KEYS.HISTORY, list.slice(0, 100));
  return record;
}

export function removeHistoryItem(itemId, season = null, episode = null) {
  const next = getHistory().filter(
    (h) =>
      !(
        h.itemId === itemId &&
        (h.season ?? null) === (season ?? null) &&
        (h.episode ?? null) === (episode ?? null)
      )
  );
  writeJson(KEYS.HISTORY, next);
  return next;
}

/* --------------------------------------------------------------------------
   EXPORTAR / IMPORTAR / RESTABLECER DATOS LOCALES
   -------------------------------------------------------------------------- */
export function exportAllData() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: getOrCreateProfile(),
    preferences: getPreferences(),
    addons: getAddons(),
    favorites: getFavorites(),
    history: getHistory(),
  };
}

export function importAllData(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Archivo de copia de seguridad inválido.');
  }
  if (payload.profile) writeJson(KEYS.PROFILE, payload.profile);
  if (payload.preferences) writeJson(KEYS.PREFERENCES, { ...DEFAULT_PREFERENCES, ...payload.preferences });
  if (Array.isArray(payload.addons)) writeJson(KEYS.ADDONS, payload.addons);
  if (Array.isArray(payload.favorites)) writeJson(KEYS.FAVORITES, payload.favorites);
  if (Array.isArray(payload.history)) writeJson(KEYS.HISTORY, payload.history);
  cacheClear();
}

export function resetAllData() {
  Object.values(KEYS).forEach((key) => localStorage.removeItem(key));
  cacheClear();
  return getOrCreateProfile();
}
