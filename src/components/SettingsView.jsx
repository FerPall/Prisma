import React, { useRef, useState } from 'react';
import { checkTorrServer } from '../services/stremio.js';
import {
  cacheClear,
  exportAllData,
  importAllData,
  resetAllData,
  updateProfile,
} from '../services/storage.js';

export default function SettingsView({
  profile,
  preferences,
  onProfileChange,
  onPreferencesChange,
  onDataReset,
}) {
  const [name, setName] = useState(profile?.name || 'Mi Dispositivo');
  const [torrUrl, setTorrUrl] = useState(preferences?.torrserverUrl || '');
  const [torrStatus, setTorrStatus] = useState(null);
  const [testingTorr, setTestingTorr] = useState(false);
  const [status, setStatus] = useState(null);
  const fileInputRef = useRef(null);

  const handleSaveName = (e) => {
    e.preventDefault();
    const updated = updateProfile({ name: name.trim() || 'Mi Dispositivo' });
    onProfileChange(updated);
    setStatus({ type: 'success', text: 'Nombre del dispositivo guardado localmente.' });
  };

  const handleSaveTorrServer = async (e) => {
    e.preventDefault();
    const clean = torrUrl.trim().replace(/\/+$/, '');
    onPreferencesChange({ torrserverUrl: clean });
    if (!clean) {
      setTorrStatus({
        type: 'info',
        text: 'Motor remoto desactivado. Prisma usará WebTorrent (WebRTC) directamente en el navegador.',
      });
      return;
    }
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(clean)) {
      setTorrStatus({
        type: 'error',
        text: 'Esta URL apunta a localhost (tu PC personal). Para que Prisma funcione sin depender de tu ordenador, usa un servidor remoto online con HTTPS.',
      });
      return;
    }
    setTestingTorr(true);
    setTorrStatus(null);
    const result = await checkTorrServer(clean);
    setTestingTorr(false);
    setTorrStatus({
      type: result.ok ? 'success' : 'error',
      text: result.message,
    });
  };

  const handleExport = () => {
    const data = exportAllData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prisma-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ type: 'success', text: 'Copia de seguridad descargada.' });
  };

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importAllData(JSON.parse(text));
      onDataReset();
      setStatus({ type: 'success', text: 'Datos importados correctamente en este navegador.' });
    } catch (err) {
      setStatus({ type: 'error', text: err.message || 'No se pudo importar el archivo.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleReset = () => {
    if (!window.confirm('¿Seguro que quieres borrar todos los datos locales de este dispositivo?')) {
      return;
    }
    resetAllData();
    onDataReset();
    setStatus({ type: 'info', text: 'Se han borrado todos los datos locales y se creó un perfil limpio.' });
  };

  return (
    <section className="section-block">
      <div className="section-header">
        <div>
          <h1 className="section-title">Ajustes y Perfil Local</h1>
          <p className="section-subtitle">
            Este dispositivo tiene su propio perfil automático guardado únicamente en este navegador.
          </p>
        </div>
      </div>

      {status && (
        <div className={`alert alert-${status.type}`} style={{ marginBottom: 18 }}>
          {status.text}
        </div>
      )}

      <div className="panel">
        <h2 className="section-title" style={{ fontSize: '1.08rem', marginBottom: 12 }}>
          Perfil del dispositivo
        </h2>
        <form onSubmit={handleSaveName} className="form-row">
          <input
            type="text"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre de este dispositivo"
          />
          <button type="submit" className="btn btn-primary">
            Guardar nombre
          </button>
        </form>
        <p className="section-subtitle" style={{ marginTop: 10 }}>
          ID local: <code>{profile?.id}</code> · Creado el{' '}
          {profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString('es-ES') : '-'}
        </p>
      </div>

      <div className="panel">
        <h2 className="section-title" style={{ fontSize: '1.08rem', marginBottom: 14 }}>
          Preferencias de interfaz, idioma y reproducción
        </h2>
        <div className="settings-grid">
          <div>
            <label className="field-label" htmlFor="themeSelect">
              Estilo visual (Liquid Glass)
            </label>
            <select
              id="themeSelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.theme}
              onChange={(e) => onPreferencesChange({ theme: e.target.value })}
            >
              <option value="theme-glass-full">Liquid Glass Completo</option>
              <option value="theme-glass-light">Liquid Glass Ligero</option>
              <option value="theme-glass-eco">Modo Sólido (Alto Rendimiento)</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="langSelect">
              Prioridad de idioma en fuentes
            </label>
            <select
              id="langSelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.language}
              onChange={(e) => onPreferencesChange({ language: e.target.value })}
            >
              <option value="es-ES">Español (Castellano primero)</option>
              <option value="es-LAT">Español (Latino primero)</option>
              <option value="en-US">Versión Original (Inglés)</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="subLangSelect">
              Idioma de subtítulos automático
            </label>
            <select
              id="subLangSelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.subtitleLang || 'es'}
              onChange={(e) => onPreferencesChange({ subtitleLang: e.target.value })}
            >
              <option value="es">Español</option>
              <option value="en">Inglés</option>
              <option value="fr">Francés</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="preferredQualitySelect">
              Calidad de vídeo preferida (sin límites máximos)
            </label>
            <select
              id="preferredQualitySelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.preferredQuality || 'auto'}
              onChange={(e) => onPreferencesChange({ preferredQuality: e.target.value })}
            >
              <option value="auto">Auto (priorizar máxima disponible: 8K / 4K / 1440p...)</option>
              <option value="8K">8K / 4320p</option>
              <option value="4K">4K / 2160p</option>
              <option value="1440p">1440p / 2K</option>
              <option value="1080p">1080p FHD</option>
              <option value="720p">720p HD</option>
              <option value="480p">480p SD</option>
              <option value="360p">360p</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="torrentModeSelect">
              Motor Torrent/P2P integrado
            </label>
            <select
              id="torrentModeSelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.torrentMode || 'auto'}
              onChange={(e) => onPreferencesChange({ torrentMode: e.target.value })}
            >
              <option value="webtorrent">WebTorrent en navegador (prioritario, sin servidor ni PC)</option>
              <option value="auto">Auto (WebTorrent; motor remoto en la nube si hay URL)</option>
              <option value="remote">Motor remoto online (TorrServer en la nube)</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="autoplaySelect">
              Siguiente episodio automático
            </label>
            <select
              id="autoplaySelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.autoplayNext ? '1' : '0'}
              onChange={(e) => onPreferencesChange({ autoplayNext: e.target.value === '1' })}
            >
              <option value="1">Activado</option>
              <option value="0">Desactivado</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="rateSelect">
              Velocidad de reproducción por defecto
            </label>
            <select
              id="rateSelect"
              className="select"
              style={{ width: '100%' }}
              value={preferences.defaultPlaybackRate}
              onChange={(e) =>
                onPreferencesChange({ defaultPlaybackRate: Number(e.target.value) })
              }
            >
              <option value={0.75}>0.75x</option>
              <option value={1}>1x (Normal)</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
              <option value={2}>2x</option>
            </select>
          </div>
        </div>
      </div>

      <div className="panel">
        <h2 className="section-title" style={{ fontSize: '1.08rem', marginBottom: 8 }}>
          Motor Torrent remoto online (sin depender de tu PC)
        </h2>
        <p className="section-subtitle" style={{ marginBottom: 14 }}>
          Por defecto, Prisma utiliza <strong>WebTorrent (WebRTC)</strong> directamente en el
          navegador: funciona 100% online, gratis y sin ningún ordenador encendido. Para torrents
          convencionales TCP/UDP, puedes conectar una instancia <strong>remota en la nube</strong>{' '}
          de TorrServer con HTTPS y CORS (nunca <code>localhost</code>).
        </p>
        <form onSubmit={handleSaveTorrServer} className="form-row">
          <input
            type="text"
            className="input"
            placeholder="https://tu-torrserver-en-la-nube.example"
            value={torrUrl}
            onChange={(e) => setTorrUrl(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={testingTorr}>
            {testingTorr ? 'Probando...' : 'Guardar y probar'}
          </button>
        </form>
        {torrStatus && (
          <div className={`alert alert-${torrStatus.type}`}>{torrStatus.text}</div>
        )}
      </div>

      <div className="panel">
        <h2 className="section-title" style={{ fontSize: '1.08rem', marginBottom: 12 }}>
          Datos locales
        </h2>
        <div className="form-row">
          <button type="button" className="btn" onClick={handleExport}>
            ⬇ Exportar copia JSON
          </button>
          <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
            ⬆ Importar copia JSON
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              cacheClear();
              setStatus({ type: 'info', text: 'Caché temporal limpiada.' });
            }}
          >
            Limpiar caché
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            hidden
            onChange={handleImport}
          />
          <button type="button" className="btn btn-danger" onClick={handleReset}>
            Borrar datos locales
          </button>
        </div>
      </div>
    </section>
  );
}
