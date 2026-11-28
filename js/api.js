/* ==========================================================================
   API Module - Kitsu API + AniList GraphQL Enrichment + Jikan Fallback
   ========================================================================== */

const KITSU_BASE_URL = 'https://kitsu.io/api/edge';
const ANILIST_URL = 'https://graphql.anilist.co';
const JIKAN_BASE_URL = 'https://api.jikan.moe/v4';
const KITSU_INCLUDES = 'categories,animeProductions.producer';
const AIRING_CACHE_TTL_MS = 15 * 60 * 1000;

export const WEEKDAY_NAMES = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado'
];

export const WEEKDAY_SHORT_NAMES = [
  'Dom',
  'Seg',
  'Ter',
  'Qua',
  'Qui',
  'Sex',
  'Sáb'
];

export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const JIKAN_DAY_MAP = {
  sunday: 0,
  sundays: 0,
  monday: 1,
  mondays: 1,
  tuesday: 2,
  tuesdays: 2,
  wednesday: 3,
  wednesdays: 3,
  thursday: 4,
  thursdays: 4,
  friday: 5,
  fridays: 5,
  saturday: 6,
  saturdays: 6
};

export function getAiringDayFromTimestamp(unixSeconds) {
  if (!unixSeconds || typeof unixSeconds !== 'number') return null;
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return date.getDay();
}

export function getEffectiveAiringDay(anime) {
  if (!anime || !anime.isOngoing) return null;
  if (typeof anime.nextAiringAt === 'number' && anime.nextAiringAt > 0) {
    return getAiringDayFromTimestamp(anime.nextAiringAt);
  }
  if (typeof anime.airingDay === 'number' && anime.airingDay >= 0 && anime.airingDay <= 6) {
    return anime.airingDay;
  }
  return null;
}

export function formatAiringTime(unixSeconds) {
  if (!unixSeconds || typeof unixSeconds !== 'number') return '';
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return '';
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

function parseJikanBroadcastDay(broadcast) {
  if (!broadcast || !broadcast.day) return null;
  const key = String(broadcast.day).trim().toLowerCase();
  const baseDay = JIKAN_DAY_MAP[key];
  if (typeof baseDay !== 'number') return null;

  const timeMatch = String(broadcast.time || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!timeMatch || (broadcast.timezone && broadcast.timezone !== 'Asia/Tokyo')) {
    return baseDay;
  }

  // Convert JST (UTC+9) day+time to local weekday using a reference Sunday (2024-01-07)
  const hour = parseInt(timeMatch[1], 10);
  const minute = parseInt(timeMatch[2], 10);
  const utcMs = Date.UTC(2024, 0, 7 + baseDay, hour - 9, minute);
  return new Date(utcMs).getDay();
}

const SEASON_TRANSLATIONS = {
  winter: 'Inverno',
  spring: 'Primavera',
  summer: 'Verão',
  fall: 'Outono'
};

const SEASON_APPROX_MONTH = {
  Inverno: 1,
  Primavera: 4,
  Verão: 7,
  Outono: 10
};

const MONTH_SHORT_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const SOURCE_TRANSLATIONS = {
  ORIGINAL: 'Original',
  MANGA: 'Mangá',
  LIGHT_NOVEL: 'Light Novel',
  VISUAL_NOVEL: 'Visual Novel',
  VIDEO_GAME: 'Jogo',
  OTHER: 'Outro',
  NOVEL: 'Novel',
  DOUJINSHI: 'Doujinshi',
  ANIME: 'Anime',
  WEB_NOVEL: 'Web Novel',
  LIVE_ACTION: 'Live Action',
  GAME: 'Jogo',
  COMIC: 'HQ / Comic',
  MULTIMEDIA_PROJECT: 'Multimídia',
  PICTURE_BOOK: 'Livro Ilustrado'
};

export function formatUpcomingDate(anime) {
  const sd = anime?.startDate;
  const year = sd?.year || anime?.year || null;
  const month = sd?.month || null;
  const day = sd?.day || null;

  if (year && month && day) {
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    return { label: `${dd}/${mm}/${year}`, kind: 'exact' };
  }
  if (year && month) {
    const mName = MONTH_SHORT_NAMES[month - 1] || String(month).padStart(2, '0');
    const seasonSuffix = anime?.season ? ` • ${anime.season}` : '';
    return { label: `${mName}/${year}${seasonSuffix}`, kind: 'dated' };
  }
  if (anime?.season && year) {
    return { label: `${anime.season} ${year}`, kind: 'dated' };
  }
  if (year) {
    return { label: `Previsto ${year}`, kind: 'dated' };
  }
  return { label: 'Confirmado (Sem data)', kind: 'announced' };
}

export function getUpcomingSortKey(anime) {
  const sd = anime?.startDate;
  const year = sd?.year || anime?.year || null;
  if (!year) return 99999999;

  const month = sd?.month || (anime?.season ? SEASON_APPROX_MONTH[anime.season] : null) || 12;
  const day = sd?.day || (sd?.month ? 28 : 31);
  return year * 10000 + month * 100 + day;
}

function getSeasonFromDate(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  const month = date.getMonth() + 1; // 1-12

  if (month === 12 || month === 1 || month === 2) return 'Inverno';
  if (month >= 3 && month <= 5) return 'Primavera';
  if (month >= 6 && month <= 8) return 'Verão';
  return 'Outono';
}

export function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getAnimeTitleVariants(anime) {
  if (!anime) return [];
  const variants = [
    anime.title,
    anime.canonicalTitle,
    anime.originalTitle
  ];
  const parenMatch = String(anime.originalTitle || '').match(/\(([^)]+)\)/);
  if (parenMatch) variants.push(parenMatch[1]);
  return variants.map(normalizeTitle).filter(Boolean);
}

export function matchesAnimeQuery(anime, query) {
  if (!anime) return false;
  const normQuery = normalizeTitle(query);
  if (!normQuery) return true;

  const rawQuery = String(query || '').trim().toLowerCase();
  const rawFields = [
    anime.title,
    anime.canonicalTitle,
    anime.originalTitle,
    anime.studio,
    Array.isArray(anime.genres) ? anime.genres.join(' ') : ''
  ].map(v => String(v || '').toLowerCase()).join(' ');

  if (rawQuery && rawFields.includes(rawQuery)) {
    return true;
  }

  const normHaystack = normalizeTitle(rawFields);
  if (!normHaystack) return false;
  if (normHaystack.includes(normQuery)) return true;

  const tokens = normQuery.split(' ').filter(Boolean);
  return tokens.length > 1 && tokens.every(tok => normHaystack.includes(tok));
}

function stripHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\(Source:.*?\)/g, '')
    .trim();
}

function extractParenTitle(originalTitle) {
  const match = String(originalTitle || '').match(/\(([^)]+)\)/);
  return match ? match[1].trim() : '';
}

function buildIncludedMap(included) {
  const map = new Map();
  if (!Array.isArray(included)) return map;
  for (const entry of included) {
    if (entry && entry.type && entry.id) {
      map.set(`${entry.type}:${entry.id}`, entry);
    }
  }
  return map;
}

const ANILIST_MEDIA_FIELDS = `
  id
  idMal
  siteUrl
  title { romaji english native }
  episodes
  status
  nextAiringEpisode { episode airingAt }
  source
  genres
  studios(isMain: true) { nodes { name } }
  season
  seasonYear
  startDate { year month day }
  averageScore
  popularity
  format
  coverImage { extraLarge large }
  bannerImage
  description(asHtml: false)
  trailer { id site }
`;

const ANILIST_SEARCH_QUERY = `
  query ($search: String, $page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      pageInfo {
        currentPage
        hasNextPage
      }
      media(search: $search, type: ANIME, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
        ${ANILIST_MEDIA_FIELDS}
      }
    }
  }
`;

const ANILIST_UPCOMING_SEARCH_QUERY = `
  query ($search: String, $page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      pageInfo {
        currentPage
        hasNextPage
      }
      media(search: $search, status: NOT_YET_RELEASED, type: ANIME, isAdult: false, format_not: MUSIC, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
        ${ANILIST_MEDIA_FIELDS}
      }
    }
  }
`;

export const Api = {
  /**
   * Calculates season status (past, current, upcoming) for a given year
   */
  getSeasonInfo(targetYear = new Date().getFullYear()) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const month = now.getMonth() + 1; // 1-12

    let currentSeasonName = 'winter';
    if (month === 12 || month === 1 || month === 2) currentSeasonName = 'winter';
    else if (month >= 3 && month <= 5) currentSeasonName = 'spring';
    else if (month >= 6 && month <= 8) currentSeasonName = 'summer';
    else currentSeasonName = 'fall';

    const seasonOrder = ['winter', 'spring', 'summer', 'fall'];
    const curIdx = seasonOrder.indexOf(currentSeasonName);

    const pastSeasons = [];
    const seasonStatuses = {};

    seasonOrder.forEach((s, idx) => {
      if (targetYear < currentYear) {
        seasonStatuses[s] = 'past';
        pastSeasons.push(s);
      } else if (targetYear > currentYear) {
        seasonStatuses[s] = 'upcoming';
      } else {
        if (idx < curIdx) {
          seasonStatuses[s] = 'past';
          pastSeasons.push(s);
        } else if (idx === curIdx) {
          seasonStatuses[s] = 'current';
        } else {
          seasonStatuses[s] = 'upcoming';
        }
      }
    });

    return {
      currentSeason: currentSeasonName,
      seasonStatuses,
      pastSeasons
    };
  },

  /**
   * Queries AniList GraphQL API for anime metadata (accurate episode counts for ongoing series, genres, studios)
   */
  async searchAniList(query, limit = 6, page = 1) {
    if (!query || query.trim().length < 2) return [];
    try {
      const response = await fetch(ANILIST_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          query: ANILIST_SEARCH_QUERY,
          variables: { search: query.trim(), page: Math.max(1, Number(page) || 1), perPage: limit }
        })
      });
      if (!response.ok) return [];
      const json = await response.json();
      const mediaList = json?.data?.Page?.media;
      if (!Array.isArray(mediaList)) return [];
      return mediaList.map(m => this.formatAniListData(m));
    } catch (err) {
      console.warn('AniList API falhou:', err);
      return [];
    }
  },

  /**
   * Finds an exact match (by ID or exact normalized title variants) without collapsing distinct seasons/titles
   */
  findExactMatch(target, candidates) {
    if (!target || !Array.isArray(candidates) || candidates.length === 0) return null;
    if (target.id) {
      const idMatch = candidates.find(c => c && c.id === target.id);
      if (idMatch) return idMatch;
    }

    const targetNames = getAnimeTitleVariants(target);
    if (targetNames.length === 0) return null;

    for (const candidate of candidates) {
      const candNames = getAnimeTitleVariants(candidate);
      if (targetNames.some(tn => candNames.some(cn => tn === cn))) {
        return candidate;
      }
    }
    return null;
  },

  /**
   * Finds the best matching anime from a candidate list by comparing title variants
   */
  findBestMatch(target, candidates) {
    const exact = this.findExactMatch(target, candidates);
    if (exact) return exact;
    if (!target || !Array.isArray(candidates) || candidates.length === 0) return null;

    // Partial/prefix match fallback when exact normalized match isn't found
    const primary = normalizeTitle(target.title);
    if (!primary) return null;
    return candidates.find(c => {
      const ct = normalizeTitle(c.title);
      return ct && (ct.includes(primary) || primary.includes(ct));
    }) || null;
  },

  /**
   * Merges missing or placeholder fields on an anime entry with richer metadata
   */
  mergeAnimeMetadata(base, source) {
    if (!source) return base;
    const merged = { ...base };

    const isPlaceholderStudio = !merged.studio ||
      merged.studio === 'Kitsu Anime' ||
      merged.studio === 'Desconhecido' ||
      merged.studio === 'Manual';

    if ((!merged.totalEpisodes || (source.totalEpisodes > merged.totalEpisodes && source.isOngoing)) && source.totalEpisodes > 0) {
      merged.totalEpisodes = source.totalEpisodes;
    }
    if (isPlaceholderStudio && source.studio && source.studio !== 'Desconhecido') {
      merged.studio = source.studio;
    }
    if ((!Array.isArray(merged.genres) || merged.genres.length === 0) && Array.isArray(source.genres) && source.genres.length > 0) {
      merged.genres = source.genres;
    }
    if (!merged.bannerImage && source.bannerImage) {
      merged.bannerImage = source.bannerImage;
    }
    if (!merged.synopsis && source.synopsis) {
      merged.synopsis = source.synopsis;
    }
    if (!merged.season && source.season) {
      merged.season = source.season;
    }
    if (!merged.year && source.year) {
      merged.year = source.year;
    }
    if (typeof source.isOngoing === 'boolean') {
      merged.isOngoing = source.isOngoing;
      if (source.isOngoing) {
        if (source.nextAiringAt) merged.nextAiringAt = source.nextAiringAt;
        if (typeof source.airingDay === 'number') merged.airingDay = source.airingDay;
      } else {
        merged.nextAiringAt = null;
        merged.airingDay = null;
      }
    }
    return merged;
  },

  /**
   * Enriches an existing or selected anime entry with Kitsu by ID (if applicable), AniList, and Kitsu episodes fallback
   */
  async enrichAnimeData(anime) {
    if (!anime || !anime.title) return anime;

    let enriched = { ...anime };
    const kitsuId = String(enriched.id || '').startsWith('kitsu-')
      ? String(enriched.id).replace(/^kitsu-/, '')
      : '';

    // 1. If this is a Kitsu entry missing canonicalTitle/studio/genres, fetch full Kitsu record by ID
    if (/^\d+$/.test(kitsuId) && (!enriched.canonicalTitle || enriched.studio === 'Kitsu Anime' || enriched.studio === 'Desconhecido' || !enriched.genres?.length)) {
      try {
        const res = await fetch(`${KITSU_BASE_URL}/anime/${kitsuId}?include=${KITSU_INCLUDES}`, {
          headers: { 'Accept': 'application/vnd.api+json' }
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.data) {
            const includedMap = buildIncludedMap(json.included);
            const kitsuFull = this.formatKitsuData(json.data, null, null, includedMap);
            enriched = this.mergeAnimeMetadata(enriched, kitsuFull);
            if (!enriched.canonicalTitle && kitsuFull.canonicalTitle) {
              enriched.canonicalTitle = kitsuFull.canonicalTitle;
            }
            if (kitsuFull.isOngoing) {
              enriched.isOngoing = true;
            }
          }
        }
      } catch (err) {
        console.warn('Falha ao buscar detalhes do Kitsu por ID:', err);
      }
    }

    // 2. Query AniList using canonical/romaji title first (avoids localized PT-BR title misses), then primary title
    const searchCandidates = [
      enriched.canonicalTitle,
      extractParenTitle(enriched.originalTitle),
      enriched.title
    ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

    let match = null;
    for (const term of searchCandidates) {
      const anilistResults = await this.searchAniList(term, 5);
      match = this.findBestMatch(enriched, anilistResults);
      if (match) break;
    }

    enriched = this.mergeAnimeMetadata(enriched, match);

    // 3. Fallback: if still 0 episodes and this is a Kitsu entry, query Kitsu episodes meta.count
    if ((!enriched.totalEpisodes || enriched.totalEpisodes === 0) && /^\d+$/.test(kitsuId)) {
      try {
        const epRes = await fetch(`${KITSU_BASE_URL}/anime/${kitsuId}/episodes?page[limit]=1`, {
          headers: { 'Accept': 'application/vnd.api+json' }
        });
        if (epRes.ok) {
          const epJson = await epRes.json();
          const count = epJson?.meta?.count;
          if (typeof count === 'number' && count > 0) {
            enriched = { ...enriched, totalEpisodes: count };
          }
        }
      } catch (err) {
        console.warn('Falha ao buscar contagem de episódios no Kitsu:', err);
      }
    }

    return enriched;
  },

  /**
   * Searches for animes using Kitsu (with included genres/studios) + AniList enrichment, with Jikan fallback
   */
  async searchAnime(query) {
    if (!query || query.trim().length < 2) return [];
    const trimmed = query.trim();

    const kitsuPromise = fetch(
      `${KITSU_BASE_URL}/anime?filter[text]=${encodeURIComponent(trimmed)}&include=${KITSU_INCLUDES}&page[limit]=8`,
      { headers: { 'Accept': 'application/vnd.api+json' } }
    ).then(async (res) => {
      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json.data)) return [];
      const includedMap = buildIncludedMap(json.included);
      return json.data.map(item => this.formatKitsuData(item, null, null, includedMap));
    }).catch((err) => {
      console.warn('Kitsu API falhou:', err);
      return [];
    });

    const anilistPromise = this.searchAniList(trimmed, 10);

    const [kitsuItems, anilistItems] = await Promise.all([kitsuPromise, anilistPromise]);

    if (kitsuItems.length > 0) {
      const merged = kitsuItems.map(item => {
        const match = this.findExactMatch(item, anilistItems);
        return match ? this.mergeAnimeMetadata(item, match) : item;
      });
      // Append unique AniList results not covered by Kitsu
      for (const alItem of anilistItems) {
        if (!this.findExactMatch(alItem, merged)) {
          merged.push(alItem);
        }
      }
      return merged.slice(0, 12);
    }

    if (anilistItems.length > 0) {
      return anilistItems;
    }

    // 3. Fallback to Jikan API (MyAnimeList)
    try {
      const url = `${JIKAN_BASE_URL}/anime?q=${encodeURIComponent(trimmed)}&limit=10&sfw=true`;
      const response = await fetch(url);

      if (response.ok) {
        const json = await response.json();
        if (json.data && Array.isArray(json.data)) {
          return json.data.map(item => this.formatJikanData(item));
        }
      }
    } catch (err) {
      console.warn('Jikan API falhou:', err);
    }

    return [];
  },

  /**
   * Searches the global catalog (AniList primary + Kitsu unique merge on page 1, with Kitsu/Jikan fallbacks)
   * Designed for the main general search bar with pagination support.
   */
  async searchGlobalCatalog(query, { page = 1, perPage = 24 } = {}) {
    if (!query || query.trim().length < 2) {
      return { items: [], page: 1, hasNextPage: false };
    }

    const trimmed = query.trim();
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(10, Number(perPage) || 24));

    const anilistPromise = this.queryAniList(ANILIST_SEARCH_QUERY, {
      search: trimmed,
      page: pageNum,
      perPage: limitNum
    }).then((data) => {
      const pageObj = data?.Page;
      const rawList = pageObj?.media || [];
      const seenIds = new Set();
      const items = [];
      for (const m of rawList) {
        if (m && !seenIds.has(m.id)) {
          seenIds.add(m.id);
          items.push(this.formatAniListData(m));
        }
      }
      return {
        ok: true,
        items,
        page: pageObj?.pageInfo?.currentPage || pageNum,
        hasNextPage: Boolean(pageObj?.pageInfo?.hasNextPage)
      };
    }).catch((err) => {
      console.warn('AniList busca global falhou:', err);
      return { ok: false, items: [], page: pageNum, hasNextPage: false };
    });

    // Query Kitsu in parallel on page 1 to ensure Kitsu-exclusive / PT-BR titles also surface
    const kitsuPromise = pageNum === 1
      ? fetch(
          `${KITSU_BASE_URL}/anime?filter[text]=${encodeURIComponent(trimmed)}&include=${KITSU_INCLUDES}&page[limit]=10`,
          { headers: { 'Accept': 'application/vnd.api+json' } }
        ).then(async (res) => {
          if (!res.ok) return { items: [], hasNextPage: false };
          const json = await res.json();
          const includedMap = buildIncludedMap(json.included);
          return {
            items: (json.data || []).map(item => this.formatKitsuData(item, null, null, includedMap)),
            hasNextPage: Boolean(json.links?.next)
          };
        }).catch(() => ({ items: [], hasNextPage: false }))
      : Promise.resolve({ items: [], hasNextPage: false });

    const [alRes, kitsuRes] = await Promise.all([anilistPromise, kitsuPromise]);

    if (alRes.ok && (alRes.items.length > 0 || pageNum > 1)) {
      const combined = [...alRes.items];
      for (const kItem of kitsuRes.items) {
        if (!this.findExactMatch(kItem, combined)) {
          combined.push(kItem);
        }
      }
      return {
        items: combined,
        page: alRes.page,
        hasNextPage: alRes.hasNextPage
      };
    }

    if (kitsuRes.items.length > 0) {
      return {
        items: kitsuRes.items,
        page: 1,
        hasNextPage: kitsuRes.hasNextPage
      };
    }

    // Fallback paginated Kitsu (page > 1) or Jikan
    try {
      const kitsuLimit = Math.min(20, limitNum);
      const offset = (pageNum - 1) * kitsuLimit;
      const res = await fetch(
        `${KITSU_BASE_URL}/anime?filter[text]=${encodeURIComponent(trimmed)}&include=${KITSU_INCLUDES}&page[limit]=${kitsuLimit}&page[offset]=${offset}`,
        { headers: { 'Accept': 'application/vnd.api+json' } }
      );
      if (res.ok) {
        const json = await res.json();
        const includedMap = buildIncludedMap(json.included);
        const items = (json.data || []).map(item => this.formatKitsuData(item, null, null, includedMap));
        if (items.length > 0) {
          return { items, page: pageNum, hasNextPage: Boolean(json.links?.next) };
        }
      }
    } catch (err) {
      console.warn('Kitsu busca global fallback falhou:', err);
    }

    try {
      const jikanLimit = Math.min(20, limitNum);
      const res = await fetch(
        `${JIKAN_BASE_URL}/anime?q=${encodeURIComponent(trimmed)}&limit=${jikanLimit}&page=${pageNum}&sfw=true`
      );
      if (res.ok) {
        const json = await res.json();
        const items = Array.isArray(json.data) ? json.data.map(item => this.formatJikanData(item)) : [];
        return {
          items,
          page: pageNum,
          hasNextPage: Boolean(json.pagination?.has_next_page)
        };
      }
    } catch (err) {
      console.warn('Jikan busca global fallback falhou:', err);
    }

    return { items: [], page: pageNum, hasNextPage: false };
  },

  /**
   * Searches upcoming / announced animes (NOT_YET_RELEASED) by query
   */
  async searchUpcomingReleases(query, { page = 1, perPage = 36 } = {}) {
    if (!query || query.trim().length < 2) {
      return { items: [], page: 1, hasNextPage: false };
    }

    const trimmed = query.trim();
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(10, Number(perPage) || 36));

    try {
      const data = await this.queryAniList(ANILIST_UPCOMING_SEARCH_QUERY, {
        search: trimmed,
        page: pageNum,
        perPage: limitNum
      });
      const pageObj = data?.Page;
      const rawList = pageObj?.media || [];
      const seenIds = new Set();
      const items = [];
      for (const m of rawList) {
        if (m && !seenIds.has(m.id)) {
          seenIds.add(m.id);
          items.push(this.formatAniListData(m));
        }
      }
      return {
        items,
        page: pageObj?.pageInfo?.currentPage || pageNum,
        hasNextPage: Boolean(pageObj?.pageInfo?.hasNextPage)
      };
    } catch (err) {
      console.warn('AniList busca upcoming falhou, tentando fallback Kitsu:', err);
    }

    try {
      const kitsuLimit = Math.min(20, limitNum);
      const offset = (pageNum - 1) * kitsuLimit;
      const url = `${KITSU_BASE_URL}/anime?filter[text]=${encodeURIComponent(trimmed)}&filter[status]=upcoming&include=${KITSU_INCLUDES}&page[limit]=${kitsuLimit}&page[offset]=${offset}`;
      const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' } });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      const json = await res.json();
      const includedMap = buildIncludedMap(json.included);
      const items = (json.data || []).map(item => this.formatKitsuData(item, null, null, includedMap));
      return {
        items,
        page: pageNum,
        hasNextPage: Boolean(json.links?.next)
      };
    } catch (err) {
      console.warn('Kitsu busca upcoming falhou:', err);
      return { items: [], page: pageNum, hasNextPage: false };
    }
  },

  /**
   * Executes a GraphQL query against AniList
   */
  async queryAniList(query, variables = {}) {
    const response = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ query, variables })
    });
    if (!response.ok) throw new Error(`AniList status ${response.status}`);
    const json = await response.json();
    if (json.errors && !json.data) throw new Error(json.errors[0]?.message || 'AniList GraphQL error');
    return json.data;
  },

  /**
   * Fetches seasonal, airing, or trending animes (AniList primary for complete catalog + Kitsu fallback)
   */
  async getSeasonalReleases({ year = new Date().getFullYear(), season = 'all', category = 'current_year', airingFilter = 'all' } = {}) {
    const yearNum = Number(year) || new Date().getFullYear();

    // 1. Airing category (up to 150 currently airing animes in one request via AniList)
    if (category === 'airing') {
      const cacheValid = this._airingCatalogCache &&
        Array.isArray(this._airingCatalogCache.items) &&
        this._airingCatalogCache.items.length > 0 &&
        (Date.now() - this._airingCatalogCache.fetchedAt) < AIRING_CACHE_TTL_MS;

      if (cacheValid) {
        const cachedItems = this._airingCatalogCache.items;
        return airingFilter === 'year'
          ? cachedItems.filter(item => item.year === yearNum)
          : cachedItems;
      }

      try {
        const data = await this.queryAniList(`
          query {
            p1: Page(page: 1, perPage: 50) {
              media(status: RELEASING, type: ANIME, isAdult: false, format_not: MUSIC, sort: [POPULARITY_DESC]) {
                ${ANILIST_MEDIA_FIELDS}
              }
            }
            p2: Page(page: 2, perPage: 50) {
              media(status: RELEASING, type: ANIME, isAdult: false, format_not: MUSIC, sort: [POPULARITY_DESC]) {
                ${ANILIST_MEDIA_FIELDS}
              }
            }
            p3: Page(page: 3, perPage: 50) {
              media(status: RELEASING, type: ANIME, isAdult: false, format_not: MUSIC, sort: [POPULARITY_DESC]) {
                ${ANILIST_MEDIA_FIELDS}
              }
            }
          }
        `);
        const rawList = [
          ...(data?.p1?.media || []),
          ...(data?.p2?.media || []),
          ...(data?.p3?.media || [])
        ];
        const seenIds = new Set();
        let items = [];
        for (const m of rawList) {
          if (m && !seenIds.has(m.id)) {
            seenIds.add(m.id);
            items.push(this.formatAniListData(m));
          }
        }
        if (items.length > 0) {
          this._airingCatalogCache = { items, fetchedAt: Date.now() };
          return airingFilter === 'year'
            ? items.filter(item => item.year === yearNum)
            : items;
        }
      } catch (err) {
        console.warn('AniList airing falhou, tentando fallback Kitsu:', err);
      }

      // Fallback: Kitsu airing
      try {
        const url = `${KITSU_BASE_URL}/anime?filter[status]=current&sort=-userCount&include=${KITSU_INCLUDES}&page[limit]=20`;
        const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' } });
        if (!res.ok) throw new Error(`Status ${res.status}`);
        const json = await res.json();
        const includedMap = buildIncludedMap(json.included);
        let items = (json.data || []).map(item => this.formatKitsuData(item, null, null, includedMap));
        if (airingFilter === 'year') {
          items = items.filter(item => item.year === yearNum);
        }
        return items;
      } catch (err) {
        console.warn('Erro ao carregar airing no Kitsu:', err);
        return [];
      }
    }

    // 2. Trending category (top 50 trending via AniList, Kitsu fallback)
    if (category === 'trending') {
      try {
        const data = await this.queryAniList(`
          query {
            Page(page: 1, perPage: 50) {
              media(type: ANIME, isAdult: false, format_not: MUSIC, sort: [TRENDING_DESC, POPULARITY_DESC]) {
                ${ANILIST_MEDIA_FIELDS}
              }
            }
          }
        `);
        const items = (data?.Page?.media || []).map(m => this.formatAniListData(m));
        if (items.length > 0) return items;
      } catch (err) {
        console.warn('AniList trending falhou, tentando fallback Kitsu:', err);
      }

      try {
        const url = `${KITSU_BASE_URL}/trending/anime?limit=20&include=${KITSU_INCLUDES}`;
        const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' } });
        if (!res.ok) throw new Error(`Status ${res.status}`);
        const json = await res.json();
        const includedMap = buildIncludedMap(json.included);
        return (json.data || []).map(item => this.formatKitsuData(item, null, null, includedMap));
      } catch (err) {
        console.warn('Erro ao carregar trending no Kitsu:', err);
        return [];
      }
    }

    // 3. Seasonal / Year Category (AniList primary + Kitsu fallback)
    const seasonInfo = this.getSeasonInfo(yearNum);
    const seasonsToFetch = (season && season !== 'all' && season !== 'past')
      ? [season]
      : (season === 'past'
          ? (seasonInfo.pastSeasons.length > 0 ? seasonInfo.pastSeasons : ['winter'])
          : ['winter', 'spring', 'summer', 'fall']);

    try {
      const perPage = seasonsToFetch.length === 1 ? 50 : 25;
      const pageBlocks = seasonsToFetch.map(s => `
        ${s}: Page(page: 1, perPage: ${perPage}) {
          media(season: ${s.toUpperCase()}, seasonYear: ${yearNum}, type: ANIME, isAdult: false, format_not: MUSIC, sort: [POPULARITY_DESC]) {
            ${ANILIST_MEDIA_FIELDS}
          }
        }
      `).join('\n');

      const data = await this.queryAniList(`query { ${pageBlocks} }`);
      const seenIds = new Set();
      const uniqueItems = [];

      for (const s of seasonsToFetch) {
        const list = data?.[s]?.media || [];
        for (const m of list) {
          if (m && !seenIds.has(m.id)) {
            seenIds.add(m.id);
            uniqueItems.push(this.formatAniListData(m));
          }
        }
      }

      if (seasonsToFetch.length > 1) {
        uniqueItems.sort((a, b) => (b.userCount || 0) - (a.userCount || 0));
      }
      if (uniqueItems.length > 0) return uniqueItems;
    } catch (err) {
      console.warn('AniList seasonal falhou, tentando fallback Kitsu:', err);
    }

    // Fallback: Kitsu seasonal
    try {
      if (seasonsToFetch.length === 1) {
        const s = seasonsToFetch[0];
        const url = `${KITSU_BASE_URL}/anime?filter[seasonYear]=${yearNum}&filter[season]=${s}&sort=-userCount&include=${KITSU_INCLUDES}&page[limit]=20`;
        const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' } });
        if (!res.ok) throw new Error(`Status ${res.status}`);
        const json = await res.json();
        const includedMap = buildIncludedMap(json.included);
        return (json.data || []).map(item => this.formatKitsuData(item, s, yearNum, includedMap));
      }

      const requests = seasonsToFetch.map(s =>
        fetch(`${KITSU_BASE_URL}/anime?filter[seasonYear]=${yearNum}&filter[season]=${s}&sort=-userCount&include=${KITSU_INCLUDES}&page[limit]=15`, {
          headers: { 'Accept': 'application/vnd.api+json' }
        })
          .then(r => r.ok ? r.json() : { data: [] })
          .then(j => ({ season: s, data: j.data || [], includedMap: buildIncludedMap(j.included) }))
          .catch(() => ({ season: s, data: [], includedMap: new Map() }))
      );

      const results = await Promise.all(requests);
      const seenIds = new Set();
      const uniqueItems = [];

      for (const resItem of results) {
        for (const item of resItem.data) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            uniqueItems.push(this.formatKitsuData(item, resItem.season, yearNum, resItem.includedMap));
          }
        }
      }

      uniqueItems.sort((a, b) => (b.userCount || 0) - (a.userCount || 0));
      return uniqueItems;
    } catch (err) {
      console.warn('Erro ao carregar temporada no Kitsu:', err);
      return [];
    }
  },

  /**
   * Formats Kitsu API response (resolving included genres and studio when available)
   */
  formatKitsuData(item, querySeason = null, queryYear = null, includedMap = null) {
    const attr = item.attributes || {};
    const titles = attr.titles || {};
    const rels = item.relationships || {};

    const mainTitle = titles.pt_br || titles.en || attr.canonicalTitle || 'Sem título';
    const japaneseTitle = titles.ja_jp ? `${titles.ja_jp} (${attr.canonicalTitle || ''})` : (attr.canonicalTitle || '');

    const cover = attr.posterImage?.large ||
                  attr.posterImage?.medium ||
                  attr.posterImage?.original || '';

    const banner = attr.coverImage?.large ||
                   attr.coverImage?.original ||
                   cover;

    let year = attr.startDate ? new Date(attr.startDate).getFullYear() : null;
    let season = getSeasonFromDate(attr.startDate);

    if (queryYear && querySeason && querySeason !== 'all' && querySeason !== 'past') {
      const translated = SEASON_TRANSLATIONS[querySeason];
      if (translated) season = translated;
      year = queryYear;
    } else if (queryYear && !year) {
      year = queryYear;
    }

    const rawScore = attr.averageRating ? parseFloat(attr.averageRating) : 0;
    const score = rawScore > 0 ? Math.round(rawScore / 10) : 0;

    // Extract studio and genres from Kitsu JSON:API included relationships
    let studio = 'Desconhecido';
    const genres = [];

    if (includedMap instanceof Map && includedMap.size > 0) {
      const prodRefs = rels.animeProductions?.data || [];
      for (const ref of prodRefs) {
        const prodRel = includedMap.get(`${ref.type}:${ref.id}`);
        if (prodRel?.attributes?.role === 'studio') {
          const producerRef = prodRel.relationships?.producer?.data;
          const producer = producerRef ? includedMap.get(`${producerRef.type}:${producerRef.id}`) : null;
          if (producer?.attributes?.name) {
            studio = producer.attributes.name;
            break;
          }
        }
      }

      const catRefs = rels.categories?.data || [];
      for (const ref of catRefs) {
        const cat = includedMap.get(`${ref.type}:${ref.id}`);
        const catTitle = cat?.attributes?.title;
        if (catTitle && !genres.includes(catTitle)) {
          genres.push(catTitle);
          if (genres.length >= 6) break;
        }
      }
    }

    const links = [];
    if (attr.youtubeVideoId) {
      links.push({
        id: 'lnk-yt-' + Date.now(),
        title: 'Trailer Oficial',
        url: `https://www.youtube.com/watch?v=${attr.youtubeVideoId}`
      });
    }
    if (attr.slug) {
      links.push({
        id: 'lnk-kitsu-' + Date.now(),
        title: 'Kitsu Info',
        url: `https://kitsu.io/anime/${attr.slug}`
      });
    }

    return {
      id: 'kitsu-' + (item.id || Date.now()),
      title: mainTitle,
      canonicalTitle: attr.canonicalTitle || '',
      originalTitle: japaneseTitle,
      coverImage: cover,
      bannerImage: banner,
      status: 'plan_to_watch',
      score: score,
      season: season,
      year: year,
      studio: studio,
      format: attr.subtype || attr.showType || 'TV',
      totalEpisodes: attr.episodeCount || 0,
      isOngoing: attr.status === 'current',
      nextAiringAt: null,
      airingDay: null,
      currentEpisode: 0,
      favorite: false,
      genres: genres,
      synopsis: stripHtml(attr.synopsis),
      generalNotes: '',
      links: links,
      episodesData: {},
      userCount: attr.userCount || 0
    };
  },

  /**
   * Formats AniList GraphQL Media object
   */
  formatAniListData(media) {
    const titles = media.title || {};
    const mainTitle = titles.english || titles.romaji || titles.native || 'Sem título';
    const originalTitle = titles.native
      ? `${titles.native}${titles.romaji ? ` (${titles.romaji})` : ''}`
      : (titles.romaji || '');

    const rawSeason = media.season ? media.season.toLowerCase() : '';
    const translatedSeason = SEASON_TRANSLATIONS[rawSeason] || '';
    const year = media.seasonYear || media.startDate?.year || null;

    const studio = media.studios?.nodes?.[0]?.name || 'Desconhecido';
    const genres = Array.isArray(media.genres) ? media.genres : [];

    // For currently airing series (e.g. One Piece), episodes is null; nextAiringEpisode.episode - 1 gives released count
    const airedFromNext = media.nextAiringEpisode?.episode
      ? Math.max(0, media.nextAiringEpisode.episode - 1)
      : 0;
    const totalEpisodes = media.episodes || airedFromNext || 0;

    const cover = media.coverImage?.extraLarge || media.coverImage?.large || '';
    const banner = media.bannerImage || cover;

    const links = [];
    if (media.trailer?.site === 'youtube' && media.trailer?.id) {
      links.push({
        id: 'lnk-yt-' + Date.now(),
        title: 'Trailer Oficial',
        url: `https://www.youtube.com/watch?v=${media.trailer.id}`
      });
    }
    if (media.siteUrl) {
      links.push({
        id: 'lnk-anilist-' + Date.now(),
        title: 'AniList Info',
        url: media.siteUrl
      });
    }

    const isOngoing = media.status === 'RELEASING';
    const nextAiringAt = isOngoing && media.nextAiringEpisode?.airingAt
      ? media.nextAiringEpisode.airingAt
      : null;
    const airingDay = nextAiringAt ? getAiringDayFromTimestamp(nextAiringAt) : null;

    return {
      id: 'anilist-' + (media.id || Date.now()),
      title: mainTitle,
      canonicalTitle: titles.romaji || mainTitle,
      originalTitle: originalTitle,
      coverImage: cover,
      bannerImage: banner,
      status: 'plan_to_watch',
      score: media.averageScore ? Math.round(media.averageScore / 10) : 0,
      season: translatedSeason,
      year: year,
      startDate: media.startDate || null,
      source: media.source ? (SOURCE_TRANSLATIONS[media.source] || media.source) : '',
      studio: studio,
      format: media.format || 'TV',
      totalEpisodes: totalEpisodes,
      isOngoing: isOngoing,
      nextAiringAt: nextAiringAt,
      airingDay: airingDay,
      currentEpisode: 0,
      favorite: false,
      genres: genres,
      synopsis: stripHtml(media.description),
      generalNotes: '',
      links: links,
      episodesData: {},
      userCount: media.popularity || 0
    };
  },

  /**
   * Formats Jikan API response
   */
  formatJikanData(item) {
    const rawSeason = item.season ? item.season.toLowerCase() : '';
    const translatedSeason = SEASON_TRANSLATIONS[rawSeason] || (item.season ? item.season.toUpperCase() : '');

    const genres = Array.isArray(item.genres)
      ? item.genres.map(g => g.name)
      : [];

    const studio = item.studios && item.studios.length > 0
      ? item.studios[0].name
      : (item.producers && item.producers.length > 0 ? item.producers[0].name : 'Desconhecido');

    const cover = item.images?.webp?.large_image_url ||
                  item.images?.jpg?.large_image_url ||
                  item.images?.jpg?.image_url || '';

    const banner = item.trailer?.images?.maximum_image_url ||
                   item.trailer?.images?.large_image_url ||
                   cover;

    const isOngoing = Boolean(item.airing);
    const airingDay = isOngoing ? parseJikanBroadcastDay(item.broadcast) : null;

    return {
      id: 'jikan-' + (item.mal_id || Date.now()),
      title: item.title_english || item.title || 'Sem título',
      originalTitle: item.title_japanese
        ? `${item.title_japanese} (${item.title || ''})`
        : (item.title || ''),
      coverImage: cover,
      bannerImage: banner,
      status: 'plan_to_watch',
      score: item.score ? Math.round(item.score) : 0,
      season: translatedSeason,
      year: item.year || (item.aired?.from ? new Date(item.aired.from).getFullYear() : null),
      studio: studio,
      format: item.type || 'TV',
      totalEpisodes: item.episodes || 0,
      isOngoing: isOngoing,
      nextAiringAt: null,
      airingDay: airingDay,
      currentEpisode: 0,
      favorite: false,
      genres: genres,
      synopsis: item.synopsis ? item.synopsis.replace(/\[Written by MAL Rewrite\]/g, '').trim() : '',
      generalNotes: '',
      links: item.url ? [
        { id: 'lnk-mal', title: 'MyAnimeList', url: item.url }
      ] : [],
      episodesData: {}
    };
  },

  /**
   * Batch-fetches live airing status & nextAiringEpisode for AniList IDs
   */
  async fetchAniListAiringByIds(anilistIds) {
    if (!Array.isArray(anilistIds) || anilistIds.length === 0) return new Map();
    const map = new Map();
    const chunkSize = 50;

    for (let i = 0; i < anilistIds.length; i += chunkSize) {
      const chunk = anilistIds.slice(i, i + chunkSize);
      try {
        const data = await this.queryAniList(`
          query ($ids: [Int]) {
            Page(page: 1, perPage: 50) {
              media(id_in: $ids, type: ANIME) {
                id
                status
                episodes
                nextAiringEpisode { episode airingAt }
              }
            }
          }
        `, { ids: chunk });
        const list = data?.Page?.media || [];
        for (const m of list) {
          if (m && m.id) {
            const isOngoing = m.status === 'RELEASING';
            const nextAiringAt = isOngoing && m.nextAiringEpisode?.airingAt ? m.nextAiringEpisode.airingAt : null;
            const airedFromNext = m.nextAiringEpisode?.episode ? Math.max(0, m.nextAiringEpisode.episode - 1) : 0;
            map.set(m.id, {
              isOngoing,
              nextAiringAt,
              airingDay: nextAiringAt ? getAiringDayFromTimestamp(nextAiringAt) : null,
              totalEpisodes: m.episodes || airedFromNext || 0
            });
          }
        }
      } catch (err) {
        console.warn('Falha ao consultar lote de IDs no AniList:', err);
      }
    }
    return map;
  },

  /**
   * Verifies live airing status & release day for animes in the user's personal list
   * without mutating updatedAt so sorting remains stable.
   */
  async syncPersonalAiringStatus(animes) {
    if (!Array.isArray(animes) || animes.length === 0) {
      return { animes, changed: false };
    }

    const airingCatalog = await this.getSeasonalReleases({ category: 'airing' });
    const airingById = new Map();
    for (const item of airingCatalog) {
      if (item && item.id) airingById.set(item.id, item);
    }

    const unmatchedAnilistIds = [];
    const unmatchedAnilistSet = new Set();
    const unmatchedNonAnilist = [];
    const currentYear = new Date().getFullYear();

    const matchedUpdates = new Map();

    for (const anime of animes) {
      if (!anime) continue;
      let match = airingById.get(anime.id) || null;
      if (!match && airingCatalog.length > 0) {
        match = this.findBestMatch(anime, airingCatalog);
      }

      if (match) {
        matchedUpdates.set(anime.id, {
          isOngoing: Boolean(match.isOngoing),
          nextAiringAt: match.nextAiringAt || null,
          airingDay: getEffectiveAiringDay(match),
          totalEpisodes: match.totalEpisodes || 0
        });
        continue;
      }

      const alMatch = String(anime.id || '').match(/^anilist-(\d+)$/);
      if (alMatch) {
        const alId = parseInt(alMatch[1], 10);
        if (!unmatchedAnilistSet.has(alId)) {
          unmatchedAnilistSet.add(alId);
          unmatchedAnilistIds.push(alId);
        }
      } else if (
        anime.studio !== 'Manual' &&
        (anime.isOngoing === true ||
          ((anime.status === 'watching' || anime.status === 'plan_to_watch' || anime.status === 'paused') &&
           (!anime.year || anime.year >= currentYear - 1)))
      ) {
        unmatchedNonAnilist.push(anime);
      }
    }

    // Batch-check unmatched AniList IDs in 1-2 GraphQL calls
    const anilistLiveMap = await this.fetchAniListAiringByIds(unmatchedAnilistIds);

    // Check a bounded number of unmatched non-AniList entries (e.g. Kitsu/Jikan) via AniList search
    const nonAnilistLiveMap = new Map();
    const toSearch = unmatchedNonAnilist.slice(0, 15);
    for (const anime of toSearch) {
      const term = anime.canonicalTitle || extractParenTitle(anime.originalTitle) || anime.title;
      if (!term) continue;
      const results = await this.searchAniList(term, 4);
      const best = this.findBestMatch(anime, results);
      if (best) {
        nonAnilistLiveMap.set(anime.id, {
          isOngoing: Boolean(best.isOngoing),
          nextAiringAt: best.nextAiringAt || null,
          airingDay: getEffectiveAiringDay(best),
          totalEpisodes: best.totalEpisodes || 0
        });
      }
    }

    let changed = false;
    const updatedAnimes = animes.map(anime => {
      if (!anime) return anime;
      let live = matchedUpdates.get(anime.id) || null;
      if (!live) {
        const alMatch = String(anime.id || '').match(/^anilist-(\d+)$/);
        if (alMatch) {
          live = anilistLiveMap.get(parseInt(alMatch[1], 10)) || null;
        } else {
          live = nonAnilistLiveMap.get(anime.id) || null;
        }
      }

      if (!live) return anime;

      const nextOngoing = Boolean(live.isOngoing);
      const nextAt = nextOngoing ? (live.nextAiringAt || null) : null;
      const nextDay = nextOngoing ? (typeof live.airingDay === 'number' ? live.airingDay : null) : null;
      const nextTotal = (live.totalEpisodes > (anime.totalEpisodes || 0) && (nextOngoing || !anime.totalEpisodes))
        ? live.totalEpisodes
        : anime.totalEpisodes;

      if (
        Boolean(anime.isOngoing) !== nextOngoing ||
        (anime.nextAiringAt || null) !== nextAt ||
        (anime.airingDay ?? null) !== nextDay ||
        nextTotal !== anime.totalEpisodes
      ) {
        changed = true;
        return {
          ...anime,
          isOngoing: nextOngoing,
          nextAiringAt: nextAt,
          airingDay: nextDay,
          totalEpisodes: nextTotal
        };
      }
      return anime;
    });

    return { animes: updatedAnimes, changed };
  },

  /**
   * Fetches upcoming / announced animes (status: NOT_YET_RELEASED) paginated from AniList with Kitsu fallback
   */
  async getUpcomingReleases({ page = 1, perPage = 36 } = {}) {
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(10, Number(perPage) || 36));
    const cacheKey = `${pageNum}_${limitNum}`;

    if (!this._upcomingPageCache) {
      this._upcomingPageCache = new Map();
    }

    const cached = this._upcomingPageCache.get(cacheKey);
    if (cached && (Date.now() - cached.fetchedAt) < AIRING_CACHE_TTL_MS) {
      return cached.result;
    }

    try {
      const data = await this.queryAniList(`
        query ($page: Int, $perPage: Int) {
          Page(page: $page, perPage: $perPage) {
            pageInfo {
              currentPage
              hasNextPage
            }
            media(status: NOT_YET_RELEASED, type: ANIME, isAdult: false, format_not: MUSIC, sort: [POPULARITY_DESC]) {
              ${ANILIST_MEDIA_FIELDS}
            }
          }
        }
      `, { page: pageNum, perPage: limitNum });

      const pageObj = data?.Page;
      const rawList = pageObj?.media || [];
      const seenIds = new Set();
      const items = [];
      for (const m of rawList) {
        if (m && !seenIds.has(m.id)) {
          seenIds.add(m.id);
          items.push(this.formatAniListData(m));
        }
      }
      if (items.length > 0 || pageNum > 1) {
        const result = {
          items,
          page: pageObj?.pageInfo?.currentPage || pageNum,
          hasNextPage: Boolean(pageObj?.pageInfo?.hasNextPage)
        };
        this._upcomingPageCache.set(cacheKey, { result, fetchedAt: Date.now() });
        return result;
      }
    } catch (err) {
      console.warn('AniList upcoming falhou, tentando fallback Kitsu:', err);
    }

    try {
      const kitsuLimit = Math.min(20, limitNum);
      const offset = (pageNum - 1) * kitsuLimit;
      const url = `${KITSU_BASE_URL}/anime?filter[status]=upcoming&sort=-userCount&include=${KITSU_INCLUDES}&page[limit]=${kitsuLimit}&page[offset]=${offset}`;
      const res = await fetch(url, { headers: { 'Accept': 'application/vnd.api+json' } });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      const json = await res.json();
      const includedMap = buildIncludedMap(json.included);
      const items = (json.data || []).map(item => this.formatKitsuData(item, null, null, includedMap));
      const result = {
        items,
        page: pageNum,
        hasNextPage: Boolean(json.links?.next)
      };
      if (items.length > 0) {
        this._upcomingPageCache.set(cacheKey, { result, fetchedAt: Date.now() });
      }
      return result;
    } catch (err) {
      console.warn('Erro ao carregar upcoming no Kitsu:', err);
      return { items: [], page: pageNum, hasNextPage: false };
    }
  }
};
