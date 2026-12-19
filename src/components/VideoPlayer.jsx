import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { getItemProgress, saveProgress } from '../services/storage.js';
import { buildTorrServerStreamUrl } from '../services/stremio.js';
import {
  formatBytesPerSec,
  startRemoteTorrentStats,
  startWebTorrentPlayback,
} from '../services/torrentEngine.js';

export default function VideoPlayer({
  session,
  preferences,
  onClose,
  onNavigateEpisode,
}) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const torrentCtrlRef = useRef(null);

  const [error, setError] = useState('');
  const [playbackRate, setPlaybackRate] = useState(preferences?.defaultPlaybackRate || 1);
  const [selectedSubtitle, setSelectedSubtitle] = useState('');
  const [torrentStatus, setTorrentStatus] = useState(null);
  const [engineOverride, setEngineOverride] = useState(null); // 'webtorrent' | 'remote' | null
  const [audioTracks, setAudioTracks] = useState([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState(-1);
  const [torrentFiles, setTorrentFiles] = useState([]);
  const [selectedFileIdx, setSelectedFileIdx] = useState(session.stream?.fileIdx ?? null);

  const { item, episode, stream, subtitles = [], hasPrev, hasNext, viaTorrServer } = session;
  const torrserverUrl = String(preferences?.torrserverUrl || '').trim();
  const activeEngine =
    engineOverride ||
    (session.torrentEngine
      ? session.torrentEngine
      : viaTorrServer
        ? 'remote'
        : stream.kind === 'torrent'
          ? 'webtorrent'
          : 'direct');

  // Preseleccionar subtítulo según idioma preferido
  useEffect(() => {
    if (!subtitles.length) {
      setSelectedSubtitle('');
      return;
    }
    const pref = (preferences?.subtitleLang || 'es').toLowerCase();
    const match = subtitles.find((s) => String(s.lang || '').toLowerCase().startsWith(pref));
    setSelectedSubtitle(match ? match.url : '');
  }, [subtitles, preferences?.subtitleLang]);

  // Inicializar motor de reproducción (Directo / HLS / WebTorrent / Motor Remoto)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    setError('');
    setTorrentStatus(null);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (torrentCtrlRef.current) {
      torrentCtrlRef.current.stop();
      torrentCtrlRef.current = null;
    }

    const applySavedPosition = () => {
      const saved = getItemProgress(
        item.id,
        episode ? episode.season : null,
        episode ? episode.episode : null
      );
      if (saved && saved.lastPositionSeconds > 5) {
        const duration = video.duration;
        if (!duration || saved.lastPositionSeconds < duration - 15) {
          video.currentTime = saved.lastPositionSeconds;
        }
      }
      video.volume = preferences?.volume ?? 1;
      video.playbackRate = playbackRate;
    };

    // 1. Modo WebTorrent (WebRTC en navegador, sin instalar nada)
    if (activeEngine === 'webtorrent' && stream.magnetUrl) {
      torrentCtrlRef.current = startWebTorrentPlayback({
        magnetUrl: stream.magnetUrl,
        fileIdx: selectedFileIdx,
        videoEl: video,
        onFilesReady: (files) => setTorrentFiles(files),
        onStatus: (status) => {
          setTorrentStatus(status);
          if (status.state === 'error') {
            // En modo 'auto', recurrir automáticamente al motor remoto si está disponible
            if (
              !engineOverride &&
              preferences?.torrentMode === 'auto' &&
              torrserverUrl
            ) {
              setEngineOverride('remote');
              return;
            }
            setError(status.statusText);
          }
        },
      });
      video.addEventListener('loadedmetadata', applySavedPosition, { once: true });
      return () => {
        if (torrentCtrlRef.current) {
          torrentCtrlRef.current.stop();
          torrentCtrlRef.current = null;
        }
      };
    }

    // 2. Modo Motor Torrent Remoto (TorrServer HTTP)
    const targetUrl =
      activeEngine === 'remote' && stream.magnetUrl && torrserverUrl
        ? buildTorrServerStreamUrl(torrserverUrl, stream)
        : stream.url;

    if (!targetUrl) {
      setError('No hay una URL o enlace magnet reproducible disponible para esta fuente.');
      return;
    }

    if (activeEngine === 'remote' && torrserverUrl && stream.magnetUrl) {
      torrentCtrlRef.current = startRemoteTorrentStats({
        baseUrl: torrserverUrl,
        magnetUrl: stream.magnetUrl,
        onStatus: (status) => setTorrentStatus(status),
      });
    }

    const isHls = stream.kind === 'hls' || targetUrl.toLowerCase().includes('.m3u8');

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.loadSource(targetUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        applySavedPosition();
        if (hls.audioTracks && hls.audioTracks.length > 1) {
          setAudioTracks(hls.audioTracks.map((t, idx) => ({ id: idx, name: t.name || t.lang || `Audio ${idx + 1}` })));
          setSelectedAudioTrack(hls.audioTrack ?? 0);
        } else {
          setAudioTracks([]);
        }
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          setError(
            'No se pudo cargar el stream HLS en el navegador. Puede ser un bloqueo CORS o un enlace caído.'
          );
        }
      });
    } else {
      video.src = targetUrl;
      video.addEventListener('loadedmetadata', applySavedPosition, { once: true });
      video.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (torrentCtrlRef.current) {
        torrentCtrlRef.current.stop();
        torrentCtrlRef.current = null;
      }
    };
  }, [stream?.url, stream?.magnetUrl, activeEngine, selectedFileIdx, torrserverUrl, item.id, episode?.season, episode?.episode]);

  // Guardar progreso periódicamente
  useEffect(() => {
    const persist = () => {
      const video = videoRef.current;
      if (!video || !video.duration || Number.isNaN(video.duration)) return;
      saveProgress({
        itemId: item.id,
        type: item.type,
        title: item.title,
        poster: item.poster,
        season: episode ? episode.season : null,
        episode: episode ? episode.episode : null,
        episodeTitle: episode ? episode.title : '',
        streamUrl: stream.magnetUrl || stream.url || '',
        streamType: activeEngine,
        lastPositionSeconds: video.currentTime,
        totalDurationSeconds: video.duration,
      });
    };

    const interval = setInterval(persist, 5000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') persist();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      persist();
    };
  }, [item, episode, stream, activeEngine]);

  // Atajos de teclado
  useEffect(() => {
    const onKeyDown = (e) => {
      const video = videoRef.current;
      if (e.key === 'Escape') {
        handleClose();
        return;
      }
      if (!video) return;
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;

      if (e.key === ' ' || e.key === 'k') {
        e.preventDefault();
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      } else if (e.key === 'ArrowRight') {
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10);
      } else if (e.key === 'ArrowLeft') {
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        video.volume = Math.min(1, video.volume + 0.1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        video.volume = Math.max(0, video.volume - 0.1);
      } else if (e.key.toLowerCase() === 'm') {
        video.muted = !video.muted;
      } else if (e.key.toLowerCase() === 'f') {
        handleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleClose = () => {
    if (torrentCtrlRef.current) {
      torrentCtrlRef.current.stop();
      torrentCtrlRef.current = null;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    onClose();
  };

  const handleRateChange = (rate) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  const handleFullscreen = () => {
    const el = videoRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const isTorrent = activeEngine === 'webtorrent' || activeEngine === 'remote';

  return (
    <div className="player-overlay" role="dialog" aria-modal="true" aria-label="Reproductor">
      <div className="player-topbar">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="player-title">{item.title}</h2>
            {activeEngine === 'webtorrent' && (
              <span className="badge badge-primary">P2P · WebTorrent</span>
            )}
            {activeEngine === 'remote' && (
              <span className="badge badge-primary">P2P · Motor Remoto</span>
            )}
            {stream.resolution && stream.resolution !== 'Auto' && (
              <span className="badge badge-amber">{stream.resolution}</span>
            )}
          </div>
          {episode && (
            <div className="player-subtitle">
              Temporada {episode.season} · Episodio {episode.episode} — {episode.title}
            </div>
          )}
        </div>
        <button type="button" className="btn btn-sm" onClick={handleClose}>
          ✕ Cerrar
        </button>
      </div>

      {/* Indicador sencillo de estado Torrent/P2P */}
      {isTorrent && torrentStatus && !error && (
        <div
          style={{
            position: 'absolute',
            top: 66,
            left: 16,
            right: 16,
            zIndex: 6,
            pointerEvents: 'none',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              background: 'rgba(10, 14, 22, 0.86)',
              border: '1px solid rgba(0, 210, 255, 0.3)',
              backdropFilter: 'blur(10px)',
              borderRadius: 999,
              padding: '6px 14px',
              fontSize: '0.78rem',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              justifyContent: 'center',
            }}
          >
            <span>{torrentStatus.statusText}</span>
            <span style={{ color: 'var(--primary)' }}>Peers: {torrentStatus.peers ?? 0}</span>
            <span>{formatBytesPerSec(torrentStatus.downloadSpeed)}</span>
            {torrentStatus.progress > 0 && <span>Buffer: {torrentStatus.progress}%</span>}
          </div>
        </div>
      )}

      <div className="player-video-wrap">
        {error ? (
          <div className="empty-state" style={{ margin: '0 20px', maxWidth: 560 }}>
            <div className="empty-state-icon">⚠</div>
            <h2>No se pudo reproducir en el navegador</h2>
            <p>{error}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              {activeEngine === 'webtorrent' && torrserverUrl && stream.magnetUrl && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setEngineOverride('remote')}
                >
                  Reintentar con motor remoto
                </button>
              )}
              {activeEngine === 'remote' && stream.magnetUrl && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setEngineOverride('webtorrent')}
                >
                  Probar con WebTorrent (WebRTC)
                </button>
              )}
              {stream.url && (
                <a href={stream.url} target="_blank" rel="noreferrer" className="btn btn-primary">
                  Abrir enlace directo
                </a>
              )}
              <button type="button" className="btn" onClick={handleClose}>
                Volver
              </button>
            </div>
          </div>
        ) : (
          <video
            ref={videoRef}
            className="player-video"
            controls
            playsInline
            autoPlay
            crossOrigin="anonymous"
            onEnded={() => {
              if (hasNext && preferences?.autoplayNext) {
                onNavigateEpisode(1);
              }
            }}
            onError={() =>
              setError(
                activeEngine === 'remote'
                  ? 'El motor Torrent remoto no pudo servir este vídeo o el formato/códec no es compatible con este navegador.'
                  : activeEngine === 'webtorrent'
                    ? 'WebTorrent no pudo reproducir este archivo de vídeo en el navegador.'
                    : 'El navegador no pudo reproducir este formato o el servidor bloqueó la petición (CORS).'
              )
            }
          >
            {selectedSubtitle && (
              <track
                key={selectedSubtitle}
                src={selectedSubtitle}
                kind="subtitles"
                label="Subtítulos"
                default
              />
            )}
          </video>
        )}
      </div>

      <div className="player-footer">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {episode && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!hasPrev}
                onClick={() => onNavigateEpisode(-1)}
              >
                ⏮ Anterior
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!hasNext}
                onClick={() => onNavigateEpisode(1)}
              >
                Siguiente ⏭
              </button>
            </>
          )}
          {stream.magnetUrl && torrserverUrl && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                setEngineOverride(activeEngine === 'webtorrent' ? 'remote' : 'webtorrent')
              }
            >
              Cambiar a {activeEngine === 'webtorrent' ? 'Motor Remoto' : 'WebTorrent'}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {torrentFiles.length > 1 && activeEngine === 'webtorrent' && (
            <select
              className="select"
              style={{ maxWidth: 200, minWidth: 120, height: 34, padding: '0 8px' }}
              value={selectedFileIdx ?? ''}
              onChange={(e) => setSelectedFileIdx(Number(e.target.value))}
              aria-label="Archivo del torrent"
            >
              {torrentFiles.map((f) => (
                <option key={f.idx} value={f.idx}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
          {audioTracks.length > 1 && (
            <select
              className="select"
              style={{ minWidth: 110, height: 34, padding: '0 8px' }}
              value={selectedAudioTrack}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setSelectedAudioTrack(idx);
                if (hlsRef.current) hlsRef.current.audioTrack = idx;
              }}
              aria-label="Pista de audio"
            >
              {audioTracks.map((t) => (
                <option key={t.id} value={t.id}>
                  Audio: {t.name}
                </option>
              ))}
            </select>
          )}
          {subtitles.length > 0 && (
            <select
              className="select"
              style={{ minWidth: 120, height: 34, padding: '0 8px' }}
              value={selectedSubtitle}
              onChange={(e) => setSelectedSubtitle(e.target.value)}
              aria-label="Subtítulos"
            >
              <option value="">Subtítulos: No</option>
              {subtitles.map((sub, i) => (
                <option key={`${sub.id}-${i}`} value={sub.url}>
                  {sub.lang.toUpperCase()} · {sub.addonName}
                </option>
              ))}
            </select>
          )}

          <select
            className="select"
            style={{ minWidth: 82, height: 34, padding: '0 8px' }}
            value={playbackRate}
            onChange={(e) => handleRateChange(Number(e.target.value))}
            aria-label="Velocidad de reproducción"
          >
            <option value={0.75}>0.75x</option>
            <option value={1}>1x</option>
            <option value={1.25}>1.25x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>

          <button type="button" className="btn btn-sm" onClick={handleFullscreen}>
            ⛶ Pantalla completa
          </button>
        </div>
      </div>
    </div>
  );
}
