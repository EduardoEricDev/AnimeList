/* ==========================================================================
   Render Module - Gallery Cards, Notion Table, Status Pills & Badges
   ========================================================================== */

import {
  Api,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT_NAMES,
  WEEKDAY_ORDER,
  getEffectiveAiringDay,
  formatAiringTime,
  formatUpcomingDate
} from './api.js';

const STATUS_LABELS = {
  watching: 'Assistindo',
  completed: 'Completo',
  plan_to_watch: 'Planejo Ver',
  paused: 'Pausado',
  dropped: 'Dropado'
};

export const Render = {
  /**
   * Helper to format status tag
   */
  renderStatusPill(status) {
    const label = STATUS_LABELS[status] || status;
    return `<span class="status-pill status-${status}">${label}</span>`;
  },

  /**
   * Formats airing release day badge for ongoing animes
   */
  createAiringBadgeHTML(anime, { showUnknown = false, compact = true } = {}) {
    if (!anime || !anime.isOngoing) return '';
    const day = getEffectiveAiringDay(anime);
    const today = new Date().getDay();

    if (day === null) {
      if (!showUnknown) return '';
      return `<span class="airing-day-badge unknown-day" title="Atualmente em exibição (dia exato não informado pela API)">📺 Em exibição</span>`;
    }

    const isToday = day === today;
    const timeStr = formatAiringTime(anime.nextAiringAt);
    const fullDay = WEEKDAY_NAMES[day];
    const shortDay = WEEKDAY_SHORT_NAMES[day];
    const titleText = `Lança toda ${fullDay}${timeStr ? ` às ${timeStr}` : ''}`;
    const label = compact
      ? (isToday ? `Hoje • ${shortDay}` : shortDay)
      : (isToday ? `Hoje • ${fullDay}` : fullDay);

    return `<span class="airing-day-badge ${isToday ? 'is-today' : ''}" title="${this.escapeHTML(titleText)}">📺 ${label}</span>`;
  },

  /**
   * Renders loading indicator for personal airing verification
   */
  renderPersonalAiringLoading(container) {
    container.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 4.5rem 1rem; gap: 1rem; color: var(--text-secondary);">
        <div class="search-spinner" style="display: block; width: 34px; height: 34px; border-width: 3px; position: static; transform: none;"></div>
        <p style="font-size: 0.95rem; font-weight: 500;">Verificando quais animes da sua lista estão ativos em exibição...</p>
      </div>
    `;
  },

  /**
   * Matches an external anime against the user's personal list accurately
   */
  findLocalMatch(anime, localAnimes) {
    if (!anime || !Array.isArray(localAnimes) || localAnimes.length === 0) return null;
    return Api.findExactMatch(anime, localAnimes) || localAnimes.find(l =>
      l.id === anime.id ||
      (l.title && anime.title && l.title.toLowerCase() === anime.title.toLowerCase()) ||
      (l.originalTitle && anime.originalTitle && l.originalTitle.toLowerCase() === anime.originalTitle.toLowerCase())
    ) || null;
  },

  /**
   * Renders a slim search scope banner showing whether search is global or tab-restricted
   */
  createSearchScopeBannerHTML({ query = '', scope = 'global', summaryText = '' } = {}) {
    const isGlobal = scope === 'global';
    return `
      <div class="search-scope-banner ${isGlobal ? '' : 'tab-only'}">
        <div class="search-scope-info">
          <span class="search-scope-pill">
            ${isGlobal ? '🌐 Busca Geral' : '📑 Apenas nesta aba'}
          </span>
          <span class="search-scope-summary">
            Buscando <strong>"${this.escapeHTML(query)}"</strong>${summaryText ? ` • ${this.escapeHTML(summaryText)}` : ''}
          </span>
        </div>
        <div class="search-scope-actions">
          <button type="button" class="btn search-scope-btn" data-action="toggle-search-scope">
            ${isGlobal ? 'Filtrar só esta aba' : 'Expandir para busca geral'}
          </button>
          <button type="button" class="btn search-scope-btn" data-action="clear-search">
            Limpar busca
          </button>
        </div>
      </div>
    `;
  },

  /**
   * Renders the gallery grid view
   */
  renderGallery(animes, container, emptyOptions = {}) {
    if (animes.length === 0) {
      container.innerHTML = this.getEmptyStateHTML(emptyOptions);
      return;
    }

    const html = `
      <div class="anime-gallery-grid">
        ${animes.map(anime => this.createGalleryCardHTML(anime)).join('')}
      </div>
    `;

    container.innerHTML = html;
  },

  /**
   * Renders personal list search results + global catalog API results in one unified view
   */
  renderPersonalSearchView({
    query = '',
    scope = 'global',
    viewMode = 'gallery',
    personalAnimes = [],
    allLocalAnimes = [],
    globalAnimes = [],
    isLoadingGlobal = false,
    hasNextPage = false,
    isLoadingMore = false,
    emptyOptions = {}
  }, container) {
    const isGlobal = scope === 'global';
    const showGlobalSection = isGlobal && query.trim().length >= 2;
    const totalPersonal = personalAnimes.length;
    const totalGlobal = globalAnimes.length;

    let summaryText = `${totalPersonal} ${totalPersonal === 1 ? 'na sua lista' : 'na sua lista'}`;
    if (showGlobalSection) {
      summaryText += isLoadingGlobal && totalGlobal === 0
        ? ' • consultando catálogo global...'
        : ` • ${totalGlobal} ${totalGlobal === 1 ? 'novo no catálogo global' : 'novos no catálogo global'}`;
    }

    const bannerHtml = this.createSearchScopeBannerHTML({ query, scope, summaryText });

    // If neither personal nor global has anything (and not loading), render clean empty state
    if (totalPersonal === 0 && (!showGlobalSection || (!isLoadingGlobal && totalGlobal === 0))) {
      container.innerHTML = `
        <div class="global-search-wrapper">
          ${bannerHtml}
          ${this.getEmptyStateHTML({ ...emptyOptions, searchQuery: query })}
        </div>
      `;
      return;
    }

    let personalContentHtml = '';
    if (totalPersonal > 0) {
      if (viewMode === 'table') {
        personalContentHtml = `
          <div class="anime-table-container">
            <table class="anime-table">
              <thead>
                <tr>
                  <th style="width: 40px; text-align: center;">★</th>
                  <th>Anime / Título</th>
                  <th style="width: 130px;">Status</th>
                  <th style="width: 150px;">Progresso</th>
                  <th style="width: 80px;">Nota</th>
                  <th style="width: 130px;">Temporada</th>
                  <th>Gêneros</th>
                  <th style="width: 90px; text-align: center;">Links</th>
                </tr>
              </thead>
              <tbody>
                ${personalAnimes.map(anime => this.createTableRowHTML(anime)).join('')}
              </tbody>
            </table>
          </div>
        `;
      } else {
        personalContentHtml = `
          <div class="anime-gallery-grid">
            ${personalAnimes.map(anime => this.createGalleryCardHTML(anime)).join('')}
          </div>
        `;
      }
    } else {
      personalContentHtml = `
        <div class="search-empty-inline">
          Nenhum anime na sua lista pessoal corresponde a <strong>"${this.escapeHTML(query)}"</strong>.
        </div>
      `;
    }

    let globalSectionHtml = '';
    if (showGlobalSection) {
      let globalBodyHtml = '';
      if (isLoadingGlobal && totalGlobal === 0) {
        globalBodyHtml = `
          <div class="search-loading-inline">
            <div class="search-spinner inline-spinner"></div>
            <span>Buscando "${this.escapeHTML(query)}" no catálogo global (AniList / Kitsu)...</span>
          </div>
        `;
      } else if (totalGlobal > 0) {
        globalBodyHtml = `
          <div class="anime-gallery-grid">
            ${globalAnimes.map(anime => this.createRecentCardHTML(anime, allLocalAnimes)).join('')}
          </div>
          ${hasNextPage ? `
            <div class="load-more-wrap">
              <button
                type="button"
                class="btn btn-load-more"
                data-action="load-more-global-search"
                ${isLoadingMore ? 'disabled' : ''}
              >
                ${isLoadingMore ? '<span class="search-spinner inline-spinner"></span> Carregando mais...' : 'Carregar mais resultados'}
              </button>
            </div>
          ` : ''}
        `;
      } else {
        globalBodyHtml = `
          <div class="search-empty-inline">
            Nenhuma outra obra encontrada no catálogo global para "${this.escapeHTML(query)}".
          </div>
        `;
      }

      globalSectionHtml = `
        <section class="search-section">
          <div class="search-section-header">
            <h3 class="search-section-title">🌐 No Catálogo Global</h3>
            <span class="search-section-count">
              ${isLoadingGlobal && totalGlobal === 0 ? 'Buscando...' : `${totalGlobal} ${totalGlobal === 1 ? 'resultado' : 'resultados'}`}
            </span>
          </div>
          ${globalBodyHtml}
        </section>
      `;
    }

    container.innerHTML = `
      <div class="global-search-wrapper">
        ${bannerHtml}
        <section class="search-section">
          <div class="search-section-header">
            <h3 class="search-section-title">
              📚 Na Sua Lista ${isGlobal ? '(Todas as Abas)' : '(Aba Atual)'}
            </h3>
            <span class="search-section-count">${totalPersonal} ${totalPersonal === 1 ? 'encontrado' : 'encontrados'}</span>
          </div>
          ${personalContentHtml}
        </section>
        ${globalSectionHtml}
      </div>
    `;
  },

  /**
   * Creates a single anime card HTML for Gallery
   */
  createGalleryCardHTML(anime) {
    const total = anime.totalEpisodes || '?';
    const current = anime.currentEpisode || 0;
    const percent = anime.totalEpisodes ? Math.min(100, Math.round((current / anime.totalEpisodes) * 100)) : 0;
    const isCompleted = anime.status === 'completed' || (anime.totalEpisodes && current >= anime.totalEpisodes);

    const seasonText = [anime.season, anime.year].filter(Boolean).join(' ');

    return `
      <div class="anime-card" data-id="${anime.id}">
        <div class="anime-card-cover-wrap">
          <img 
            src="${anime.coverImage || 'https://via.placeholder.com/300x450?text=Sem+Capa'}" 
            alt="${this.escapeHTML(anime.title)}" 
            class="anime-card-cover" 
            loading="lazy"
            onerror="this.src='https://images.unsplash.com/photo-1578632767115-351597cf2477?w=400&q=80'"
          />
          <div class="anime-card-overlay">
            <div class="anime-card-overlay-top">
              ${this.renderStatusPill(anime.status)}
              <button 
                class="favorite-star-btn ${anime.favorite ? 'active' : ''}" 
                title="${anime.favorite ? 'Remover dos favoritos' : 'Favoritar'}"
                data-action="toggle-fav"
                data-id="${anime.id}"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="${anime.favorite ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                </svg>
              </button>
            </div>
            
            <div class="anime-card-overlay-bottom">
              ${anime.score > 0 ? `
                <div class="score-pill">
                  <svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  <span>${anime.score}/10</span>
                </div>
              ` : '<span></span>'}

              ${seasonText ? `<span class="season-badge" style="color:#eee; font-weight:600; text-shadow:0 1px 3px rgba(0,0,0,0.8);">${seasonText}</span>` : ''}
            </div>
          </div>
        </div>

        <div class="anime-card-content">
          <h3 class="anime-card-title" title="${this.escapeHTML(anime.title)}">${this.escapeHTML(anime.title)}</h3>
          ${anime.isOngoing ? `<div class="anime-card-airing-row">${this.createAiringBadgeHTML(anime, { showUnknown: true, compact: true })}</div>` : ''}
          
          <div class="anime-card-progress">
            <div class="progress-header">
              <span>Ep. <strong>${current}</strong> / ${total}</span>
              <button class="quick-ep-btn" data-action="increment-ep" data-id="${anime.id}" title="Avançar 1 episódio">+1 Ep</button>
            </div>
            <div class="progress-track">
              <div class="progress-bar-fill ${isCompleted ? 'completed' : ''}" style="width: ${percent}%"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Renders the Notion Table view
   */
  renderTable(animes, container, emptyOptions = {}) {
    if (animes.length === 0) {
      container.innerHTML = this.getEmptyStateHTML(emptyOptions);
      return;
    }

    const html = `
      <div class="anime-table-container">
        <table class="anime-table">
          <thead>
            <tr>
              <th style="width: 40px; text-align: center;">★</th>
              <th>Anime / Título</th>
              <th style="width: 130px;">Status</th>
              <th style="width: 150px;">Progresso</th>
              <th style="width: 80px;">Nota</th>
              <th style="width: 130px;">Temporada</th>
              <th>Gêneros</th>
              <th style="width: 90px; text-align: center;">Links</th>
            </tr>
          </thead>
          <tbody>
            ${animes.map(anime => this.createTableRowHTML(anime)).join('')}
          </tbody>
        </table>
      </div>
    `;

    container.innerHTML = html;
  },

  /**
   * Creates a single row HTML for Table view
   */
  createTableRowHTML(anime) {
    const total = anime.totalEpisodes || '?';
    const current = anime.currentEpisode || 0;
    const seasonText = [anime.season, anime.year].filter(Boolean).join(' ') || '—';
    const linksCount = anime.links?.length || 0;

    const genresHTML = anime.genres && anime.genres.length > 0
      ? anime.genres.slice(0, 3).map(g => `<span class="genre-tag">${this.escapeHTML(g)}</span>`).join(' ')
      : '<span style="color:var(--text-muted); font-size:0.75rem;">—</span>';

    return `
      <tr data-id="${anime.id}">
        <td style="text-align: center;" onclick="event.stopPropagation();">
          <button 
            class="favorite-star-btn ${anime.favorite ? 'active' : ''}" 
            data-action="toggle-fav" 
            data-id="${anime.id}"
            style="width: 24px; height: 24px;"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="${anime.favorite ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
            </svg>
          </button>
        </td>
        <td>
          <div class="table-anime-col">
            <img 
              src="${anime.coverImage || 'https://via.placeholder.com/38x52?text=Capa'}" 
              alt="${this.escapeHTML(anime.title)}" 
              class="table-thumb" 
              loading="lazy"
            />
            <div class="table-anime-info">
              <span class="table-anime-title">${this.escapeHTML(anime.title)}</span>
              ${anime.originalTitle ? `<span class="table-anime-subtitle">${this.escapeHTML(anime.originalTitle)}</span>` : ''}
            </div>
          </div>
        </td>
        <td>${this.renderStatusPill(anime.status)}</td>
        <td onclick="event.stopPropagation();">
          <div class="table-ep-stepper">
            <button class="stepper-btn" data-action="decrement-ep" data-id="${anime.id}" title="Diminuir 1 ep">-</button>
            <span style="font-weight: 600; min-width: 54px; text-align: center;">${current} / ${total}</span>
            <button class="stepper-btn" data-action="increment-ep" data-id="${anime.id}" title="Aumentar 1 ep">+</button>
          </div>
        </td>
        <td>
          ${anime.score > 0 ? `
            <div class="score-pill">
              <svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              <span>${anime.score}</span>
            </div>
          ` : '<span style="color:var(--text-muted); font-size:0.8rem;">—</span>'}
        </td>
        <td>
          <div style="display: flex; flex-direction: column; gap: 0.25rem; align-items: flex-start;">
            <span style="font-size:0.82rem; color:var(--text-secondary);">${seasonText}</span>
            ${anime.isOngoing ? this.createAiringBadgeHTML(anime, { showUnknown: true, compact: true }) : ''}
          </div>
        </td>
        <td>${genresHTML}</td>
        <td style="text-align: center;">
          <span style="font-size: 0.78rem; color: var(--text-muted); background: var(--bg-surface); padding: 2px 7px; border-radius: 4px; border: 1px solid var(--border-subtle);">
            🔗 ${linksCount}
          </span>
        </td>
      </tr>
    `;
  },

  /**
   * Updates tab counter badges
   */
  updateTabCounters(allAnimes) {
    const counts = {
      all: allAnimes.length,
      watching: allAnimes.filter(a => a.status === 'watching').length,
      plan_to_watch: allAnimes.filter(a => a.status === 'plan_to_watch').length,
      completed: allAnimes.filter(a => a.status === 'completed').length,
      paused: allAnimes.filter(a => a.status === 'paused').length,
      dropped: allAnimes.filter(a => a.status === 'dropped').length,
      favorites: allAnimes.filter(a => a.favorite).length
    };

    Object.keys(counts).forEach(key => {
      const el = document.querySelector(`.tab-count[data-filter="${key}"]`);
      if (el) el.textContent = counts[key];
    });

    const totalHeroCount = document.getElementById('totalAnimeCount');
    if (totalHeroCount) {
      totalHeroCount.textContent = `${allAnimes.length} ${allAnimes.length === 1 ? 'anime' : 'animes'}`;
    }
  },

  /**
   * Empty state HTML
   */
  getEmptyStateHTML(options = {}) {
    if (options.hasAiringFilter) {
      return `
        <div class="empty-state">
          <div class="empty-icon">📺</div>
          <h3 class="empty-title">Nenhum anime em exibição encontrado</h3>
          <p class="empty-desc">Nenhum anime da sua lista está ativo lançando para este filtro de dia da semana${options.hasStatusFilter ? ' e status selecionado' : ''}.</p>
          <button type="button" class="btn btn-primary" data-action="clear-airing-day-filter">
            Mostrar Todos os Animes
          </button>
        </div>
      `;
    }

    if (options.searchQuery) {
      return `
        <div class="empty-state">
          <div class="empty-icon">🔍</div>
          <h3 class="empty-title">Nenhum anime encontrado para "${this.escapeHTML(options.searchQuery)}"</h3>
          <p class="empty-desc">Tente outro termo em inglês/japonês ou adicione a obra manualmente no botão abaixo.</p>
          <div style="display: flex; gap: 0.65rem; justify-content: center; flex-wrap: wrap;">
            <button type="button" class="btn" data-action="clear-search">Limpar Busca</button>
            <button type="button" class="btn btn-primary" id="btnOpenAddModalEmpty">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              Adicionar Anime
            </button>
          </div>
        </div>
      `;
    }

    return `
      <div class="empty-state">
        <div class="empty-icon">📂</div>
        <h3 class="empty-title">Nenhum anime encontrado</h3>
        <p class="empty-desc">Adicione um novo anime pelo botão acima ou altere os filtros de busca para encontrar seus animes.</p>
        <button class="btn btn-primary" id="btnOpenAddModalEmpty">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          Adicionar Anime
        </button>
      </div>
    `;
  },

  /**
   * Renders the Recent Releases explorer view
   */
  renderRecentReleases(recentAnimes, localAnimes, container, {
    category = 'seasonal',
    year = new Date().getFullYear(),
    season = 'all',
    airingDay = 'all',
    searchQuery = '',
    searchScope = 'global',
    isSearchingGlobal = false,
    hasNextPage = false,
    isLoadingMore = false
  } = {}, isLoading = false) {
    const systemYear = new Date().getFullYear();
    const maxYear = Math.max(systemYear, 2026);
    const yearsList = [];
    for (let y = maxYear; y >= 2015; y--) {
      yearsList.push(y);
    }
    const currentYearNum = Number(year) || systemYear;
    const seasonInfo = Api.getSeasonInfo(currentYearNum);
    const hasPastSeasons = seasonInfo.pastSeasons.length > 0;
    const todayDay = new Date().getDay();
    const hasSearch = Boolean(searchQuery && searchQuery.trim().length > 0);
    const isGlobalSearch = hasSearch && searchScope === 'global' && searchQuery.trim().length >= 2;

    const headerHtml = `
      <div class="recent-releases-header">
        <div class="recent-controls-left">
          <!-- The 3 Original Category Buttons -->
          <div class="recent-sub-filters">
            <button class="recent-filter-btn ${category === 'seasonal' ? 'active' : ''}" data-category="seasonal" title="Buscar animes por ano e temporada">
              🗓️ Por Temporada
            </button>
            <button class="recent-filter-btn ${category === 'airing' ? 'active' : ''}" data-category="airing" title="Animes atualmente em exibição na TV">
              📺 Em Exibição Agora
            </button>
            <button class="recent-filter-btn ${category === 'trending' ? 'active' : ''}" data-category="trending" title="Animes em alta na comunidade">
              ⚡ Em Alta
            </button>
          </div>

          <!-- Selectors for Year & Season (when category === 'seasonal') -->
          ${category === 'seasonal' ? `
            <div class="recent-selectors-group">
              <!-- Ano -->
              <div class="recent-select-wrap">
                <span class="recent-select-label">Ano:</span>
                <select id="recentYearSelect" class="select-input">
                  ${yearsList.map(y => `
                    <option value="${y}" ${currentYearNum === y ? 'selected' : ''}>${y}${y === systemYear ? ' (Atual)' : ''}</option>
                  `).join('')}
                </select>
              </div>

              <!-- Temporada -->
              <div class="recent-select-wrap">
                <span class="recent-select-label">Temporada:</span>
                <select id="recentSeasonSelect" class="select-input">
                  <option value="all" ${season === 'all' ? 'selected' : ''}>🌟 Todas as Temporadas (Ano todo)</option>
                  ${hasPastSeasons ? `
                    <option value="past" ${season === 'past' ? 'selected' : ''}>⏪ Temporadas Passadas deste Ano</option>
                  ` : ''}
                  <option value="winter" ${season === 'winter' ? 'selected' : ''}>❄️ Inverno (Jan - Mar)</option>
                  <option value="spring" ${season === 'spring' ? 'selected' : ''}>🌸 Primavera (Abr - Jun)</option>
                  <option value="summer" ${season === 'summer' ? 'selected' : ''}>☀️ Verão (Jul - Set)</option>
                  <option value="fall" ${season === 'fall' ? 'selected' : ''}>🍂 Outono (Out - Dez)</option>
                </select>
              </div>
            </div>
          ` : ''}

          <!-- Weekday Filter Pills (when category === 'airing') -->
          ${category === 'airing' ? `
            <div class="airing-days-filter" role="group" aria-label="Filtrar por dia de lançamento">
              <span class="recent-select-label">Lançamento:</span>
              <div class="airing-days-pills">
                <button type="button" class="day-filter-btn ${airingDay === 'all' ? 'active' : ''}" data-airing-day="all">
                  Todos
                </button>
                ${WEEKDAY_ORDER.map(dayNum => {
                  const isToday = dayNum === todayDay;
                  const isActive = String(airingDay) === String(dayNum);
                  return `
                    <button
                      type="button"
                      class="day-filter-btn ${isActive ? 'active' : ''} ${isToday ? 'is-today' : ''}"
                      data-airing-day="${dayNum}"
                      title="${WEEKDAY_NAMES[dayNum]}${isToday ? ' (Hoje)' : ''}"
                    >
                      ${WEEKDAY_SHORT_NAMES[dayNum]}${isToday ? '<span class="today-dot" aria-hidden="true"></span>' : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <div class="recent-info-badge">
          ${(isLoading || (isGlobalSearch && isSearchingGlobal && recentAnimes.length === 0))
            ? 'Carregando...'
            : `${recentAnimes.length} ${recentAnimes.length === 1 ? 'anime encontrado' : 'animes encontrados'}`}
        </div>
      </div>
    `;

    const searchBannerHtml = hasSearch
      ? this.createSearchScopeBannerHTML({
          query: searchQuery,
          scope: searchScope,
          summaryText: isGlobalSearch
            ? 'todos os anos e temporadas no catálogo global'
            : 'filtrado apenas na aba/temporada atual'
        })
      : '';

    let contentHtml = '';
    if (isLoading || (isGlobalSearch && isSearchingGlobal && recentAnimes.length === 0)) {
      contentHtml = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 4.5rem 1rem; gap: 1rem; color: var(--text-secondary);">
          <div class="search-spinner" style="display: block; width: 34px; height: 34px; border-width: 3px; position: static; transform: none;"></div>
          <p style="font-size: 0.95rem; font-weight: 500;">
            ${isGlobalSearch ? `Buscando "${this.escapeHTML(searchQuery)}" em todo o catálogo global...` : 'Buscando animes da temporada na API...'}
          </p>
        </div>
      `;
    } else if (!recentAnimes || recentAnimes.length === 0) {
      if (hasSearch) {
        contentHtml = `
          <div class="empty-state">
            <div class="empty-icon">🔍</div>
            <h3 class="empty-title">Nenhum anime encontrado para "${this.escapeHTML(searchQuery)}"</h3>
            <p class="empty-desc">
              ${searchScope === 'tab'
                ? 'Esta busca está filtrando apenas a aba/temporada atual. Expanda para busca geral ou limpe o filtro.'
                : 'Tente outro termo em inglês/japonês ou adicione manualmente.'}
            </p>
            <div style="display: flex; gap: 0.65rem; justify-content: center; flex-wrap: wrap;">
              ${searchScope === 'tab'
                ? '<button type="button" class="btn btn-primary" data-action="toggle-search-scope">Expandir para Busca Geral</button>'
                : ''}
              <button type="button" class="btn" data-action="clear-search">Limpar Busca</button>
            </div>
          </div>
        `;
      } else if (category === 'airing' && airingDay !== 'all') {
        contentHtml = `
          <div class="empty-state">
            <div class="empty-icon">📅</div>
            <h3 class="empty-title">Nenhum anime em exibição encontrado para este dia</h3>
            <p class="empty-desc">Nenhum anime ativo encontrado para ${WEEKDAY_NAMES[Number(airingDay)] || 'este dia'} com os filtros atuais.</p>
            <button type="button" class="btn btn-primary" data-action="clear-recent-airing-day">
              Ver Todos os Dias
            </button>
          </div>
        `;
      } else {
        contentHtml = `
          <div class="empty-state">
            <div class="empty-icon">🌐</div>
            <h3 class="empty-title">Nenhum anime encontrado para este filtro</h3>
            <p class="empty-desc">Tente selecionar outro ano ou temporada nos controles acima.</p>
          </div>
        `;
      }
    } else {
      contentHtml = `
        ${isGlobalSearch && isSearchingGlobal ? `
          <div class="search-loading-inline">
            <div class="search-spinner inline-spinner"></div>
            <span>Consultando catálogo global para "${this.escapeHTML(searchQuery)}"...</span>
          </div>
        ` : ''}
        <div class="anime-gallery-grid">
          ${recentAnimes.map(anime => this.createRecentCardHTML(anime, localAnimes)).join('')}
        </div>
        ${isGlobalSearch && hasNextPage ? `
          <div class="load-more-wrap">
            <button
              type="button"
              class="btn btn-load-more"
              data-action="load-more-global-search"
              ${isLoadingMore ? 'disabled' : ''}
            >
              ${isLoadingMore ? '<span class="search-spinner inline-spinner"></span> Carregando mais...' : 'Carregar mais resultados'}
            </button>
          </div>
        ` : ''}
      `;
    }

    container.innerHTML = `
      <div class="recent-releases-wrapper">
        ${headerHtml}
        ${searchBannerHtml}
        ${contentHtml}
      </div>
    `;
  },

  /**
   * Creates a card for recent releases
   */
  createRecentCardHTML(anime, localAnimes) {
    const localMatch = this.findLocalMatch(anime, localAnimes);

    const isAdded = Boolean(localMatch);
    const seasonText = [anime.season, anime.year].filter(Boolean).join(' ') || 'Recente';
    const totalEps = anime.totalEpisodes ? `${anime.totalEpisodes} eps` : 'Em exibição';

    return `
      <div class="anime-card recent-anime-card" data-id="${this.escapeHTML(isAdded ? localMatch.id : anime.id)}" data-is-recent="true">
        <div class="anime-card-cover-wrap">
          <img 
            src="${this.sanitizeUrl(anime.coverImage) || 'https://via.placeholder.com/300x450?text=Sem+Capa'}" 
            alt="${this.escapeHTML(anime.title)}" 
            class="anime-card-cover" 
            loading="lazy"
            onerror="this.src='https://images.unsplash.com/photo-1578632767115-351597cf2477?w=400&q=80'"
          />
          <div class="anime-card-overlay">
            <div class="anime-card-overlay-top">
              <span class="season-badge recent-season-badge">
                ${seasonText}
              </span>

              ${anime.score > 0 ? `
                <div class="score-pill">
                  <svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  <span>${anime.score}/10</span>
                </div>
              ` : '<span></span>'}
            </div>
            
            <div class="anime-card-overlay-bottom">
              <span class="recent-format-badge">
                ${anime.format} • ${totalEps}
              </span>
              ${this.createAiringBadgeHTML(anime, { showUnknown: false, compact: true })}
            </div>
          </div>
        </div>

        <div class="anime-card-content">
          <h3 class="anime-card-title" title="${this.escapeHTML(anime.title)}">${this.escapeHTML(anime.title)}</h3>
          
          <div style="margin-top: auto; padding-top: 0.4rem;">
            ${isAdded ? `
              <div style="display: flex; align-items: center; justify-content: space-between;">
                ${this.renderStatusPill(localMatch.status)}
                <span style="font-size: 0.74rem; color: #4dab9a; font-weight: 600;">✓ Na Lista</span>
              </div>
            ` : `
              <button 
                type="button" 
                class="btn btn-primary" 
                data-action="add-recent" 
                data-id="${anime.id}"
                style="width: 100%; font-size: 0.8rem; padding: 0.4rem 0.6rem;"
              >
                + Adicionar à Lista
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Renders the informative Upcoming / Confirmed Future Animes view (Gallery or Table)
   */
  renderUpcomingReleases(upcomingAnimes, localAnimes, container, {
    filter = 'all',
    format = 'all',
    sort = 'popularity',
    viewMode = 'gallery',
    hasNextPage = false,
    isLoadingMore = false,
    searchQuery = '',
    searchScope = 'global',
    isSearchingGlobal = false,
    globalFallbackAnimes = [],
    globalHasNextPage = false,
    isLoadingMoreGlobal = false
  } = {}, isLoading = false) {
    const hasSearch = Boolean(searchQuery && searchQuery.trim().length > 0);
    const isGlobalSearch = hasSearch && searchScope === 'global' && searchQuery.trim().length >= 2;

    const headerHtml = `
      <div class="recent-releases-header">
        <div class="recent-controls-left">
          <div class="recent-sub-filters">
            <button type="button" class="upcoming-filter-btn ${filter === 'all' ? 'active' : ''}" data-upcoming-filter="all" title="Todos os animes futuros confirmados">
              📢 Todos Confirmados
            </button>
            <button type="button" class="upcoming-filter-btn ${filter === 'dated' ? 'active' : ''}" data-upcoming-filter="dated" title="Apenas animes com data, mês, temporada ou ano previsto">
              📅 Com Data / Previsão
            </button>
            <button type="button" class="upcoming-filter-btn ${filter === 'announced' ? 'active' : ''}" data-upcoming-filter="announced" title="Confirmados oficialmente, mas ainda sem data definida">
              ⏳ Sem Data Definida
            </button>
          </div>

          <div class="recent-selectors-group">
            <div class="recent-select-wrap">
              <span class="recent-select-label">Formato:</span>
              <select id="upcomingFormatSelect" class="select-input">
                <option value="all" ${format === 'all' ? 'selected' : ''}>Todos</option>
                <option value="TV" ${format === 'TV' ? 'selected' : ''}>TV (Série)</option>
                <option value="MOVIE" ${format === 'MOVIE' ? 'selected' : ''}>Filme</option>
                <option value="OTHER" ${format === 'OTHER' ? 'selected' : ''}>ONA / OVA / Especial</option>
              </select>
            </div>

            <div class="recent-select-wrap">
              <span class="recent-select-label">Ordenar:</span>
              <select id="upcomingSortSelect" class="select-input">
                <option value="popularity" ${sort === 'popularity' ? 'selected' : ''}>Mais Aguardados</option>
                <option value="date" ${sort === 'date' ? 'selected' : ''}>Data Mais Próxima</option>
              </select>
            </div>
          </div>
        </div>

        <div class="recent-info-badge">
          ${(isLoading || (isGlobalSearch && isSearchingGlobal && upcomingAnimes.length === 0 && globalFallbackAnimes.length === 0))
            ? 'Carregando...'
            : `${upcomingAnimes.length} animes futuros`}
        </div>
      </div>
    `;

    const searchBannerHtml = hasSearch
      ? this.createSearchScopeBannerHTML({
          query: searchQuery,
          scope: searchScope,
          summaryText: isGlobalSearch
            ? 'todos os anúncios futuros e catálogo global'
            : 'filtrado apenas nos itens carregados em Em Breve'
        })
      : '';

    let contentHtml = '';
    if (isLoading || (isGlobalSearch && isSearchingGlobal && upcomingAnimes.length === 0 && globalFallbackAnimes.length === 0)) {
      contentHtml = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 4.5rem 1rem; gap: 1rem; color: var(--text-secondary);">
          <div class="search-spinner" style="display: block; width: 34px; height: 34px; border-width: 3px; position: static; transform: none;"></div>
          <p style="font-size: 0.95rem; font-weight: 500;">Buscando anúncios e previsões futuras na API...</p>
        </div>
      `;
    } else if ((!upcomingAnimes || upcomingAnimes.length === 0) && (!isGlobalSearch || (!isSearchingGlobal && globalFallbackAnimes.length === 0))) {
      contentHtml = `
        <div class="empty-state">
          <div class="empty-icon">🗓️</div>
          <h3 class="empty-title">Nenhum anime futuro encontrado</h3>
          <p class="empty-desc">Tente alterar o filtro de data, formato ou limpar a barra de busca.</p>
          <div style="display: flex; gap: 0.65rem; justify-content: center; flex-wrap: wrap;">
            ${hasSearch ? '<button type="button" class="btn" data-action="clear-search">Limpar Busca</button>' : ''}
            <button type="button" class="btn btn-primary" data-action="reset-upcoming-filters">
              Ver Todos Confirmados
            </button>
          </div>
        </div>
      `;
    } else if (upcomingAnimes.length > 0) {
      if (viewMode === 'table') {
        contentHtml = `
          <div class="anime-table-container">
            <table class="anime-table upcoming-table">
              <thead>
                <tr>
                  <th>Anime / Título</th>
                  <th style="width: 175px;">Previsão / Data</th>
                  <th style="width: 155px;">Formato / Origem</th>
                  <th style="width: 145px;">Estúdio</th>
                  <th style="width: 105px;">Episódios</th>
                  <th>Gêneros</th>
                  <th style="width: 165px; text-align: right;">Links / Lista</th>
                </tr>
              </thead>
              <tbody>
                ${upcomingAnimes.map(anime => this.createUpcomingRowHTML(anime, localAnimes)).join('')}
              </tbody>
            </table>
          </div>
        `;
      } else {
        contentHtml = `
          <div class="anime-gallery-grid">
            ${upcomingAnimes.map(anime => this.createUpcomingCardHTML(anime, localAnimes)).join('')}
          </div>
        `;
      }
    } else if (isGlobalSearch) {
      contentHtml = `
        <div class="search-empty-inline">
          Nenhum lançamento futuro encontrado para <strong>"${this.escapeHTML(searchQuery)}"</strong>. Veja abaixo os resultados no catálogo geral:
        </div>
      `;
    }

    let globalFallbackHtml = '';
    if (isGlobalSearch && !isLoading && (globalFallbackAnimes.length > 0 || (isSearchingGlobal && upcomingAnimes.length > 0))) {
      globalFallbackHtml = `
        <section class="search-section">
          <div class="search-section-header">
            <h3 class="search-section-title">🌐 Outros Animes no Catálogo Geral</h3>
            <span class="search-section-count">
              ${isSearchingGlobal && globalFallbackAnimes.length === 0
                ? 'Buscando...'
                : `${globalFallbackAnimes.length} ${globalFallbackAnimes.length === 1 ? 'resultado' : 'resultados'}`}
            </span>
          </div>
          ${isSearchingGlobal && globalFallbackAnimes.length === 0 ? `
            <div class="search-loading-inline">
              <div class="search-spinner inline-spinner"></div>
              <span>Consultando catálogo geral para "${this.escapeHTML(searchQuery)}"...</span>
            </div>
          ` : `
            <div class="anime-gallery-grid">
              ${globalFallbackAnimes.map(anime => this.createRecentCardHTML(anime, localAnimes)).join('')}
            </div>
            ${globalHasNextPage ? `
              <div class="load-more-wrap">
                <button
                  type="button"
                  class="btn btn-load-more"
                  data-action="load-more-global-search"
                  ${isLoadingMoreGlobal ? 'disabled' : ''}
                >
                  ${isLoadingMoreGlobal ? '<span class="search-spinner inline-spinner"></span> Carregando mais...' : 'Carregar mais resultados'}
                </button>
              </div>
            ` : ''}
          `}
        </section>
      `;
    }

    container.innerHTML = `
      <div class="recent-releases-wrapper">
        ${headerHtml}
        ${searchBannerHtml}
        ${contentHtml}
        ${!isLoading && !hasSearch && hasNextPage ? `
          <div class="load-more-wrap">
            <button
              type="button"
              class="btn btn-load-more"
              data-action="load-more-upcoming"
              ${isLoadingMore ? 'disabled' : ''}
            >
              ${isLoadingMore ? '<span class="search-spinner inline-spinner"></span> Carregando mais...' : 'Carregar mais animes futuros'}
            </button>
          </div>
        ` : ''}
        ${globalFallbackHtml}
      </div>
    `;
  },

  /**
   * Creates a gallery card for an upcoming anime with informative metadata below the cover
   */
  createUpcomingCardHTML(anime, localAnimes) {
    const localMatch = this.findLocalMatch(anime, localAnimes);
    const isAdded = Boolean(localMatch);
    const dateInfo = formatUpcomingDate(anime);
    const studioText = anime.studio && anime.studio !== 'Desconhecido'
      ? this.escapeHTML(anime.studio)
      : 'A confirmar';

    const formatLabel = anime.format === 'MOVIE' ? 'Filme' : (anime.format || 'TV');
    const sourceLabel = anime.source ? ` • ${this.escapeHTML(anime.source)}` : '';
    const epsLabel = anime.totalEpisodes > 0
      ? `${anime.totalEpisodes} ${anime.totalEpisodes === 1 ? 'ep' : 'eps'}`
      : 'Eps a confirmar';

    const genresHTML = anime.genres && anime.genres.length > 0
      ? anime.genres.slice(0, 3).map(g => `<span class="genre-tag">${this.escapeHTML(g)}</span>`).join('')
      : '';

    const trailerLink = (anime.links || []).find(l => l.title === 'Trailer Oficial');
    const infoLink = (anime.links || []).find(l => l.title === 'AniList Info' || l.title === 'Kitsu Info');

    return `
      <div class="anime-card upcoming-anime-card" data-id="${this.escapeHTML(isAdded ? localMatch.id : anime.id)}">
        <div class="anime-card-cover-wrap">
          <img
            src="${this.sanitizeUrl(anime.coverImage) || 'https://via.placeholder.com/300x450?text=Sem+Capa'}"
            alt="${this.escapeHTML(anime.title)}"
            class="anime-card-cover"
            loading="lazy"
            onerror="this.src='https://images.unsplash.com/photo-1578632767115-351597cf2477?w=400&q=80'"
          />
          <div class="anime-card-overlay">
            <div class="anime-card-overlay-top">
              <span class="upcoming-date-badge kind-${dateInfo.kind} overlay-pill">
                ${dateInfo.kind === 'exact' ? '📅' : (dateInfo.kind === 'dated' ? '🗓️' : '📢')} ${this.escapeHTML(dateInfo.label)}
              </span>
            </div>
            <div class="anime-card-overlay-bottom">
              <span class="recent-format-badge">
                ${this.escapeHTML(formatLabel)}${sourceLabel} • ${epsLabel}
              </span>
            </div>
          </div>
        </div>

        <div class="anime-card-content">
          <h3 class="anime-card-title" title="${this.escapeHTML(anime.title)}">${this.escapeHTML(anime.title)}</h3>

          <div class="upcoming-card-meta">
            <div class="upcoming-card-meta-row">
              <span class="upcoming-meta-label">Estúdio:</span>
              <span class="upcoming-meta-value" title="${studioText}">${studioText}</span>
            </div>
            ${genresHTML ? `<div class="upcoming-genres-wrap">${genresHTML}</div>` : ''}
          </div>

          <div class="upcoming-card-footer">
            ${(trailerLink || infoLink) ? `
              <div class="upcoming-card-links">
                ${trailerLink ? `
                  <a
                    href="${this.sanitizeUrl(trailerLink.url)}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="upcoming-link-pill trailer"
                    title="Assistir Trailer Oficial"
                  >▶ Trailer</a>
                ` : ''}
                ${infoLink ? `
                  <a
                    href="${this.sanitizeUrl(infoLink.url)}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="upcoming-link-pill"
                    title="Ver página oficial de informações"
                  >Info ↗</a>
                ` : ''}
              </div>
            ` : ''}

            ${isAdded ? `
              <div style="display: flex; align-items: center; justify-content: space-between;">
                ${this.renderStatusPill(localMatch.status)}
                <span style="font-size: 0.74rem; color: #4dab9a; font-weight: 600;">✓ Na Lista</span>
              </div>
            ` : `
              <button
                type="button"
                class="btn btn-primary"
                data-action="add-upcoming"
                data-id="${this.escapeHTML(anime.id)}"
                style="width: 100%; font-size: 0.8rem; padding: 0.4rem 0.6rem;"
              >
                + Adicionar à Lista
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  },

  /**
   * Creates an informative row for an upcoming / announced anime
   */
  createUpcomingRowHTML(anime, localAnimes) {
    const localMatch = this.findLocalMatch(anime, localAnimes);
    const isAdded = Boolean(localMatch);
    const dateInfo = formatUpcomingDate(anime);
    const studioText = anime.studio && anime.studio !== 'Desconhecido'
      ? this.escapeHTML(anime.studio)
      : '<span style="color: var(--text-muted);">A confirmar</span>';

    const formatLabel = anime.format === 'MOVIE' ? 'Filme' : (anime.format || 'TV');
    const sourceLabel = anime.source ? ` • ${this.escapeHTML(anime.source)}` : '';
    const epsText = anime.totalEpisodes > 0
      ? `${anime.totalEpisodes} ${anime.totalEpisodes === 1 ? 'ep' : 'eps'}`
      : '<span style="color: var(--text-muted);">A confirmar</span>';

    const genresHTML = anime.genres && anime.genres.length > 0
      ? anime.genres.slice(0, 3).map(g => `<span class="genre-tag">${this.escapeHTML(g)}</span>`).join(' ')
      : '<span style="color: var(--text-muted); font-size: 0.75rem;">—</span>';

    const trailerLink = (anime.links || []).find(l => l.title === 'Trailer Oficial');
    const infoLink = (anime.links || []).find(l => l.title === 'AniList Info' || l.title === 'Kitsu Info');

    return `
      <tr class="upcoming-row" data-id="${this.escapeHTML(anime.id)}">
        <td>
          <div class="table-anime-col">
            <img
              src="${this.sanitizeUrl(anime.coverImage) || 'https://via.placeholder.com/38x52?text=Capa'}"
              alt="${this.escapeHTML(anime.title)}"
              class="table-thumb"
              loading="lazy"
            />
            <div class="table-anime-info">
              <span class="table-anime-title">${this.escapeHTML(anime.title)}</span>
              ${anime.originalTitle ? `<span class="table-anime-subtitle">${this.escapeHTML(anime.originalTitle)}</span>` : ''}
            </div>
          </div>
        </td>
        <td>
          <span class="upcoming-date-badge kind-${dateInfo.kind}">
            ${dateInfo.kind === 'exact' ? '📅' : (dateInfo.kind === 'dated' ? '🗓️' : '📢')} ${this.escapeHTML(dateInfo.label)}
          </span>
        </td>
        <td>
          <span style="font-size: 0.82rem; color: var(--text-secondary); font-weight: 500;">
            ${this.escapeHTML(formatLabel)}${sourceLabel}
          </span>
        </td>
        <td>
          <span style="font-size: 0.82rem; color: var(--text-primary);">
            ${studioText}
          </span>
        </td>
        <td>
          <span style="font-size: 0.82rem; color: var(--text-secondary);">
            ${epsText}
          </span>
        </td>
        <td>
          <div class="upcoming-genres-wrap">${genresHTML}</div>
        </td>
        <td style="text-align: right;">
          <div class="upcoming-actions-cell">
            ${trailerLink ? `
              <a
                href="${this.sanitizeUrl(trailerLink.url)}"
                target="_blank"
                rel="noopener noreferrer"
                class="upcoming-link-pill trailer"
                title="Assistir Trailer Oficial"
              >▶ Trailer</a>
            ` : ''}
            ${infoLink ? `
              <a
                href="${this.sanitizeUrl(infoLink.url)}"
                target="_blank"
                rel="noopener noreferrer"
                class="upcoming-link-pill"
                title="Ver página oficial de informações"
              >Info ↗</a>
            ` : ''}
            ${isAdded ? `
              <span class="upcoming-added-tag" title="Já está na sua lista">✓ Na Lista</span>
            ` : `
              <button
                type="button"
                class="quick-ep-btn"
                data-action="add-upcoming"
                data-id="${this.escapeHTML(anime.id)}"
                title="Adicionar à sua lista (Planejo Ver)"
              >+ Lista</button>
            `}
          </div>
        </td>
      </tr>
    `;
  },

  sanitizeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^(https?:\/\/|\/|\.\/)/i.test(trimmed)) {
      return encodeURI(trimmed);
    }
    return '';
  },

  escapeHTML(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
};
