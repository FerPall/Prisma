import React, { useState } from 'react';

export default function MediaCard({
  item,
  isFav = false,
  progress = null,
  onSelect,
  onToggleFavorite,
}) {
  const [imgError, setImgError] = useState(false);

  const percent =
    progress && progress.totalDurationSeconds > 0
      ? Math.min(100, Math.round((progress.lastPositionSeconds / progress.totalDurationSeconds) * 100))
      : 0;

  return (
    <article
      className="media-card"
      onClick={() => onSelect(item)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onSelect(item)}
    >
      <div className="media-poster-wrap">
        {item.poster && !imgError ? (
          <img
            src={item.poster}
            alt={item.title}
            className="media-poster"
            loading="lazy"
            onError={() => setImgError(true)}
          />
        ) : (
          <div className="media-poster-fallback">{item.title}</div>
        )}

        {item.rating && <span className="media-rating">★ {item.rating}</span>}

        {onToggleFavorite && (
          <button
            type="button"
            className={`media-fav-btn ${isFav ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(item);
            }}
            aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            title={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          >
            {isFav ? '♥' : '♡'}
          </button>
        )}

        {percent > 0 && (
          <div className="media-progress-track">
            <div className="media-progress-bar" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>

      <div className="media-info">
        <h3 className="media-title">{item.title}</h3>
        <div className="media-meta">
          <span>
            {progress?.season && progress?.episode
              ? `T${progress.season} · E${progress.episode}`
              : item.year || (item.type === 'series' ? 'Serie' : 'Película')}
          </span>
          {percent > 0 && <span style={{ color: 'var(--primary)' }}>{percent}%</span>}
        </div>
      </div>
    </article>
  );
}
