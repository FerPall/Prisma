import React from 'react';

const NAV_ITEMS = [
  { id: 'home', label: 'Series', icon: '🎬' },
  { id: 'favorites', label: 'Favoritos', icon: '♥' },
  { id: 'addons', label: 'Fuentes', icon: '🔗' },
  { id: 'settings', label: 'Ajustes', icon: '⚙' },
];

export default function Navbar({
  activeTab,
  onTabChange,
  searchQuery,
  onSearchChange,
  profile,
}) {
  return (
    <>
      <header className="navbar">
        <div
          className="navbar-brand"
          onClick={() => onTabChange('home')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && onTabChange('home')}
        >
          <img src="/branding/prisma_symbol.svg" alt="Prisma" />
          <span className="navbar-brand-text">PRISMA</span>
        </div>

        <nav className="navbar-nav" aria-label="Navegación principal">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => onTabChange(item.id)}
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="navbar-actions">
          <div className="search-box">
            <input
              type="search"
              className="search-input"
              placeholder="Buscar series..."
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                if (activeTab !== 'home' && e.target.value.trim()) {
                  onTabChange('home');
                }
              }}
              aria-label="Buscar series"
            />
            {searchQuery && (
              <button
                type="button"
                className="search-clear"
                onClick={() => onSearchChange('')}
                aria-label="Limpiar búsqueda"
              >
                ✕
              </button>
            )}
          </div>

          <button
            type="button"
            className="profile-pill"
            onClick={() => onTabChange('settings')}
            title="Perfil local de este dispositivo"
          >
            <span className="profile-dot" />
            <span>{profile?.name || 'Mi Dispositivo'}</span>
          </button>
        </div>
      </header>

      <nav className="bottom-nav" aria-label="Navegación móvil">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav-btn ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onTabChange(item.id)}
          >
            <span style={{ fontSize: '1.15rem' }}>{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
