import React, { useEffect, useMemo, useState } from 'react';
import {
  buildTorrServerStreamUrl,
  fetchMeta,
  fetchStreams,
  fetchSubtitles,
  groupEpisodesBySeason,
} from '../services/stremio.js';
import { getItemProgress } from '../services/storage.js';

export default function DetailModal({
  item,
  isFav,
  preferences,
  onToggleFavorite,
  onClose,
  onPlayStream,
}) {
  const [meta, setMeta] = useState(item);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [activeEpisode, setActiveEpisode] = useState(null);
  const [streams, setStreams] = useState([]);
  const [subtitles, setSubtitles] = useState([]);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [streamFilter, setStreamFilter] = useState('all'); // 'all' | 'direct' | 'torrent' | resolution
  const [copiedId, setCopiedId] = useState('');

  const torrserverUrl = String(preferences?.torrserverUrl || '').trim();
  const defaultTorrentEngine =
    preferences?.torrentMode === 'remote' && torrserverUrl
      ? 'remote'
      : 'webtorrent';

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setMeta(item);
    setActiveEpisode(null);
    setStreams([]);
    setSubtitles([]);
    setLoadingMeta(true);

    fetchMeta(item.type || 'series', item.id)
      .then((res) => {
        if (cancelled) return;
        if (res) {
          setMeta({ ...item, ...res });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item.id, item.type]);

  const seasons = useMemo(() => groupEpisodesBySeason(meta?.videos || []), [meta?.videos]);

  useEffect(() => {
    if (seasons.length > 0 && !seasons.some((s) => s.season === selectedSeason)) {
      setSelectedSeason(seasons[0].season);
    }
  }, [seasons, selectedSeason]);

  const currentSeasonObj = seasons.find((s) => s.season === selectedSeason) || seasons[0];
  const allEpisodes = useMemo(() => seasons.flatMap((s) => s.episodes), [seasons]);

  const loadStreamsFor = async (targetType, targetId, episodeObj = null) => {
    setActiveEpisode(episodeObj);
    setLoadingStreams(true);
    setStreams([]);
    setSubtitles([]);

    const [list, subs] = await Promise.all([
      fetchStreams(targetType, targetId, {
        userLangPref: preferences?.language || 'es-ES',
        preferredQuality: preferences?.preferredQuality || 'auto',
      }),
      fetchSubtitles(targetType, targetId),
    ]);
    setStreams(list);
    setSubtitles(subs);
    setLoadingStreams(false);
  };

  const availableResolutions = useMemo(() => {
    const set = new Set();
    streams.forEach((s) => {
      if (s.resolution && s.resolution !== 'Auto') set.add(s.resolution);
    });
    return Array.from(set);
  }, [streams]);

  const filteredStreams = useMemo(() => {
    if (streamFilter === 'all') return streams;
    if (streamFilter === 'direct') return streams.filter((s) => s.playableInBrowser);
    if (streamFilter === 'torrent') return streams.filter((s) => s.kind === 'torrent');
    return streams.filter((s) => s.resolution === streamFilter);
  }, [streams, streamFilter]);

  const handlePlay = (stream, chosenEngine = null) => {
    let hasPrev = false;
    let hasNext = false;
    if (activeEpisode) {
      const idx = allEpisodes.findIndex(
        (e) => e.season === activeEpisode.season && e.episode === activeEpisode.episode
      );
      hasPrev = idx > 0;
      hasNext = idx >= 0 && idx < allEpisodes.length - 1;
    }

    const isRemote = chosenEngine === 'remote';
    const finalStream = isRemote
      ? {
          ...stream,
          kind: 'direct',
          url: buildTorrServerStreamUrl(torrserverUrl, stream),
        }
      : stream;

    onPlayStream({
      item: meta,
      episode: activeEpisode,
      stream: finalStream,
      subtitles,
      viaTorrServer: isRemote,
      torrentEngine: chosenEngine,
      allEpisodes,
      hasPrev,
      hasNext,
    });
  };

  const copyText = async (text, id) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 2000);
    } catch {
      // Silencio si el portapapeles no está disponible
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={meta?.title || 'Detalles'}
    >
      <div className="modal-panel">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">
          ✕
        </button>

        <div
          className="detail-banner"
          style={
            meta?.background
              ? { backgroundImage: `url("${meta.background}")` }
              : undefined
          }
        >
          {meta?.poster && (
            <img src={meta.poster} alt={meta.title} className="detail-poster" />
          )}
          <div className="detail-info">
            <div className="hero-badges">
              <span className="badge badge-primary">
                {meta?.type === 'series' ? 'Serie' : 'Película'}
              </span>
              {meta?.year && <span className="badge">{meta.year}</span>}
              {meta?.rating && <span className="badge badge-amber">★ {meta.rating}</span>}
              {meta?.runtime && <span className="badge">{meta.runtime}</span>}
              {meta?.country && <span className="badge">{meta.country}</span>}
            </div>
            <h2 className="detail-title">{meta?.title}</h2>
            {meta?.genres?.length > 0 && (
              <div style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)' }}>
                {meta.genres.join(' · ')}
              </div>
            )}
            <p className="detail-desc">
              {meta?.description ||
                (loadingMeta ? 'Cargando metadatos...' : 'Sin sinopsis disponible.')}
            </p>
            {(meta?.director?.length > 0 || meta?.cast?.length > 0) && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 14 }}>
                {meta.director?.length > 0 && (
                  <div>
                    <strong>Dirección:</strong> {meta.director.slice(0, 3).join(', ')}
                  </div>
                )}
                {meta.cast?.length > 0 && (
                  <div>
                    <strong>Reparto:</strong> {meta.cast.slice(0, 5).join(', ')}
                  </div>
                )}
              </div>
            )}
            <div className="hero-actions">
              {meta?.type !== 'series' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => loadStreamsFor(meta.type || 'movie', meta.id, null)}
                >
                  ▶ Buscar fuentes
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => onToggleFavorite(meta)}
              >
                {isFav ? '♥ En favoritos' : '♡ Añadir a favoritos'}
              </button>
            </div>
          </div>
        </div>

        <div className="detail-body">
          {(activeEpisode || loadingStreams || streams.length > 0) && (
            <div className="panel" style={{ marginBottom: 22 }}>
              <div className="section-header" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                <div>
                  <h3 className="section-title" style={{ fontSize: '1.05rem' }}>
                    {activeEpisode
                      ? `Fuentes · T${activeEpisode.season} E${activeEpisode.episode} — ${activeEpisode.title}`
                      : 'Fuentes disponibles'}
                  </h3>
                  <p className="section-subtitle">
                    Prioridad actual: <strong>{preferences?.language || 'es-ES'}</strong>
                    {subtitles.length > 0 ? ` · ${subtitles.length} subtítulos encontrados` : ''}
                    {torrserverUrl ? ' · TorrServer activo para P2P integrado' : ''}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${streamFilter === 'all' ? 'btn-primary' : ''}`}
                    onClick={() => setStreamFilter('all')}
                  >
                    Todas ({streams.length})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${streamFilter === 'direct' ? 'btn-primary' : ''}`}
                    onClick={() => setStreamFilter('direct')}
                  >
                    Directos / HLS
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${streamFilter === 'torrent' ? 'btn-primary' : ''}`}
                    onClick={() => setStreamFilter('torrent')}
                  >
                    Torrent / P2P
                  </button>
                  {availableResolutions.map((res) => (
                    <button
                      key={res}
                      type="button"
                      className={`btn btn-sm ${streamFilter === res ? 'btn-primary' : ''}`}
                      onClick={() => setStreamFilter(res)}
                    >
                      {res}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setActiveEpisode(null);
                      setStreams([]);
                    }}
                  >
                    Cerrar
                  </button>
                </div>
              </div>

              {loadingStreams ? (
                <p style={{ color: 'var(--text-secondary)' }}>
                  Buscando streams en tus addons activos...
                </p>
              ) : filteredStreams.length === 0 ? (
                <div className="alert alert-info">
                  No hay streams con el filtro seleccionado. Asegúrate de tener un addon de{' '}
                  <code>stream</code> activo en <strong>Fuentes</strong>.
                </div>
              ) : (
                <div className="stream-list">
                  {filteredStreams.map((s, idx) => (
                    <div key={`${s.addonName}-${idx}`} className="stream-item">
                      <div className="stream-item-info">
                        <div className="hero-badges" style={{ marginBottom: 6 }}>
                          <span
                            className={`badge ${
                              s.playableInBrowser || (torrserverUrl && s.kind === 'torrent')
                                ? 'badge-green'
                                : 'badge-amber'
                            }`}
                          >
                            {s.label}
                          </span>
                          {s.languageCode !== 'unknown' && (
                            <span className="badge badge-primary">{s.languageLabel}</span>
                          )}
                          <span className="badge">{s.resolution}</span>
                          {s.seeders !== null && <span className="badge">👤 {s.seeders}</span>}
                          {s.size && <span className="badge">💾 {s.size}</span>}
                          <span className="badge">{s.addonName}</span>
                        </div>
                        <div className="stream-item-title">{s.name}</div>
                        {s.title && s.title !== s.name && (
                          <div
                            style={{
                              fontSize: '0.82rem',
                              color: 'var(--text-secondary)',
                              whiteSpace: 'pre-line',
                            }}
                          >
                            {s.title}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {s.playableInBrowser && s.url && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handlePlay(s, 'direct')}
                          >
                            ▶ Reproducir
                          </button>
                        )}
                        {s.kind === 'torrent' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handlePlay(s, defaultTorrentEngine)}
                          >
                            ▶ Reproducir ({defaultTorrentEngine === 'remote' ? 'P2P Remoto' : 'WebTorrent'})
                          </button>
                        )}
                        {s.kind === 'torrent' && torrserverUrl && defaultTorrentEngine !== 'remote' && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handlePlay(s, 'remote')}
                          >
                            Motor Remoto
                          </button>
                        )}
                        {s.magnetUrl && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => copyText(s.magnetUrl, `m-${idx}`)}
                          >
                            {copiedId === `m-${idx}` ? '✓ Copiado' : 'Copiar magnet'}
                          </button>
                        )}
                        {!s.playableInBrowser && s.externalUrl && (
                          <a
                            href={s.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm"
                          >
                            Abrir enlace
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {meta?.type === 'series' && (
            <div>
              <div className="section-header">
                <h3 className="section-title">Episodios</h3>
                {seasons.length > 0 && (
                  <select
                    className="select"
                    style={{ maxWidth: 190, height: 38 }}
                    value={selectedSeason}
                    onChange={(e) => setSelectedSeason(Number(e.target.value))}
                  >
                    {seasons.map((s) => (
                      <option key={s.season} value={s.season}>
                        Temporada {s.season} ({s.episodes.length})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {loadingMeta && seasons.length === 0 ? (
                <p style={{ color: 'var(--text-secondary)' }}>
                  Cargando temporadas y episodios...
                </p>
              ) : seasons.length === 0 ? (
                <div className="alert alert-info">
                  No hay episodios cargados para esta serie. Asegúrate de tener un addon de
                  metadatos (<code>meta</code>) activo en <strong>Fuentes</strong>.
                </div>
              ) : (
                <div className="episode-list">
                  {currentSeasonObj.episodes.map((ep) => {
                    const prog = getItemProgress(meta.id, ep.season, ep.episode);
                    const pct =
                      prog && prog.totalDurationSeconds > 0
                        ? Math.min(
                            100,
                            Math.round((prog.lastPositionSeconds / prog.totalDurationSeconds) * 100)
                          )
                        : 0;

                    return (
                      <div
                        key={ep.id || `${ep.season}-${ep.episode}`}
                        className="episode-card"
                        onClick={() =>
                          loadStreamsFor(
                            'series',
                            ep.id || `${meta.id}:${ep.season}:${ep.episode}`,
                            ep
                          )
                        }
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          loadStreamsFor(
                            'series',
                            ep.id || `${meta.id}:${ep.season}:${ep.episode}`,
                            ep
                          )
                        }
                      >
                        <div className="episode-num">{ep.episode}</div>
                        <div className="episode-main">
                          <div className="episode-title">
                            {ep.title}
                            {pct > 0 && (
                              <span
                                style={{
                                  color: 'var(--primary)',
                                  fontSize: '0.78rem',
                                  marginLeft: 8,
                                }}
                              >
                                {pct}% visto
                              </span>
                            )}
                          </div>
                          {ep.overview && <div className="episode-overview">{ep.overview}</div>}
                        </div>
                        <span className="btn btn-sm">Fuentes</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
