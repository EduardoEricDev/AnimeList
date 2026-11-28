/* ==========================================================================
   App Module - Main Entrypoint, Event Routing, Filtering & Sorting
   ========================================================================== */

import { Storage } from './storage.js';
import { Render } from './render.js';
import { Modal } from './modal.js';
import { Api, getEffectiveAiringDay, formatUpcomingDate, getUpcomingSortKey, matchesAnimeQuery } from './api.js';
import { Auth } from './auth.js';
import { Sync } from './sync.js';

class App {
  constructor() {
    this.currentFilter = 'all';
    this.lastPersonalFilter = 'all';
    this.currentView = 'gallery';
    this.searchQuery = '';
    this.searchScope = 'global';    // 'global' | 'tab'
    this.globalSearchCache = new Map();
    this.upcomingSearchCache = new Map();
    this.searchDebounceTimer = null;
    this.activeSearchToken = 0;
    this.isSearchingGlobal = false;
    this.isLoadingMoreSearch = false;
    this.globalSearchState = { query: '', items: [], page: 1, hasNextPage: false };
    this.upcomingSearchState = { query: '', items: [], page: 1, hasNextPage: false };
    this.sortBy = 'updated';
    this.personalAiringDay = 'all'; // 'all' | 'airing' | '0'..'6'
    this.personalAiringSyncState = 'idle'; // 'idle' | 'syncing' | 'done'
    this._personalSyncPromise = null;
    const systemYear = new Date().getFullYear();
    this.recentCategory = 'seasonal'; // 'seasonal' | 'airing' | 'trending'
    this.recentYear = systemYear;
    this.recentSeason = 'all';        // 'all' | 'past' | 'winter' | 'spring' | 'summer' | 'fall'
    this.recentAiringDay = 'all';     // 'all' | '0'..'6'
    this.recentAnimesCache = {};
    this.isLoadingRecent = false;
    this.upcomingFilter = 'all';     // 'all' | 'dated' | 'announced'
    this.upcomingFormat = 'all';     // 'all' | 'TV' | 'MOVIE' | 'OTHER'
    this.upcomingSort = 'popularity'; // 'popularity' | 'date'
    this.upcomingAnimesCache = [];
    this.upcomingPage = 0;
    this.upcomingHasNextPage = false;
    this.isLoadingMoreUpcoming = false;
    this.authMode = 'login';          // 'login' | 'register'
    this.googleInitialized = false;
  }

  init() {
    // Initialize Modal interactions
    Modal.init((toastMsg) => {
      this.refreshUI(toastMsg);
      Sync.triggerDebouncedSync();
    });

    this.annotateTodayOption();
    this.bindHeaderActions();
    this.bindAuthActions();
    this.bindFilterTabs();
    this.bindViewSwitcher();
    this.bindSearchAndSort();
    this.bindListInteractions();
    this.bindBackupActions();

    // Listen for cloud sync completion
    window.addEventListener('animelist:synced', () => {
      this.refreshUI();
      this.ensurePersonalAiringSynced(true);
    });

    // Check cloud session & initial sync
    if (Auth.isLoggedIn()) {
      Auth.checkSession().then((user) => {
        this.renderAuthHeader();
        if (user) {
          Sync.sync().then(res => {
            if (res.synced) {
              this.showToast('Nuvem sincronizada');
            }
          });
        }
      });
    }

    // Initial render
    this.renderAuthHeader();
    this.refreshUI();

    // Lazily verify live airing status & release days for personal list
    setTimeout(() => {
      this.ensurePersonalAiringSynced();
    }, 150);
  }

  annotateTodayOption() {
    const select = document.getElementById('personalAiringDaySelect');
    if (!select) return;
    const todayStr = String(new Date().getDay());
    const todayOpt = Array.from(select.options).find(opt => opt.value === todayStr);
    if (todayOpt && !todayOpt.textContent.includes('(Hoje)')) {
      todayOpt.textContent = `${todayOpt.textContent} (Hoje)`;
    }
  }

  async ensurePersonalAiringSynced(force = false) {
    if (!force && this.personalAiringSyncState === 'done') return;
    if (this._personalSyncPromise && !force) return this._personalSyncPromise;

    const currentList = Storage.getAll();
    if (currentList.length === 0) {
      this.personalAiringSyncState = 'done';
      return;
    }

    this.personalAiringSyncState = 'syncing';
    if (this.personalAiringDay !== 'all' && this.currentFilter !== 'recent_releases' && this.currentFilter !== 'upcoming_releases') {
      this.refreshUI();
    }

    const runSync = async () => {
      try {
        const snapshot = Storage.getAll();
        const { animes: syncedList, changed } = await Api.syncPersonalAiringStatus(snapshot);
        if (changed) {
          const syncedById = new Map(syncedList.map(a => [a.id, a]));
          const latest = Storage.getAll();
          let applied = false;
          const mergedLatest = latest.map(item => {
            const updated = syncedById.get(item.id);
            if (!updated) return item;
            if (
              Boolean(item.isOngoing) !== Boolean(updated.isOngoing) ||
              (item.nextAiringAt || null) !== (updated.nextAiringAt || null) ||
              (item.airingDay ?? null) !== (updated.airingDay ?? null) ||
              item.totalEpisodes !== updated.totalEpisodes
            ) {
              applied = true;
              return {
                ...item,
                isOngoing: updated.isOngoing,
                nextAiringAt: updated.nextAiringAt,
                airingDay: updated.airingDay,
                totalEpisodes: updated.totalEpisodes
              };
            }
            return item;
          });
          if (applied) {
            Storage.saveAll(mergedLatest);
          }
        }
      } catch (err) {
        console.warn('Falha ao sincronizar dias de lançamento da lista pessoal:', err);
      } finally {
        this.personalAiringSyncState = 'done';
        this._personalSyncPromise = null;
        if (this.currentFilter !== 'recent_releases' && this.currentFilter !== 'upcoming_releases') {
          this.refreshUI();
        }
      }
    };

    this._personalSyncPromise = runSync();
    return this._personalSyncPromise;
  }

  bindHeaderActions() {
    const btnNewAnime = document.getElementById('btnOpenAddModal');
    const fabAddAnime = document.getElementById('fabAddAnime');

    btnNewAnime?.addEventListener('click', () => Modal.openAddModal());
    fabAddAnime?.addEventListener('click', () => Modal.openAddModal());

    // Show floating bottom-right button only after scrolling past the inline button
    let scrollRafPending = false;
    const updateFabVisibility = () => {
      scrollRafPending = false;
      if (!btnNewAnime || !fabAddAnime) return;
      const headerHeight = document.querySelector('.app-header')?.offsetHeight || 64;
      const rect = btnNewAnime.getBoundingClientRect();
      const isOutOfView = rect.bottom <= headerHeight + 8 || rect.top >= window.innerHeight;
      fabAddAnime.classList.toggle('visible', isOutOfView);
      fabAddAnime.setAttribute('aria-hidden', String(!isOutOfView));
      fabAddAnime.tabIndex = isOutOfView ? 0 : -1;
    };

    const scheduleFabCheck = () => {
      if (!scrollRafPending) {
        scrollRafPending = true;
        requestAnimationFrame(updateFabVisibility);
      }
    };

    window.addEventListener('scroll', scheduleFabCheck, { passive: true });
    window.addEventListener('resize', scheduleFabCheck, { passive: true });
    updateFabVisibility();

    // Dynamic delegate for empty state button
    document.addEventListener('click', (e) => {
      const target = e.target;
      if (target && (target.id === 'btnOpenAddModalEmpty' || target.closest('#btnOpenAddModalEmpty'))) {
        Modal.openAddModal();
      }
    });
  }

  renderAuthHeader() {
    const container = document.getElementById('authHeaderContainer');
    if (!container) return;

    if (Auth.isLoggedIn()) {
      const user = Auth.getUser() || {};
      const displayName = user.name || (user.email ? user.email.split('@')[0] : 'Usuário');
      const avatarHtml = user.avatarUrl
        ? `<img class="user-avatar-img" src="${Render.escapeHTML(user.avatarUrl)}" alt="" referrerpolicy="no-referrer" />`
        : '<span class="user-cloud-status"></span>';

      container.innerHTML = `
        <div class="user-profile-menu">
          <button class="btn btn-user" id="btnUserMenu" title="Menu da Conta na Nuvem">
            ${avatarHtml}
            <span>${Render.escapeHTML(displayName)}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
          <div class="user-dropdown-menu" id="userDropdown">
            <div class="user-dropdown-header">
              <span class="user-email-text" title="${Render.escapeHTML(user.email || '')}">${Render.escapeHTML(user.email || '')}</span>
              <span class="user-sync-text">✓ Cloudflare D1 Conectado</span>
            </div>
            <button class="user-dropdown-item" id="btnForceSync">
              🔄 Sincronizar Agora
            </button>
            <button class="user-dropdown-item danger" id="btnLogout">
              🚪 Sair da Conta
            </button>
          </div>
        </div>
      `;
    } else {
      container.innerHTML = `
        <button class="btn" id="btnOpenAuthModal" title="Conectar ou sincronizar com o banco de dados na nuvem">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
          <span>Nuvem • Entrar</span>
        </button>
      `;
    }
  }

  bindAuthActions() {
    const modalAuth = document.getElementById('modalAuth');
    const formAuth = document.getElementById('formAuth');
    const tabLogin = document.getElementById('tabAuthLogin');
    const tabRegister = document.getElementById('tabAuthRegister');
    const groupName = document.getElementById('groupAuthName');
    const submitText = document.getElementById('btnSubmitAuthText');
    const spinner = document.getElementById('authSpinner');
    const alertBox = document.getElementById('authAlert');
    const googleBtnContainer = document.getElementById('googleSignInBtn');
    const googleStatusBox = document.getElementById('googleAuthStatus');

    const showAuthError = (err) => {
      console.error('Erro de autenticação:', err);
      if (alertBox) {
        alertBox.className = 'auth-alert error';
        let msg = err.message || 'Erro ao comunicar com o servidor.';
        if (msg === 'Failed to fetch') {
          msg = 'Não foi possível conectar ao servidor Cloudflare. Verifique a conexão ou tente novamente em instantes.';
        }
        alertBox.textContent = msg;
        alertBox.style.display = 'block';
      }
    };

    const completeAuthSuccess = async (result) => {
      const syncLocal = document.getElementById('checkSyncLocalData')?.checked;
      this.renderAuthHeader();

      // Sincroniza dados locais se o usuário marcou
      if (syncLocal) {
        await Sync.sync();
      }

      Modal.closeAll();
      formAuth?.reset();
      this.showToast(result.message || 'Conectado com sucesso à nuvem!');
      this.refreshUI();
    };

    const handleGoogleCredential = async (response) => {
      if (!response?.credential) return;
      if (spinner) spinner.style.display = 'block';
      if (submitText) submitText.style.display = 'none';
      if (alertBox) alertBox.style.display = 'none';

      try {
        const result = await Auth.loginWithGoogle(response.credential);
        await completeAuthSuccess(result);
      } catch (err) {
        showAuthError(err);
      } finally {
        if (spinner) spinner.style.display = 'none';
        if (submitText) submitText.style.display = 'inline';
      }
    };

    const ensureGoogleSignInRendered = async (attempt = 0) => {
      if (!googleBtnContainer) return;

      const clientId = await Auth.getGoogleClientId();
      if (!clientId) {
        googleBtnContainer.innerHTML = '';
        if (googleStatusBox) {
          googleStatusBox.textContent = 'Login com Google aguardando configuração do GOOGLE_CLIENT_ID.';
          googleStatusBox.style.display = 'block';
        }
        return;
      }

      if (window.google?.accounts?.id) {
        if (googleStatusBox) googleStatusBox.style.display = 'none';
        if (!this.googleInitialized) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: handleGoogleCredential
          });
          this.googleInitialized = true;
        }
        googleBtnContainer.innerHTML = '';
        window.google.accounts.id.renderButton(googleBtnContainer, {
          theme: 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          width: 360,
          locale: 'pt-BR'
        });
      } else if (attempt < 15) {
        setTimeout(() => ensureGoogleSignInRendered(attempt + 1), 250);
      } else if (googleStatusBox) {
        googleStatusBox.textContent = 'SDK do Google indisponível (verifique sua conexão ou bloqueador de scripts).';
        googleStatusBox.style.display = 'block';
      }
    };

    // Switch between Login and Register tabs
    const setAuthMode = (mode) => {
      this.authMode = mode;
      if (alertBox) alertBox.style.display = 'none';

      if (mode === 'login') {
        tabLogin?.classList.add('active');
        tabRegister?.classList.remove('active');
        if (groupName) groupName.style.display = 'none';
        if (submitText) submitText.textContent = 'Entrar';
        const modalTitle = document.getElementById('modalAuthTitle');
        if (modalTitle) modalTitle.textContent = 'Entrar na Nuvem';
      } else {
        tabRegister?.classList.add('active');
        tabLogin?.classList.remove('active');
        if (groupName) groupName.style.display = 'block';
        if (submitText) submitText.textContent = 'Criar Conta';
        const modalTitle = document.getElementById('modalAuthTitle');
        if (modalTitle) modalTitle.textContent = 'Criar Conta na Nuvem';
      }
    };

    tabLogin?.addEventListener('click', () => setAuthMode('login'));
    tabRegister?.addEventListener('click', () => setAuthMode('register'));

    // Delegate clicks for open modal, dropdown menu, sync & logout
    document.addEventListener('click', (e) => {
      const target = e.target;

      // 1. Open Auth Modal
      if (target && (target.id === 'btnOpenAuthModal' || target.closest('#btnOpenAuthModal'))) {
        setAuthMode('login');
        if (formAuth) formAuth.reset();
        if (alertBox) alertBox.style.display = 'none';
        modalAuth?.classList.add('open');
        document.body.style.overflow = 'hidden';
        ensureGoogleSignInRendered();
        setTimeout(() => document.getElementById('inputAuthEmail')?.focus(), 80);
        return;
      }

      // 2. Toggle user dropdown
      const btnUserMenu = target.closest('#btnUserMenu');
      const userDropdown = document.getElementById('userDropdown');
      if (btnUserMenu) {
        e.stopPropagation();
        userDropdown?.classList.toggle('open');
        return;
      }

      // Close dropdown when clicking outside
      if (userDropdown && userDropdown.classList.contains('open') && !target.closest('.user-profile-menu')) {
        userDropdown.classList.remove('open');
      }

      // 3. Force Sync Action
      if (target && (target.id === 'btnForceSync' || target.closest('#btnForceSync'))) {
        userDropdown?.classList.remove('open');
        this.showToast('Sincronizando com Cloudflare D1...');
        Sync.sync().then(res => {
          if (res.synced) {
            this.showToast(`Sincronizado! ${res.count} animes na nuvem.`);
            this.refreshUI();
          } else {
            this.showToast(res.message || 'Erro ao sincronizar.');
          }
        });
        return;
      }

      // 4. Logout Action
      if (target && (target.id === 'btnLogout' || target.closest('#btnLogout'))) {
        userDropdown?.classList.remove('open');
        Auth.clearSession();
        this.renderAuthHeader();
        this.showToast('Você saiu da sua conta.');
        return;
      }
    });

    // Handle Form Submit
    formAuth?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('inputAuthEmail')?.value.trim();
      const password = document.getElementById('inputAuthPassword')?.value;
      const name = document.getElementById('inputAuthName')?.value.trim();

      if (!email || !password) return;

      if (spinner) spinner.style.display = 'block';
      if (submitText) submitText.style.display = 'none';
      if (alertBox) alertBox.style.display = 'none';

      try {
        let result;
        if (this.authMode === 'login') {
          result = await Auth.login(email, password);
        } else {
          result = await Auth.register(email, password, name);
        }

        await completeAuthSuccess(result);
      } catch (err) {
        showAuthError(err);
      } finally {
        if (spinner) spinner.style.display = 'none';
        if (submitText) submitText.style.display = 'inline';
      }
    });
  }

  bindFilterTabs() {
    const tabs = document.querySelectorAll('.tab-btn');
    const filterTabsNav = document.querySelector('.filter-tabs');
    const btnBrowseAnimes = document.getElementById('btnBrowseAnimes');
    const btnUpcomingAnimes = document.getElementById('btnUpcomingAnimes');
    const btnHomeBrand = document.getElementById('btnHomeBrand');
    const searchInput = document.getElementById('filterSearchInput');
    const viewSwitcher = document.querySelector('.view-switcher');
    const sortSelect = document.getElementById('sortSelect');
    const personalAiringDaySelect = document.getElementById('personalAiringDaySelect');

    const syncControlsVisibility = ({ showViewSwitcher = true, showPersonalControls = true } = {}) => {
      if (viewSwitcher) viewSwitcher.style.display = showViewSwitcher ? 'flex' : 'none';
      if (sortSelect) sortSelect.style.display = showPersonalControls ? 'block' : 'none';
      if (personalAiringDaySelect) personalAiringDaySelect.style.display = showPersonalControls ? 'block' : 'none';
    };

    const activatePersonalFilter = (filterKey) => {
      this.currentFilter = filterKey;
      this.lastPersonalFilter = filterKey;
      btnBrowseAnimes?.classList.remove('active');
      btnUpcomingAnimes?.classList.remove('active');
      tabs.forEach(t => {
        t.classList.toggle('active', (t.getAttribute('data-filter') || 'all') === filterKey);
      });
      syncControlsVisibility({ showViewSwitcher: true, showPersonalControls: true });
      this.refreshUI();
    };

    btnHomeBrand?.addEventListener('click', () => {
      if (this.searchQuery || (searchInput && searchInput.value)) {
        this.clearSearch({ skipRefresh: true });
      }
      if (this.personalAiringDay !== 'all') {
        this.personalAiringDay = 'all';
        if (personalAiringDaySelect) personalAiringDaySelect.value = 'all';
      }
      activatePersonalFilter('all');
      if (filterTabsNav) {
        filterTabsNav.scrollLeft = 0;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    tabs.forEach(tab => {
      tab.addEventListener('click', (e) => {
        const filterKey = e.currentTarget.getAttribute('data-filter') || 'all';
        activatePersonalFilter(filterKey);
      });
    });

    btnBrowseAnimes?.addEventListener('click', () => {
      if (this.currentFilter === 'recent_releases') {
        activatePersonalFilter(this.lastPersonalFilter || 'all');
        return;
      }

      if (this.currentFilter !== 'recent_releases' && this.currentFilter !== 'upcoming_releases') {
        this.lastPersonalFilter = this.currentFilter || 'all';
      }
      this.currentFilter = 'recent_releases';
      tabs.forEach(t => t.classList.remove('active'));
      btnUpcomingAnimes?.classList.remove('active');
      btnBrowseAnimes.classList.add('active');
      syncControlsVisibility({ showViewSwitcher: false, showPersonalControls: false });
      this.refreshUI();
      if (this.searchQuery.length >= 2 && this.searchScope === 'global') {
        this.triggerGlobalSearch(true);
      }
    });

    btnUpcomingAnimes?.addEventListener('click', () => {
      if (this.currentFilter === 'upcoming_releases') {
        activatePersonalFilter(this.lastPersonalFilter || 'all');
        return;
      }

      if (this.currentFilter !== 'recent_releases' && this.currentFilter !== 'upcoming_releases') {
        this.lastPersonalFilter = this.currentFilter || 'all';
      }
      this.currentFilter = 'upcoming_releases';
      tabs.forEach(t => t.classList.remove('active'));
      btnBrowseAnimes?.classList.remove('active');
      btnUpcomingAnimes.classList.add('active');
      syncControlsVisibility({ showViewSwitcher: true, showPersonalControls: false });
      this.refreshUI();
      if (this.searchQuery.length >= 2 && this.searchScope === 'global') {
        this.triggerGlobalSearch(true);
      }
    });
  }

  bindViewSwitcher() {
    const btnGallery = document.getElementById('btnViewGallery');
    const btnTable = document.getElementById('btnViewTable');

    btnGallery?.addEventListener('click', () => {
      this.currentView = 'gallery';
      btnGallery.classList.add('active');
      btnTable?.classList.remove('active');
      this.refreshUI();
    });

    btnTable?.addEventListener('click', () => {
      this.currentView = 'table';
      btnTable.classList.add('active');
      btnGallery?.classList.remove('active');
      this.refreshUI();
    });
  }

  bindSearchAndSort() {
    const searchInput = document.getElementById('filterSearchInput');
    const clearBtn = document.getElementById('btnClearSearch');

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.trim();
        this.updateSearchControlsUI();
        this.refreshUI();

        if (this.searchScope === 'global' && this.searchQuery.length >= 2) {
          this.triggerGlobalSearch(false);
        } else {
          clearTimeout(this.searchDebounceTimer);
          this.activeSearchToken++;
          this.isSearchingGlobal = false;
          this.updateSearchControlsUI();
        }
      });

      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.searchQuery) {
          e.preventDefault();
          this.clearSearch();
        }
      });
    }

    clearBtn?.addEventListener('click', () => {
      this.clearSearch();
      searchInput?.focus();
    });

    const sortSelect = document.getElementById('sortSelect');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        this.sortBy = e.target.value;
        this.refreshUI();
      });
    }

    const personalAiringDaySelect = document.getElementById('personalAiringDaySelect');
    if (personalAiringDaySelect) {
      personalAiringDaySelect.addEventListener('change', (e) => {
        this.personalAiringDay = e.target.value || 'all';
        if (this.personalAiringDay !== 'all' && this.personalAiringSyncState === 'idle') {
          this.ensurePersonalAiringSynced();
        }
        this.refreshUI();
      });
    }
  }

  bindListInteractions() {
    const listContainer = document.getElementById('animesViewContainer');
    if (!listContainer) return;

    // Handle select dropdowns inside Recent Releases (Ano e Temporada) and Upcoming (Formato e Ordenar)
    listContainer.addEventListener('change', (e) => {
      const target = e.target;
      if (target.id === 'recentYearSelect') {
        this.recentYear = parseInt(target.value, 10) || new Date().getFullYear();
        this.loadAndRenderRecent();
      } else if (target.id === 'recentSeasonSelect') {
        this.recentSeason = target.value || 'all';
        this.loadAndRenderRecent();
      } else if (target.id === 'upcomingFormatSelect') {
        this.upcomingFormat = target.value || 'all';
        this.loadAndRenderUpcoming();
      } else if (target.id === 'upcomingSortSelect') {
        this.upcomingSort = target.value || 'popularity';
        this.loadAndRenderUpcoming();
      }
    });

    listContainer.addEventListener('click', async (e) => {
      const target = e.target;

      // 1. Sub-filter buttons inside Recent Releases (Por Temporada, Airing, Trending)
      const recentFilterBtn = target.closest('.recent-filter-btn');
      if (recentFilterBtn) {
        this.recentCategory = recentFilterBtn.getAttribute('data-category') || 'seasonal';
        this.loadAndRenderRecent();
        return;
      }

      // 1b. Weekday filter buttons inside Em Exibição Agora
      const dayFilterBtn = target.closest('.day-filter-btn');
      if (dayFilterBtn) {
        this.recentAiringDay = dayFilterBtn.getAttribute('data-airing-day') || 'all';
        this.loadAndRenderRecent();
        return;
      }

      // 1c. Clear airing day filters from empty state buttons
      const clearPersonalDayBtn = target.closest('[data-action="clear-airing-day-filter"]');
      if (clearPersonalDayBtn) {
        this.personalAiringDay = 'all';
        const personalSelect = document.getElementById('personalAiringDaySelect');
        if (personalSelect) personalSelect.value = 'all';
        this.refreshUI();
        return;
      }

      const clearRecentDayBtn = target.closest('[data-action="clear-recent-airing-day"]');
      if (clearRecentDayBtn) {
        this.recentAiringDay = 'all';
        this.loadAndRenderRecent();
        return;
      }

      // 1d. Upcoming filters & actions
      const upcomingFilterBtn = target.closest('.upcoming-filter-btn');
      if (upcomingFilterBtn) {
        this.upcomingFilter = upcomingFilterBtn.getAttribute('data-upcoming-filter') || 'all';
        this.loadAndRenderUpcoming();
        return;
      }

      const resetUpcomingBtn = target.closest('[data-action="reset-upcoming-filters"]');
      if (resetUpcomingBtn) {
        this.upcomingFilter = 'all';
        this.upcomingFormat = 'all';
        this.loadAndRenderUpcoming();
        return;
      }

      const clearSearchActionBtn = target.closest('[data-action="clear-search"]');
      if (clearSearchActionBtn) {
        this.clearSearch();
        return;
      }

      const toggleSearchScopeBtn = target.closest('[data-action="toggle-search-scope"]');
      if (toggleSearchScopeBtn) {
        this.searchScope = this.searchScope === 'global' ? 'tab' : 'global';
        if (this.searchScope === 'global' && this.searchQuery.length >= 2) {
          this.triggerGlobalSearch(true);
        } else {
          clearTimeout(this.searchDebounceTimer);
          this.isSearchingGlobal = false;
          this.updateSearchControlsUI();
        }
        this.refreshUI();
        return;
      }

      const loadMoreGlobalSearchBtn = target.closest('[data-action="load-more-global-search"]');
      if (loadMoreGlobalSearchBtn) {
        this.loadMoreGlobalSearch();
        return;
      }

      const loadMoreUpcomingBtn = target.closest('[data-action="load-more-upcoming"]');
      if (loadMoreUpcomingBtn) {
        this.loadMoreUpcoming();
        return;
      }

      const addUpcomingBtn = target.closest('[data-action="add-upcoming"]');
      if (addUpcomingBtn) {
        e.stopPropagation();
        const animeId = addUpcomingBtn.getAttribute('data-id');
        const animeData = this.findExternalAnimeById(animeId);
        if (animeData) {
          Modal.openAddPreviewModal(animeData);
        }
        return;
      }

      // 1e. Click on Upcoming gallery card (outside links) -> preview or open detail if in list
      const upcomingCard = target.closest('.upcoming-anime-card');
      if (upcomingCard && this.currentFilter === 'upcoming_releases') {
        if (target.closest('a')) return;
        const animeId = upcomingCard.getAttribute('data-id');
        const allAnimes = Storage.getAll();
        const localMatch = allAnimes.find(a => a.id === animeId);
        if (localMatch) {
          Modal.openDetailModal(localMatch.id);
        } else {
          const animeData = this.findExternalAnimeById(animeId);
          if (animeData) {
            Modal.openAddPreviewModal(animeData);
          }
        }
        return;
      }

      // 2. Quick add from Recent Releases or Global Search -> opens Notion Detail Preview to categorize before saving
      const addRecentBtn = target.closest('[data-action="add-recent"]');
      if (addRecentBtn) {
        e.stopPropagation();
        const animeId = addRecentBtn.getAttribute('data-id');
        const animeData = this.findExternalAnimeById(animeId);
        if (animeData) {
          Modal.openAddPreviewModal(animeData);
        }
        return;
      }

      // 3. Click on Recent / Global Search Anime card to preview/categorize or view if already in list
      const recentCard = target.closest('.recent-anime-card');
      if (recentCard) {
        const animeId = recentCard.getAttribute('data-id');
        const allAnimes = Storage.getAll();
        const localMatch = allAnimes.find(a => a.id === animeId);
        if (localMatch) {
          Modal.openDetailModal(localMatch.id);
        } else {
          const animeData = this.findExternalAnimeById(animeId);
          if (animeData) {
            Modal.openAddPreviewModal(animeData);
          }
        }
        return;
      }

      // 4. Quick favorite toggle (Personal list)
      const favBtn = target.closest('[data-action="toggle-fav"]');
      if (favBtn) {
        e.stopPropagation();
        const animeId = favBtn.getAttribute('data-id');
        if (animeId) {
          const isFav = Storage.toggleFavorite(animeId);
          this.refreshUI(isFav ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
        }
        return;
      }

      // 5. Quick +1 episode
      const incBtn = target.closest('[data-action="increment-ep"]');
      if (incBtn) {
        e.stopPropagation();
        const animeId = incBtn.getAttribute('data-id');
        if (animeId) {
          const anime = Storage.getById(animeId);
          if (anime) {
            Storage.updateCurrentEpisode(animeId, (anime.currentEpisode || 0) + 1);
            this.refreshUI(`Episódio ${(anime.currentEpisode || 0) + 1} assistido!`);
          }
        }
        return;
      }

      // 6. Quick -1 episode (in Table view)
      const decBtn = target.closest('[data-action="decrement-ep"]');
      if (decBtn) {
        e.stopPropagation();
        const animeId = decBtn.getAttribute('data-id');
        if (animeId) {
          const anime = Storage.getById(animeId);
          if (anime) {
            Storage.updateCurrentEpisode(animeId, Math.max(0, (anime.currentEpisode || 0) - 1));
            this.refreshUI();
          }
        }
        return;
      }

      // 7. Open Anime Detail Drawer (Personal list only)
      if (this.currentFilter === 'recent_releases' || this.currentFilter === 'upcoming_releases') {
        return;
      }
      const animeCard = target.closest('.anime-card, .anime-table:not(.upcoming-table) tbody tr');
      if (animeCard) {
        const animeId = animeCard.getAttribute('data-id');
        if (animeId) {
          Modal.openDetailModal(animeId);
        }
      }
    });
  }

  bindBackupActions() {
    const btnExport = document.getElementById('btnExportBackup');
    const btnImport = document.getElementById('btnImportBackup');
    const fileInput = document.getElementById('backupFileInput');

    btnExport?.addEventListener('click', () => {
      Storage.exportToJson();
      this.showToast('Backup exportado com sucesso!');
    });

    btnImport?.addEventListener('click', () => {
      fileInput?.click();
    });

    fileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result;
        const res = Storage.importFromJson(content);
        if (res.success) {
          this.refreshUI(res.message);
          this.ensurePersonalAiringSynced(true);
        } else {
          alert(res.message);
        }
        // Reset file input
        fileInput.value = '';
      };
      reader.readAsText(file);
    });
  }

  updateSearchControlsUI() {
    const clearBtn = document.getElementById('btnClearSearch');
    const spinner = document.getElementById('globalSearchSpinner');
    if (clearBtn) {
      clearBtn.style.display = this.searchQuery ? 'inline-flex' : 'none';
    }
    if (spinner) {
      const showSpin = Boolean(this.isSearchingGlobal && this.searchScope === 'global' && this.searchQuery.length >= 2);
      spinner.style.display = showSpin ? 'block' : 'none';
    }
  }

  clearSearch({ skipRefresh = false } = {}) {
    const searchInput = document.getElementById('filterSearchInput');
    if (searchInput) searchInput.value = '';
    clearTimeout(this.searchDebounceTimer);
    this.activeSearchToken++;
    this.searchQuery = '';
    this.isSearchingGlobal = false;
    this.isLoadingMoreSearch = false;
    this.globalSearchState = { query: '', items: [], page: 1, hasNextPage: false };
    this.upcomingSearchState = { query: '', items: [], page: 1, hasNextPage: false };
    this.updateSearchControlsUI();
    if (!skipRefresh) {
      this.refreshUI();
    }
  }

  findExternalAnimeById(animeId) {
    if (!animeId) return null;
    const cacheKey = `${this.recentCategory}_${this.recentYear}_${this.recentSeason}`;
    const pools = [
      this.globalSearchState?.items,
      this.recentAnimesCache?.[cacheKey],
      this.upcomingSearchState?.items,
      this.upcomingAnimesCache
    ];
    for (const pool of pools) {
      if (Array.isArray(pool)) {
        const found = pool.find(a => a && a.id === animeId);
        if (found) return found;
      }
    }
    return null;
  }

  triggerGlobalSearch(forceImmediate = false) {
    if (this.searchScope !== 'global' || this.searchQuery.length < 2) return;

    const querySnapshot = this.searchQuery;
    const queryKey = querySnapshot.toLowerCase();
    const needsUpcoming = this.currentFilter === 'upcoming_releases';

    const cachedGlobal = this.globalSearchCache.get(queryKey);
    const cachedUpcoming = needsUpcoming ? this.upcomingSearchCache.get(queryKey) : null;

    if (cachedGlobal && (!needsUpcoming || cachedUpcoming)) {
      this.globalSearchState = {
        query: querySnapshot,
        items: [...cachedGlobal.items],
        page: cachedGlobal.page,
        hasNextPage: cachedGlobal.hasNextPage
      };
      if (cachedUpcoming) {
        this.upcomingSearchState = {
          query: querySnapshot,
          items: [...cachedUpcoming.items],
          page: cachedUpcoming.page,
          hasNextPage: cachedUpcoming.hasNextPage
        };
      }
      this.isSearchingGlobal = false;
      this.updateSearchControlsUI();
      this.refreshUI();
      return;
    }

    clearTimeout(this.searchDebounceTimer);
    this.isSearchingGlobal = true;
    this.updateSearchControlsUI();

    const executeSearch = async () => {
      const token = ++this.activeSearchToken;
      try {
        const globalPromise = cachedGlobal
          ? Promise.resolve(cachedGlobal)
          : Api.searchGlobalCatalog(querySnapshot, { page: 1, perPage: 24 });
        const upcomingPromise = needsUpcoming
          ? (cachedUpcoming
              ? Promise.resolve(cachedUpcoming)
              : Api.searchUpcomingReleases(querySnapshot, { page: 1, perPage: 36 }))
          : Promise.resolve(null);

        const [globalRes, upcomingRes] = await Promise.all([globalPromise, upcomingPromise]);

        if (!cachedGlobal && globalRes) {
          this.globalSearchCache.set(queryKey, globalRes);
        }
        if (needsUpcoming && !cachedUpcoming && upcomingRes) {
          this.upcomingSearchCache.set(queryKey, upcomingRes);
        }

        if (token !== this.activeSearchToken || this.searchQuery.toLowerCase() !== queryKey) {
          return;
        }

        if (globalRes) {
          this.globalSearchState = {
            query: querySnapshot,
            items: [...(globalRes.items || [])],
            page: globalRes.page || 1,
            hasNextPage: Boolean(globalRes.hasNextPage)
          };
        }
        if (upcomingRes) {
          this.upcomingSearchState = {
            query: querySnapshot,
            items: [...(upcomingRes.items || [])],
            page: upcomingRes.page || 1,
            hasNextPage: Boolean(upcomingRes.hasNextPage)
          };
        }
      } catch (err) {
        console.warn('Falha na busca global:', err);
      } finally {
        if (token === this.activeSearchToken) {
          this.isSearchingGlobal = false;
          this.updateSearchControlsUI();
          this.refreshUI();
        }
      }
    };

    if (forceImmediate) {
      executeSearch();
    } else {
      this.searchDebounceTimer = setTimeout(executeSearch, 350);
    }
  }

  async loadMoreGlobalSearch() {
    if (
      this.isLoadingMoreSearch ||
      !this.globalSearchState?.hasNextPage ||
      this.searchQuery.length < 2
    ) {
      return;
    }

    const querySnapshot = this.globalSearchState.query || this.searchQuery;
    const queryKey = querySnapshot.toLowerCase();
    const nextPage = (this.globalSearchState.page || 1) + 1;

    this.isLoadingMoreSearch = true;
    this.refreshUI();

    try {
      const res = await Api.searchGlobalCatalog(querySnapshot, { page: nextPage, perPage: 24 });
      if (this.searchQuery.toLowerCase() !== queryKey) return;

      const merged = [...this.globalSearchState.items];
      for (const item of (res.items || [])) {
        if (item && !Api.findExactMatch(item, merged)) {
          merged.push(item);
        }
      }

      this.globalSearchState = {
        query: querySnapshot,
        items: merged,
        page: res.page || nextPage,
        hasNextPage: Boolean(res.hasNextPage)
      };

      this.globalSearchCache.set(queryKey, {
        items: [...merged],
        page: this.globalSearchState.page,
        hasNextPage: this.globalSearchState.hasNextPage
      });
    } catch (err) {
      console.warn('Erro ao carregar mais resultados da busca global:', err);
    } finally {
      this.isLoadingMoreSearch = false;
      this.refreshUI();
    }
  }

  filterAndSortAnimes(animes) {
    let list = [...animes];

    const bypassTabFilter = Boolean(this.searchQuery && this.searchScope === 'global');

    // Status / Category Filter (bypassed during global search so all personal tabs are searched)
    if (!bypassTabFilter) {
      if (this.currentFilter === 'favorites') {
        list = list.filter(a => a.favorite);
      } else if (this.currentFilter !== 'all' && this.currentFilter !== 'recent_releases' && this.currentFilter !== 'upcoming_releases') {
        list = list.filter(a => a.status === this.currentFilter);
      }
    }

    // Release Day Filter (personal list - only active ongoing animes)
    if (this.personalAiringDay !== 'all') {
      list = list.filter(a => {
        if (!a.isOngoing) return false;
        if (this.personalAiringDay === 'airing') return true;
        const day = getEffectiveAiringDay(a);
        return day !== null && String(day) === String(this.personalAiringDay);
      });
    }

    // Search Query Filter
    if (this.searchQuery) {
      list = list.filter(a => matchesAnimeQuery(a, this.searchQuery));
    }

    // Sorter
    list.sort((a, b) => {
      if (this.sortBy === 'score') {
        return (b.score || 0) - (a.score || 0);
      }
      if (this.sortBy === 'title') {
        return (a.title || '').localeCompare(b.title || '');
      }
      if (this.sortBy === 'episodes') {
        return (b.currentEpisode || 0) - (a.currentEpisode || 0);
      }
      // default: updated (most recent first)
      const dateA = new Date(a.updatedAt || 0).getTime();
      const dateB = new Date(b.updatedAt || 0).getTime();
      return dateB - dateA;
    });

    return list;
  }

  async loadAndRenderRecent() {
    const container = document.getElementById('animesViewContainer');
    const allAnimes = Storage.getAll();
    if (!container) return;

    const cacheKey = `${this.recentCategory}_${this.recentYear}_${this.recentSeason}`;
    const isGlobalSearch = Boolean(this.searchScope === 'global' && this.searchQuery.length >= 2);

    if (!isGlobalSearch && (!this.recentAnimesCache[cacheKey] || this.recentAnimesCache[cacheKey].length === 0)) {
      this.isLoadingRecent = true;
      Render.renderRecentReleases([], allAnimes, container, {
        category: this.recentCategory,
        year: this.recentYear,
        season: this.recentSeason,
        airingDay: this.recentAiringDay,
        searchQuery: this.searchQuery,
        searchScope: this.searchScope,
        isSearchingGlobal: this.isSearchingGlobal
      }, true);

      const data = await Api.getSeasonalReleases({
        year: this.recentYear,
        season: this.recentSeason,
        category: this.recentCategory
      });

      if (data && data.length > 0) {
        this.recentAnimesCache[cacheKey] = data;
      }
      this.isLoadingRecent = false;
    }

    const cached = this.recentAnimesCache[cacheKey] || [];
    let list = [...cached];

    if (!isGlobalSearch && this.recentCategory === 'airing' && this.recentAiringDay !== 'all') {
      list = list.filter(a => {
        const day = getEffectiveAiringDay(a);
        return day !== null && String(day) === String(this.recentAiringDay);
      });
    }

    if (this.searchQuery) {
      const tabMatches = list.filter(a => matchesAnimeQuery(a, this.searchQuery));

      if (isGlobalSearch) {
        const hasFreshGlobal = this.globalSearchState.query.toLowerCase() === this.searchQuery.toLowerCase();
        const globalItems = hasFreshGlobal ? [...this.globalSearchState.items] : [];
        const combined = [...globalItems];
        for (const item of tabMatches) {
          if (!Api.findExactMatch(item, combined)) {
            combined.push(item);
          }
        }
        list = combined;
      } else {
        list = tabMatches;
      }
    }

    Render.renderRecentReleases(list, allAnimes, container, {
      category: this.recentCategory,
      year: this.recentYear,
      season: this.recentSeason,
      airingDay: this.recentAiringDay,
      searchQuery: this.searchQuery,
      searchScope: this.searchScope,
      isSearchingGlobal: this.isSearchingGlobal,
      hasNextPage: isGlobalSearch && this.globalSearchState.query.toLowerCase() === this.searchQuery.toLowerCase()
        ? this.globalSearchState.hasNextPage
        : false,
      isLoadingMore: this.isLoadingMoreSearch
    }, false);
  }

  async loadAndRenderUpcoming() {
    const container = document.getElementById('animesViewContainer');
    const allAnimes = Storage.getAll();
    if (!container) return;

    const isGlobalSearch = Boolean(this.searchScope === 'global' && this.searchQuery.length >= 2);

    if (!isGlobalSearch && this.upcomingPage === 0 && this.upcomingAnimesCache.length === 0) {
      Render.renderUpcomingReleases([], allAnimes, container, {
        filter: this.upcomingFilter,
        format: this.upcomingFormat,
        sort: this.upcomingSort,
        viewMode: this.currentView,
        hasNextPage: false,
        isLoadingMore: false,
        searchQuery: this.searchQuery,
        searchScope: this.searchScope,
        isSearchingGlobal: this.isSearchingGlobal
      }, true);

      const res = await Api.getUpcomingReleases({ page: 1, perPage: 36 });
      this.upcomingAnimesCache = res.items || [];
      this.upcomingPage = res.page || 1;
      this.upcomingHasNextPage = Boolean(res.hasNextPage);
    }

    let list = [...this.upcomingAnimesCache];

    if (isGlobalSearch && this.upcomingSearchState.query.toLowerCase() === this.searchQuery.toLowerCase()) {
      const mergedUpcoming = [...this.upcomingSearchState.items];
      for (const item of list) {
        if (matchesAnimeQuery(item, this.searchQuery) && !Api.findExactMatch(item, mergedUpcoming)) {
          mergedUpcoming.push(item);
        }
      }
      list = mergedUpcoming;
    } else if (this.searchQuery) {
      list = list.filter(a => matchesAnimeQuery(a, this.searchQuery));
    }

    if (this.upcomingFilter === 'dated') {
      list = list.filter(a => formatUpcomingDate(a).kind !== 'announced');
    } else if (this.upcomingFilter === 'announced') {
      list = list.filter(a => formatUpcomingDate(a).kind === 'announced');
    }

    if (this.upcomingFormat === 'TV') {
      list = list.filter(a => a.format === 'TV' || a.format === 'TV_SHORT');
    } else if (this.upcomingFormat === 'MOVIE') {
      list = list.filter(a => a.format === 'MOVIE');
    } else if (this.upcomingFormat === 'OTHER') {
      list = list.filter(a => a.format !== 'TV' && a.format !== 'TV_SHORT' && a.format !== 'MOVIE');
    }

    if (this.upcomingSort === 'date') {
      list.sort((a, b) => {
        const diff = getUpcomingSortKey(a) - getUpcomingSortKey(b);
        return diff !== 0 ? diff : (b.userCount || 0) - (a.userCount || 0);
      });
    } else if (!isGlobalSearch) {
      list.sort((a, b) => (b.userCount || 0) - (a.userCount || 0));
    }

    let globalFallbackAnimes = [];
    let globalHasNextPage = false;
    if (isGlobalSearch && this.globalSearchState.query.toLowerCase() === this.searchQuery.toLowerCase()) {
      globalFallbackAnimes = this.globalSearchState.items.filter(item => !Api.findExactMatch(item, list));
      globalHasNextPage = this.globalSearchState.hasNextPage;
    }

    Render.renderUpcomingReleases(list, allAnimes, container, {
      filter: this.upcomingFilter,
      format: this.upcomingFormat,
      sort: this.upcomingSort,
      viewMode: this.currentView,
      hasNextPage: this.upcomingHasNextPage,
      isLoadingMore: this.isLoadingMoreUpcoming,
      searchQuery: this.searchQuery,
      searchScope: this.searchScope,
      isSearchingGlobal: this.isSearchingGlobal,
      globalFallbackAnimes,
      globalHasNextPage,
      isLoadingMoreGlobal: this.isLoadingMoreSearch
    }, false);
  }

  async loadMoreUpcoming() {
    if (this.isLoadingMoreUpcoming || !this.upcomingHasNextPage) return;
    this.isLoadingMoreUpcoming = true;
    await this.loadAndRenderUpcoming();

    try {
      const nextPage = (this.upcomingPage || 1) + 1;
      const res = await Api.getUpcomingReleases({ page: nextPage, perPage: 36 });
      const existingIds = new Set(this.upcomingAnimesCache.map(a => a.id));
      for (const item of (res.items || [])) {
        if (item && !existingIds.has(item.id)) {
          existingIds.add(item.id);
          this.upcomingAnimesCache.push(item);
        }
      }
      this.upcomingPage = res.page || nextPage;
      this.upcomingHasNextPage = Boolean(res.hasNextPage);
    } catch (err) {
      console.warn('Erro ao carregar mais animes futuros:', err);
    } finally {
      this.isLoadingMoreUpcoming = false;
      if (this.currentFilter === 'upcoming_releases') {
        this.loadAndRenderUpcoming();
      }
    }
  }

  refreshUI(toastMessage) {
    const allAnimes = Storage.getAll();

    if (this.currentFilter === 'recent_releases') {
      this.loadAndRenderRecent();
    } else if (this.currentFilter === 'upcoming_releases') {
      this.loadAndRenderUpcoming();
    } else {
      const container = document.getElementById('animesViewContainer');
      if (container) {
        if (this.personalAiringDay !== 'all' && this.personalAiringSyncState === 'syncing') {
          Render.renderPersonalAiringLoading(container);
        } else if (this.searchQuery) {
          const personalMatches = this.filterAndSortAnimes(allAnimes);
          const isGlobalReady =
            this.searchScope === 'global' &&
            this.searchQuery.length >= 2 &&
            this.globalSearchState.query.toLowerCase() === this.searchQuery.toLowerCase();

          const globalAnimes = isGlobalReady
            ? this.globalSearchState.items.filter(item => !Api.findExactMatch(item, allAnimes))
            : [];

          Render.renderPersonalSearchView({
            query: this.searchQuery,
            scope: this.searchScope,
            viewMode: this.currentView,
            personalAnimes: personalMatches,
            allLocalAnimes: allAnimes,
            globalAnimes,
            isLoadingGlobal: this.isSearchingGlobal,
            hasNextPage: isGlobalReady ? this.globalSearchState.hasNextPage : false,
            isLoadingMore: this.isLoadingMoreSearch,
            emptyOptions: {
              hasAiringFilter: this.personalAiringDay !== 'all',
              hasStatusFilter: this.currentFilter !== 'all'
            }
          }, container);
        } else {
          const filteredAnimes = this.filterAndSortAnimes(allAnimes);
          const emptyOptions = {
            hasAiringFilter: this.personalAiringDay !== 'all',
            hasStatusFilter: this.currentFilter !== 'all'
          };
          if (this.currentView === 'gallery') {
            Render.renderGallery(filteredAnimes, container, emptyOptions);
          } else {
            Render.renderTable(filteredAnimes, container, emptyOptions);
          }
        }
      }
    }

    Render.updateTabCounters(allAnimes);

    if (toastMessage) {
      this.showToast(toastMessage);
    }
  }

  showToast(message) {
    let toastContainer = document.querySelector('.toast-container');
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.className = 'toast-container';
      document.body.appendChild(toastContainer);
    }

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4dab9a" stroke-width="2.5"><path d="M20 6L9 17l-5-5"></path></svg>
      <span>${message}</span>
    `;

    toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px) scale(0.95)';
      toast.style.transition = 'all 0.2s ease';
      setTimeout(() => toast.remove(), 200);
    }, 2800);
  }
}

// Instantiate on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  const app = new App();
  app.init();
});
