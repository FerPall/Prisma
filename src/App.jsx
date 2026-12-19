import React, { useCallback, useEffect, useState } from 'react';
import Navbar from './components/Navbar.jsx';
import MediaCard from './components/MediaCard.jsx';
import DetailModal from './components/DetailModal.jsx';
import VideoPlayer from './components/VideoPlayer.jsx';
import AddonsView from './components/AddonsView.jsx';
import SettingsView from './components/SettingsView.jsx';
import {
  buildTorrServerStreamUrl,
  fetchAllCatalogRows,
  fetchStreams,
  fetchSubtitles,
  searchCatalogs,
} from './services/stremio.js';
import {
  getAddons,
  getFavorites,
  getHistory,
  getOrCreateProfile,
  getPreferences,
  removeHistoryItem,
  savePreferences,
  toggleFavorite,
} from './services/storage.js';

export default function App() {
  const [profile, setProfile] = useState(() => getOrCreateProfile());
  const [preferences, setPreferences] = useState(() => getPreferences());
  const [addons, setAddons] = useState(() => getAddons());
  const [favorites, setFavorites] = useState(() => getFavorites());
  const [history, setHistory] = useState(() => getHistory());

  const [activeTab, setActiveTab] = useState('home');
  const [contentFilter, setContentFilter] = useState('all'); // 'all' | 'series' | 'movie'
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [catalogRows, setCatalogRows] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [selectedItem, setSelectedItem] = useState(null);
  const [playerSession, setPlayerSession] = useState(null);

  useEffect(() => {
    document.body.classList.remove('theme-glass-full', 'theme-glass-light', 'theme-glass-eco');
    document.body.classList.add(preferences.theme || 'theme-glass-full');
  }, [preferences.theme]);

  const refreshLocalState = useCallback(() => {
    setProfile(getOrCreateProfile());
    setPreferences(getPreferences());
    setAddons(getAddons());
    setFavorites(getFavorites());
    setHistory(getHistory());
  }, []);

  // Cargar múltiples filas de catálogos desde los addons activos (sin precarga)
  const loadSeriesCatalogs = useCallback(async () => {
    const active = getAddons({ activeOnly: true });
    if (active.length === 0) {
      setCatalogRows([]);
      return;
    }
    setLoadingCatalog(true);
    try {
      const rows = await fetchAllCatalogRows({
        contentTypeFilter: contentFilter,
        maxRows: 6,
      });
      setCatalogRows(rows);
    } finally {
      setLoadingCatalog(false);
    }
  }, [contentFilter]);

  useEffect(() => {
    loadSeriesCatalogs();
  }, [addons, loadSeriesCatalogs]);

  // Búsqueda con debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      const res = await searchCatalogs(q, contentFilter);
      setSearchResults(res);
      setSearching(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, contentFilter]);

  const handleToggleFavorite = (item) => {
    const { favorites: next } = toggleFavorite(item);
    setFavorites(next);
  };

  const handlePreferencesChange = (patch) => {
    const next = savePreferences(patch);
    setPreferences(next);
  };

  const handleRemoveHistory = (h) => {
    const next = removeHistoryItem(h.itemId, h.season, h.episode);
    setHistory(next);
  };

  const handleNavigateEpisode = async (direction) => {
    if (!playerSession?.episode || !playerSession?.allEpisodes?.length) return;
    const { item, episode, allEpisodes } = playerSession;
    const idx = allEpisodes.findIndex(
      (e) => e.season === episode.season && e.episode === episode.episode
    );
    const target = allEpisodes[idx + direction];
    if (!target) return;

    const targetId = target.id || `${item.id}:${target.season}:${target.episode}`;
    const [streams, subtitles] = await Promise.all([
      fetchStreams('series', targetId, {
        userLangPref: preferences?.language || 'es-ES',
        preferredQuality: preferences?.preferredQuality || 'auto',
      }),
      fetchSubtitles('series', targetId),
    ]);

    const playable = streams.find((s) => s.playableInBrowser && s.url);
    const torrUrl = String(preferences?.torrserverUrl || '').trim();
    const torrent = !playable ? streams.find((s) => s.kind === 'torrent') : null;
    const useRemote = Boolean(
      torrent && torrUrl && preferences?.torrentMode === 'remote'
    );

    if (playable || torrent) {
      setPlayerSession({
        item,
        episode: target,
        stream: playable || (useRemote
          ? {
              ...torrent,
              kind: 'direct',
              url: buildTorrServerStreamUrl(torrUrl, torrent),
            }
          : torrent),
        subtitles,
        viaTorrServer: useRemote,
        torrentEngine: playable ? 'direct' : useRemote ? 'remote' : 'webtorrent',
        allEpisodes,
        hasPrev: idx + direction > 0,
        hasNext: idx + direction < allEpisodes.length - 1,
      });
    } else {
      setPlayerSession(null);
      setSelectedItem(item);
    }
  };

  const favIds = new Set(favorites.map((f) => f.id));
  const historyMap = new Map();
  history.forEach((h) => {
    if (!historyMap.has(h.itemId)) historyMap.set(h.itemId, h);
  });

  const heroItem = catalogRows[0]?.items?.[0] || favorites[0] || null;
  const isSearching = searchQuery.trim().length > 0;
  const hasActiveAddons = addons.some((a) => a.isActive);

  return (
    <div className="app-shell">
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        profile={profile}
      />

      <main className="app-main">
        {activeTab === 'home' && (
          <>
            {hasActiveAddons && (
              <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
                {[
                  { id: 'all', label: 'Todo' },
                  { id: 'series', label: 'Series' },
                  { id: 'movie', label: 'Películas' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`btn btn-sm ${contentFilter === f.id ? 'btn-primary' : ''}`}
                    onClick={() => setContentFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {isSearching ? (
              <section className="section-block">
                <div className="section-header">
                  <h1 className="section-title">
                    Resultados para &ldquo;{searchQuery.trim()}&rdquo;
                  </h1>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSearchQuery('')}
                  >
                    Limpiar
                  </button>
                </div>
                {searching ? (
                  <p style={{ color: 'var(--text-secondary)' }}>Buscando en tus fuentes activas...</p>
                ) : searchResults.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-state-icon">🔍</div>
                    <h2>Sin resultados</h2>
                    <p>
                      No se encontraron coincidencias en tus fuentes activas. Asegúrate de tener
                      añadido un addon con catálogo y búsqueda en la pestaña <strong>Fuentes</strong>.
                    </p>
                  </div>
                ) : (
                  <div className="media-grid">
                    {searchResults.map((item) => (
                      <MediaCard
                        key={item.id}
                        item={item}
                        isFav={favIds.has(item.id)}
                        progress={historyMap.get(item.id)}
                        onSelect={setSelectedItem}
                        onToggleFavorite={handleToggleFavorite}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <>
                {!hasActiveAddons && favorites.length === 0 && history.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-state-icon">🎬</div>
                    <h2>Tu biblioteca de series está vacía</h2>
                    <p>
                      Prisma no precarga ningún catálogo ni descarga series automáticamente. Añade
                      tus propias URLs de addons compatibles para empezar a explorar y ver series
                      desde este dispositivo.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setActiveTab('addons')}
                    >
                      + Añadir primera fuente por URL
                    </button>
                  </div>
                ) : (
                  <>
                    {heroItem && (
                      <section
                        className="hero"
                        style={
                          heroItem.background || heroItem.poster
                            ? {
                                backgroundImage: `url("${heroItem.background || heroItem.poster}")`,
                              }
                            : undefined
                        }
                      >
                        <div className="hero-content">
                          <div className="hero-badges">
                            <span className="badge badge-primary">
                              {heroItem.type === 'series' ? 'Serie destacada' : 'Destacado'}
                            </span>
                            {heroItem.year && <span className="badge">{heroItem.year}</span>}
                            {heroItem.rating && (
                              <span className="badge badge-amber">★ {heroItem.rating}</span>
                            )}
                          </div>
                          <h1 className="hero-title">{heroItem.title}</h1>
                          {heroItem.description && (
                            <p className="hero-desc">{heroItem.description}</p>
                          )}
                          <div className="hero-actions">
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => setSelectedItem(heroItem)}
                            >
                              Ver episodios y fuentes
                            </button>
                            <button
                              type="button"
                              className="btn"
                              onClick={() => handleToggleFavorite(heroItem)}
                            >
                              {favIds.has(heroItem.id) ? '♥ En favoritos' : '♡ Favorito'}
                            </button>
                          </div>
                        </div>
                      </section>
                    )}

                    {history.length > 0 && (
                      <section className="section-block">
                        <div className="section-header">
                          <h2 className="section-title">Continuar viendo</h2>
                        </div>
                        <div className="media-row">
                          {history.slice(0, 12).map((h) => (
                            <div
                              key={`${h.itemId}-${h.season}-${h.episode}`}
                              style={{ position: 'relative' }}
                            >
                              <MediaCard
                                item={{
                                  id: h.itemId,
                                  type: h.type,
                                  title: h.title,
                                  poster: h.poster,
                                }}
                                isFav={favIds.has(h.itemId)}
                                progress={h}
                                onSelect={setSelectedItem}
                                onToggleFavorite={handleToggleFavorite}
                              />
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  position: 'absolute',
                                  bottom: 54,
                                  right: 6,
                                  padding: '2px 7px',
                                  minHeight: 24,
                                  fontSize: '0.72rem',
                                  background: 'rgba(6,8,13,0.85)',
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveHistory(h);
                                }}
                                title="Quitar del historial"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {favorites.length > 0 && (
                      <section className="section-block">
                        <div className="section-header">
                          <h2 className="section-title">Mis favoritos</h2>
                        </div>
                        <div className="media-row">
                          {favorites.map((item) => (
                            <MediaCard
                              key={item.id}
                              item={item}
                              isFav={true}
                              progress={historyMap.get(item.id)}
                              onSelect={setSelectedItem}
                              onToggleFavorite={handleToggleFavorite}
                            />
                          ))}
                        </div>
                      </section>
                    )}

                    {loadingCatalog && catalogRows.length === 0 ? (
                      <p style={{ color: 'var(--text-secondary)' }}>
                        Cargando catálogos desde tus fuentes...
                      </p>
                    ) : catalogRows.length === 0 && hasActiveAddons ? (
                      <div className="alert alert-info">
                        Ninguno de tus addons activos ha devuelto un catálogo para este filtro.
                      </div>
                    ) : (
                      catalogRows.map((row) => (
                        <section key={row.key} className="section-block">
                          <div className="section-header">
                            <div>
                              <h2 className="section-title">{row.title}</h2>
                              <p className="section-subtitle">
                                {row.type === 'series' ? 'Series' : 'Películas'} · {row.addonName}
                              </p>
                            </div>
                          </div>
                          <div className="media-row">
                            {row.items.map((item) => (
                              <MediaCard
                                key={`${row.key}-${item.id}`}
                                item={item}
                                isFav={favIds.has(item.id)}
                                progress={historyMap.get(item.id)}
                                onSelect={setSelectedItem}
                                onToggleFavorite={handleToggleFavorite}
                              />
                            ))}
                          </div>
                        </section>
                      ))
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}

        {activeTab === 'favorites' && (
          <section className="section-block">
            <div className="section-header">
              <h1 className="section-title">Mis favoritos ({favorites.length})</h1>
            </div>
            {favorites.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-icon">♡</div>
                <h2>Aún no tienes favoritos</h2>
                <p>
                  Marca cualquier serie con el corazón para guardarla aquí localmente en este
                  dispositivo.
                </p>
              </div>
            ) : (
              <div className="media-grid">
                {favorites.map((item) => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    isFav={true}
                    progress={historyMap.get(item.id)}
                    onSelect={setSelectedItem}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'addons' && (
          <AddonsView
            addons={addons}
            maxActive={preferences.maxActiveAddons}
            onAddonsChanged={(next) => setAddons(next)}
            onPlayMagnet={(magnetUrl) => {
              setPlayerSession({
                item: { id: magnetUrl.slice(0, 48), type: 'movie', title: 'Reproducción Magnet / P2P', poster: '' },
                episode: null,
                stream: {
                  kind: 'torrent',
                  label: 'Torrent / P2P',
                  magnetUrl,
                  resolution: 'Auto',
                },
                subtitles: [],
                viaTorrServer: Boolean(preferences.torrserverUrl && preferences.torrentMode === 'remote'),
                torrentEngine:
                  preferences.torrserverUrl && preferences.torrentMode === 'remote'
                    ? 'remote'
                    : 'webtorrent',
                allEpisodes: [],
                hasPrev: false,
                hasNext: false,
              });
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            profile={profile}
            preferences={preferences}
            onProfileChange={setProfile}
            onPreferencesChange={handlePreferencesChange}
            onDataReset={refreshLocalState}
          />
        )}
      </main>

      {selectedItem && (
        <DetailModal
          item={selectedItem}
          isFav={favIds.has(selectedItem.id)}
          preferences={preferences}
          onToggleFavorite={handleToggleFavorite}
          onClose={() => {
            setSelectedItem(null);
            setHistory(getHistory());
          }}
          onPlayStream={(session) => {
            setSelectedItem(null);
            setPlayerSession(session);
          }}
        />
      )}

      {playerSession && (
        <VideoPlayer
          session={playerSession}
          preferences={preferences}
          onClose={() => {
            setPlayerSession(null);
            setHistory(getHistory());
          }}
          onNavigateEpisode={handleNavigateEpisode}
        />
      )}
    </div>
  );
}
