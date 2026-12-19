import React, { useState } from 'react';
import { fetchManifest, getAddonCapabilities } from '../services/stremio.js';
import { cacheClear, removeAddon, setAddonActive, upsertAddon } from '../services/storage.js';
import { normalizeMagnet } from '../services/torrentEngine.js';

export default function AddonsView({ addons, maxActive, onAddonsChanged, onPlayMagnet }) {
  const [url, setUrl] = useState('');
  const [magnetInput, setMagnetInput] = useState('');
  const [magnetError, setMagnetError] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setMessage(null);
    try {
      const manifestData = await fetchManifest(url);
      const activeCount = addons.filter((a) => a.isActive).length;
      const shouldActivate = activeCount < maxActive;
      const next = upsertAddon({ ...manifestData, isActive: shouldActivate });
      onAddonsChanged(next);
      setUrl('');
      setMessage({
        type: 'success',
        text: shouldActivate
          ? `Addon "${manifestData.name}" añadido y activado correctamente.`
          : `Addon "${manifestData.name}" añadido como inactivo (límite de ${maxActive} activos alcanzado).`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err.message || 'No se pudo añadir la URL.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = (addon) => {
    setMessage(null);
    try {
      const next = setAddonActive(addon.id, !addon.isActive);
      onAddonsChanged(next);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const handleRemove = (addon) => {
    const next = removeAddon(addon.id);
    onAddonsChanged(next);
    setMessage({ type: 'info', text: `Addon "${addon.name}" eliminado de este dispositivo.` });
  };

  const handleClearCache = () => {
    cacheClear();
    setMessage({ type: 'info', text: 'Caché temporal de catálogos, metadatos y streams limpiada.' });
  };

  const activeCount = addons.filter((a) => a.isActive).length;

  return (
    <section className="section-block">
      <div className="section-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1 className="section-title">Fuentes y Addons (URL)</h1>
          <p className="section-subtitle">
            Prisma no precarga ningún catálogo. Añade aquí tus propias URLs de{' '}
            <code>manifest.json</code> (o enlaces <code>stremio://</code>).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="badge badge-primary">
            {activeCount} / {maxActive} activos
          </span>
          <button type="button" className="btn btn-sm" onClick={handleClearCache}>
            Limpiar caché
          </button>
        </div>
      </div>

      <div className="panel">
        <form onSubmit={handleAdd}>
          <label className="field-label" htmlFor="addonUrlInput">
            URL del manifiesto del addon
          </label>
          <div className="form-row">
            <input
              id="addonUrlInput"
              type="text"
              className="input"
              placeholder="https://ejemplo.com/manifest.json"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={loading || !url.trim()}>
              {loading ? 'Validando...' : '+ Añadir fuente'}
            </button>
          </div>
        </form>

        {message && <div className={`alert alert-${message.type}`}>{message.text}</div>}

        <div className="alert alert-info">
          <strong>Nota web (CORS):</strong> Como esta versión funciona directamente en tu navegador
          sin servidor intermedio, los addons remotos deben permitir peticiones CORS.
        </div>
      </div>

      {onPlayMagnet && (
        <div className="panel">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setMagnetError('');
              const normalized = normalizeMagnet(magnetInput);
              if (!normalized) {
                setMagnetError('Introduce un enlace magnet:? válido o un infoHash de 40 caracteres.');
                return;
              }
              onPlayMagnet(normalized);
            }}
          >
            <label className="field-label" htmlFor="magnetPlayInput">
              Reproducir enlace Magnet / InfoHash directamente dentro de Prisma
            </label>
            <div className="form-row">
              <input
                id="magnetPlayInput"
                type="text"
                className="input"
                placeholder="magnet:?xt=urn:btih:..."
                value={magnetInput}
                onChange={(e) => setMagnetInput(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!magnetInput.trim()}
              >
                ▶ Reproducir en Prisma
              </button>
            </div>
            {magnetError && <div className="alert alert-error">{magnetError}</div>}
          </form>
        </div>
      )}

      <div className="panel">
        <h2 className="section-title" style={{ fontSize: '1.08rem', marginBottom: 14 }}>
          Fuentes instaladas en este dispositivo ({addons.length})
        </h2>

        {addons.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            Todavía no has añadido ninguna fuente. Pega una URL arriba para empezar.
          </p>
        ) : (
          addons.map((addon) => {
            const caps = getAddonCapabilities(addon.manifest);
            return (
              <div key={addon.id} className="addon-card">
                <div className="addon-card-info">
                  <div className="addon-card-title">
                    <span>{addon.name}</span>
                    <span className="badge">v{addon.version}</span>
                    <span className={`badge ${addon.isActive ? 'badge-green' : ''}`}>
                      {addon.isActive ? 'Activo' : 'Inactivo'}
                    </span>
                    {caps.map((cap) => (
                      <span key={cap} className="badge badge-primary">
                        {cap}
                      </span>
                    ))}
                  </div>
                  {addon.description && (
                    <div
                      style={{
                        fontSize: '0.86rem',
                        color: 'var(--text-secondary)',
                        marginTop: 4,
                      }}
                    >
                      {addon.description}
                    </div>
                  )}
                  <div className="addon-card-url">{addon.transportUrl}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleToggle(addon)}
                  >
                    {addon.isActive ? 'Desactivar' : 'Activar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleRemove(addon)}
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
