/* =========================================================
   RAYKO STREAM — SCRIPT PRINCIPAL
   ========================================================= */

"use strict";

// F11 plein ecran (navigateur; l'app RaykoStream gere deja F11 nativement)
document.addEventListener("keydown", function (e) {
    if (e.key === "F11" && !window.pywebview) {
        e.preventDefault();
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
    }
}, true);

const CONFIG = {
    API_BASE: "https://api.purstream.now/api/v1",
    IMAGE_BASE: "https://image.tmdb.org/t/p/w500",
    STILL_BASE: "https://image.tmdb.org/t/p/w300",
    TMDB_API_KEY: "5defc39c0b804a0e85b4a71ad9176699",
    NORTHLIVE_API_BASE: "https://northlive.lol/api/v1/index.php",
    NORTHLIVE_API_KEY: "ff_31cbac3fabe624f150f9f1edaa85dc2802f48b102b200b6082e98fd3203761dd",
    AUTHORIZED_MEDIA_HOSTS: ["free.finepulfe.xyz", "northlive.lol", "pro1.goliath.website"],
    SEEK_SECONDS: 10,
    ENDPOINTS: {
        SEARCH: q => `/search-bar/search/${encodeURIComponent(q)}`,
        SHEET: id => `/media/${id}/sheet`,
        SEASON: (id, s) => `/media/${id}/season/${s}`,
        EPISODE: (id, s, e) => `/stream/${id}/episode?season=${s}&episode=${e}`,
        LIVE: () => `/tv/`,
        CATALOG_MOVIES: (page = 1) => `/catalog/movies?page=${page}&sortBy=newest&types=*&categoriesIds=*&franchisesIds=*&displayMode=large&perPage=20`
    }
};

const DOM = {
    searchForm: document.getElementById("searchForm"),
    searchInput: document.getElementById("searchInput"),
    searchButton: document.getElementById("searchButton"),
    apiStatus: document.getElementById("apiStatus"),
    apiIndicator: document.getElementById("apiIndicator"),
    catalogMessage: document.getElementById("catalogMessage"),
    mediaGrid: document.getElementById("mediaGrid"),
    resultCount: document.getElementById("resultCount"),
    detailSection: document.getElementById("detailSection"),
    detailContent: document.getElementById("detailContent"),
    playerSection: document.getElementById("playerSection"),
    playerTitle: document.getElementById("playerTitle"),
    playerMessage: document.getElementById("playerMessage"),
    closePlayerButton: document.getElementById("closePlayerButton"),
    video: document.getElementById("raykoPlayer"),
    playerWrapper: document.querySelector(".player-wrapper")
};

const STATE = {
    player: null,
    hls: null, // Instance HLS pour le Live
    currentMedia: null,
    currentSheet: null,
    currentSeason: 1,
    currentEpisode: 1,
    currentEpisodes: [],
    currentSearch: [],
    seasonNumbers: [],
    seasonCache: new Map(),
    searchRequestId: 0,
    sheetRequestId: 0,
    seasonLoadId: 0,
    episodeRequestId: 0,
    isLoadingEpisode: false,
    liveChannels: [],
    currentLiveCategory: "all",
    liveSearchQuery: "",
    livePage: 1,
    activeResumeKey: null,
    liveTotalPages: 1,
    downloadJob: null,
    downloadCancelled: false,
    explorerPage: 1,
    explorerTotalPages: 1,
    explorerFilter: "trending",
    liveServers: [],
    currentLiveChannel: null,
    currentQuality: "auto"
};

/* =========================================================
   OUTILS DE BASE
========================================================= */

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[c]);
}

function slugify(value) {
    return String(value || "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80) || "media";
}

function formatTime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = n => String(n).padStart(2, "0");
    return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

function getData(r) {
    return r?.data ?? r;
}

function normalizeImageUrl(url) {
    if (!url || typeof url !== "string") return "";
    const v = url.trim();
    if (/^https?:\/\//i.test(v)) return v;
    if (v.startsWith("//")) return `https:${v}`;
    if (v.startsWith("/")) return `${CONFIG.IMAGE_BASE}${v}`;
    return "";
}

function getMediaId(m) {
    return m?.id ?? m?.mediaId ?? m?.media_id ?? m?.tmdbId ?? null;
}

function getCurrentMediaId() {
    return getMediaId(STATE.currentSheet) ?? getMediaId(STATE.currentMedia);
}

function getMediaTitle(m) {
    return m?.title || m?.name || m?.original_title || m?.original_name || "Titre inconnu";
}

function getMediaPoster(m) {
    const c = [
        m?.poster_path, m?.poster, m?.posterPath,
        m?.posterUrl, m?.posterUrl?.original, m?.posterUrl?.large, m?.posterUrl?.medium,
        m?.large_poster_path, m?.small_poster_path,
        m?.posters?.large, m?.posters?.medium, m?.posters?.original,
        m?.image, m?.thumbnail, m?.cover, m?.coverUrl,
        m?.backdrop_path, m?.wallpaper_poster_path
    ];
    const p = c.find(v => typeof v === "string" && v.trim());
    return normalizeImageUrl(p);
}

function getMediaBackdrop(m) {
    const c = [
        m?.backdrop_path, m?.wallpaper_poster_path,
        m?.backdrop, m?.backdropUrl,
        m?.poster_path, m?.poster, m?.posterPath,
        m?.image, m?.thumbnail, m?.cover,
        m?.small_poster_path, m?.large_poster_path
    ];
    const b = c.find(v => typeof v === "string" && v.trim());
    return normalizeImageUrl(b);
}

function getMediaYear(m) {
    const d = m?.release_date || m?.releaseDate || m?.first_air_date || m?.firstAirDate;
    return d ? (String(d).match(/\d{4}/)?.[0] || "") : "";
}

function getMediaType(m) {
    return m?.type === "tv" ? "tv" : "movie";
}

function formatDuration(minutes) {
    if (!minutes || isNaN(Number(minutes))) return "";
    const v = Number(minutes);
    const h = Math.floor(v / 60);
    const r = v % 60;
    return h ? `${h} h ${r} min` : `${r} min`;
}

function setMessage(msg) {
    if (DOM.catalogMessage) DOM.catalogMessage.textContent = msg || "";
}

function showElement(el) {
    if (!el) return;
    el.hidden = false;
    el.removeAttribute("hidden");
    el.classList.remove("hidden");
}

function hideElement(el) {
    if (!el) return;
    el.hidden = true;
    el.setAttribute("hidden", "");
    el.classList.add("hidden");
}

/* =========================================================
   TMDB — MINIATURES ÉPISODES
========================================================= */

const STILL_CACHE = new Map();

async function resolveTmdbId(sheet) {
    if (!sheet) return null;

    const direct = sheet.tmdb_id ?? sheet.tmdbId ?? sheet.tmdbID;
    if (direct) return Number(direct);
    if (!CONFIG.TMDB_API_KEY) return null;

    const type = getMediaType(sheet) === "tv" ? "tv" : "movie";
    const year = getMediaYear(sheet);

    const params = new URLSearchParams({
        api_key: CONFIG.TMDB_API_KEY,
        language: "fr-FR",
        query: getMediaTitle(sheet)
    });

    if (year) params.set("year", year);

    try {
        const res = await fetch(`https://api.themoviedb.org/3/search/${type}?${params}`);
        const json = await res.json();
        const id = json?.results?.[0]?.id ?? null;

        if (id) {
            sheet.tmdb_id = id;
            if (STATE.currentSheet) STATE.currentSheet.tmdb_id = id;
        }

        return id;
    } catch {
        return null;
    }
}

async function fetchTmdbSeasonStills(tmdbId, seasonNumber) {
    if (!tmdbId || !CONFIG.TMDB_API_KEY) return new Map();

    const cacheKey = `${tmdbId}-${seasonNumber}`;
    if (STILL_CACHE.has(cacheKey)) return STILL_CACHE.get(cacheKey);

    const map = new Map();

    try {
        const url = `https://api.themoviedb.org/3/tv/${tmdbId}/season/${seasonNumber}?api_key=${CONFIG.TMDB_API_KEY}&language=fr-FR`;
        const res = await fetch(url);
        const json = await res.json();

        (json.episodes || []).forEach(ep => {
            if (ep.still_path) {
                map.set(Number(ep.episode_number), `${CONFIG.STILL_BASE}${ep.still_path}`);
            }
        });
    } catch {}

    STILL_CACHE.set(cacheKey, map);
    return map;
}

/* =========================================================
   TOGGLE FLOU MINIATURES
========================================================= */

const BLUR_KEY = "rayko-stream:blur-episode-thumbs";

function isBlurEnabled() {
    try { return localStorage.getItem(BLUR_KEY) === "1"; } catch { return false; }
}

function setBlurEnabled(value) {
    try { localStorage.setItem(BLUR_KEY, value ? "1" : "0"); } catch {}
    applyBlurState();
}

function applyBlurState() {
    const on = isBlurEnabled();
    document.body.classList.toggle("episode-thumbs-blurred", on);
    const btn = document.getElementById("blurToggle");
    if (btn) {
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        const label = btn.querySelector(".blur-toggle-label");
        if (label) label.textContent = on ? "Miniatures nettes" : "Miniatures floues";
        const icon = btn.querySelector(".blur-toggle-icon");
        if (icon) icon.textContent = on ? "◉" : "○";
    }
}

function initializeBlurToggle() {
    applyBlurState();
    const btn = document.getElementById("blurToggle");
    if (btn) {
        btn.addEventListener("click", () => setBlurEnabled(!isBlurEnabled()));
    }
}

/* =========================================================
   REPRENDRE LA LECTURE
========================================================= */

const RESUME_KEY = "rayko-stream:resume";
const RESUME_MAX = 20;
let resumeTickInterval = null;
let resumePauseTimer = null;

function getResumeEntries() {
    try {
        const r = localStorage.getItem(RESUME_KEY);
        return r ? JSON.parse(r) : [];
    } catch {
        return [];
    }
}

let resumePushTimer = null;
let lastResumePush = 0;

function saveResumeEntries(e, immediate = false) {
    try {
        localStorage.setItem(RESUME_KEY, JSON.stringify(e.slice(0, RESUME_MAX)));
    } catch {}
}

function makeResumeKey(id, type) {
    return `${type || "movie"}:${id}`;
}

function upsertResumeEntry(entry, setActive = false) {
    const type = entry.episode ? "tv" : "movie";
    const key = makeResumeKey(entry.mediaId, type);
    const entries = getResumeEntries().filter(e => e.key !== key);

    entries.unshift({
        ...entry,
        key,
        status: (setActive ? "active" : entry.status || null),
        updatedAt: Date.now()
    });

    saveResumeEntries(entries);
    renderResumeGrid();
}

function removeResumeEntry(key) {
    const entries = getResumeEntries().filter(e => e.key !== key);
    saveResumeEntries(entries, true);
    renderResumeGrid();
}

function clearAllResume() {
    saveResumeEntries([], true);
    renderResumeGrid();
}

function renderResumeGrid() {
    const grid = document.getElementById("resumeGrid");
    const empty = document.getElementById("resumeEmpty");

    if (!grid) return;

    const entries = getResumeEntries();

    if (!entries.length) {
        grid.innerHTML = "";
        if (empty) empty.style.display = "block";
        return;
    }

    if (empty) empty.style.display = "none";

    grid.innerHTML = entries.map(entry => {
        const pct = Math.min(100, Math.max(0, Math.round(entry.percent || 0)));
        const poster = entry.poster || "";
        const epLabel = entry.episode ? `Ép. ${entry.episode}` : "Film";
        const seasonLabel = entry.season && entry.episode ? `S${entry.season} · ` : "";

        const key = escapeHTML(entry.key);
        const isActive = entry.key === STATE.activeResumeKey;
        const statusBadge = isActive && entry.percent < 100
            ? `<span class="resume-status status-active">En cours</span>`
            : entry.status === "done" || entry.percent >= 100
            ? `<span class="resume-status status-done">Terminé</span>`
            : "";
        return `
            <div class="anime-card resume-card" data-key="${key}" role="button" tabindex="0">
                <div class="img-container">
                    ${poster ? `<img src="${escapeHTML(poster)}" alt="" loading="lazy">` : `<div class="poster-placeholder">▶</div>`}
                    <div class="progress-bar-wrap">
                        <div class="progress-bar-fill" style="width:${pct}%"></div>
                    </div>
                    <div class="resume-badge">${pct}%</div>
                    ${statusBadge}
                    <button type="button" class="resume-menu-btn" data-key="${key}" title="Options">⋮</button>
                    <div class="resume-menu" data-key="${key}">
                        <button type="button" class="resume-menu-delete" data-key="${key}">Supprimer</button>
                    </div>
                </div>
                <div class="anime-info">
                    <h3>${escapeHTML(entry.title || "Sans titre")}</h3>
                    <p>${escapeHTML(seasonLabel + epLabel)}${entry.duration ? ` · ${formatTime(entry.currentTime)} / ${formatTime(entry.duration)}` : ""}</p>
                </div>
            </div>`;
    }).join("");

    grid.querySelectorAll(".resume-card").forEach(card => {
        card.addEventListener("click", ev => {
            if (ev.target.closest(".resume-menu-btn, .resume-menu")) return;
            resumeFromEntry(card.dataset.key);
        });
    });

    grid.querySelectorAll(".resume-menu-btn").forEach(btn => {
        btn.addEventListener("click", ev => {
            ev.stopPropagation();
            const menu = btn.parentElement.querySelector(".resume-menu");
            const isOpen = menu.classList.contains("open");
            grid.querySelectorAll(".resume-menu.open").forEach(m => m.classList.remove("open"));
            if (!isOpen) menu.classList.add("open");
        });
    });

    grid.querySelectorAll(".resume-menu-delete").forEach(btn => {
        btn.addEventListener("click", ev => {
            ev.stopPropagation();
            removeResumeEntry(btn.dataset.key);
        });
    });
}

function startResumeTick() {
    stopResumeTick();

    resumeTickInterval = setInterval(() => {
        const player = STATE.player;

        if (!player || !STATE.currentSheet) return;
        if (player.paused()) return;

        const current = Number(player.currentTime()) || 0;
        const duration = Number(player.duration()) || 0;

        if (!duration || current < 2) return;

        const sheet = STATE.currentSheet;
        const mediaId = getMediaId(sheet);

        if (!mediaId) return;

        const isEpisode = getMediaType(sheet) === "tv" && STATE.currentSeason && STATE.currentEpisode;

        const poster = getMediaPoster(sheet);

        const key = makeResumeKey(mediaId, isEpisode ? "tv" : "movie");
        STATE.activeResumeKey = key;
        if (!getResumeEntries().some(e => e.key === key)) return;

        upsertResumeEntry({
            mediaId,
            slug: slugify(getMediaTitle(sheet)),
            title: getMediaTitle(sheet),
            poster,
            season: isEpisode ? STATE.currentSeason : null,
            episode: isEpisode ? STATE.currentEpisode : null,
            currentTime: current,
            duration,
            percent: (current / duration) * 100
        }, true);
    }, 1000);
}

function stopResumeTick() {
    if (resumeTickInterval) {
        clearInterval(resumeTickInterval);
        resumeTickInterval = null;
    }
    if (resumePauseTimer) { clearTimeout(resumePauseTimer); resumePauseTimer = null; }
    const key = STATE.activeResumeKey;
    STATE.activeResumeKey = null;
    if (key) {
        const entries = getResumeEntries();
        const ent = entries.find(e => e.key === key);
        if (ent) {
            ent.status = null;
            saveResumeEntries(entries);
            renderResumeGrid();
        }
    }
}

async function resumeFromEntry(key) {
    const entry = getResumeEntries().find(e => e.key === key);
    if (!entry) return;

    pushUrl(buildResumeUrl(entry.title, entry.season, entry.episode));

    let media = findMediaBySlug(entry.slug);

    if (!media) {
        await searchMedia(entry.title, { fromRoute: true });
        media = findMediaBySlug(entry.slug);
    }

    if (!media) {
        setMessage("Contenu introuvable.");
        return;
    }

    await openMedia(media, { fromRoute: true });

    const trySeek = (attempt = 0) => {
        const player = STATE.player;
        if (!player) return;

        if (player.readyState() >= 1) {
            player.currentTime(entry.currentTime);
            player.play().catch(() => {});
        } else if (attempt < 30) {
            setTimeout(() => trySeek(attempt + 1), 300);
        }
    };

    if (entry.episode) {
        await loadSeason(entry.season);
        await playEpisode(entry.season, entry.episode, { fromRoute: true });
        setTimeout(() => trySeek(), 500);
    } else {
        await playMovie(STATE.currentSheet, { fromRoute: true });
        setTimeout(() => trySeek(), 500);
    }
}

/* =========================================================
   EXPLORATEUR, LIVE TV, NORTHLIVE
========================================================= */

const TMDB_GENRES = {
    28: "Action", 12: "Aventure", 16: "Animation", 35: "Comédie",
    80: "Crime", 99: "Documentaire", 18: "Drame", 14: "Fantastique",
    27: "Horreur", 9648: "Mystère", 10749: "Romance", 878: "Sci-Fi", 53: "Thriller"
};

async function loadExplorer(filterKey = "trending", page = 1) {
    if (!DOM.mediaGrid) return;

    STATE.explorerFilter = filterKey;
    STATE.explorerPage = page;

    DOM.mediaGrid.innerHTML = `<div class="loading-spinner" style="margin: 40px auto;"></div>`;
    if (DOM.resultCount) DOM.resultCount.textContent = "…";

    const titleEl = document.getElementById("explorerTitle");
    const descEl = document.getElementById("explorerDesc");
    const msgEl = document.getElementById("catalogMessage");

    if (msgEl) msgEl.style.display = "block";

    let url = "";
    let title = "";
    let desc = "";
    let usePurstream = false;

    if (filterKey === "trending") {
        url = `https://api.themoviedb.org/3/trending/all/week?api_key=${CONFIG.TMDB_API_KEY}&language=fr-FR`;
        title = "Tendances de la semaine";
        desc = "Les films et séries les plus populaires.";
    } else if (filterKey === "movie") {
        url = `https://api.themoviedb.org/3/movie/popular?api_key=${CONFIG.TMDB_API_KEY}&language=fr-FR`;
        title = "Films populaires";
        desc = "Les plus gros succès du box-office.";
    } else if (filterKey === "tv") {
        url = `https://api.themoviedb.org/3/discover/tv?api_key=${CONFIG.TMDB_API_KEY}&language=fr-FR&sort_by=popularity.desc&page=${page}`;
        title = "Séries & Animes";
        desc = "Les séries les plus regardées.";
    } else if (filterKey.startsWith("genre-")) {
        const genreId = filterKey.split("-")[1];
        url = `https://api.themoviedb.org/3/discover/movie?api_key=${CONFIG.TMDB_API_KEY}&language=fr-FR&with_genres=${genreId}&sort_by=popularity.desc`;
        title = `Genre : ${TMDB_GENRES[genreId] || "Inconnu"}`;
        desc = `Films populaires dans la catégorie ${TMDB_GENRES[genreId]}.`;
    } else if (filterKey.startsWith("lang-")) {
        const langCode = filterKey.split("-")[1];
        url = `https://api.themoviedb.org/3/discover/movie?api_key=${CONFIG.TMDB_API_KEY}&language=fr-FR&with_original_language=${langCode}&sort_by=popularity.desc`;
        title = `Langue : ${langCode === "ja" ? "Japonais (Anime)" : langCode === "fr" ? "Français" : "Anglais"}`;
        desc = `Contenus originaux en ${langCode}.`;
    }

    if (titleEl) titleEl.textContent = title;
    if (descEl) descEl.textContent = desc;

    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("Erreur API");

        const data = await res.json();
        let items = [];

        if (usePurstream) {
            items = extractSearchResults(data);
            const pagination = data?.pagination || data?.meta || data || {};
            STATE.explorerTotalPages = pagination?.totalPages ?? pagination?.total_pages ?? pagination?.last_page ?? pagination?.total ?? 1;
            if (STATE.explorerTotalPages < 1) STATE.explorerTotalPages = 1;
        } else {
            items = (data.results || []).filter(i => i.media_type !== "person");
            STATE.explorerTotalPages = data?.total_pages ?? 1;
        }

        // Masquer les contenus pas encore sortis (date de sortie future)
        const today = new Date().toISOString().slice(0, 10);
        items = items.filter(i => {
            const d = i.release_date || i.first_air_date || "";
            return !d || d <= today;
        });

        STATE.explorerPage = page;

        DOM.mediaGrid.innerHTML = "";
        if (DOM.resultCount) DOM.resultCount.textContent = items.length;

        if (!items.length) {
            DOM.mediaGrid.innerHTML = `<p class="empty-message">Aucun résultat.</p>`;
            renderExplorerPagination();
            return;
        }

        renderExplorerGrid(items);
        renderExplorerPagination();
    } catch (err) {
        console.error("[Explorer] Erreur:", err);
        DOM.mediaGrid.innerHTML = `<p class="empty-message">Erreur de chargement.</p>`;
        renderExplorerPagination();
    }
}

async function loadTop10() {
    const grid = document.getElementById("top10Grid");
    if (!grid) return;
    try {
        const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.CATALOG_MOVIES()}`);
        const json = await res.json();
        const items = json?.data?.items || [];
        if (!items.length) { grid.closest("#top10Section")?.remove(); return; }
        items.forEach((item, i) => {
            const title = item.title || item.name || "Sans titre";
            const poster = item.large_poster_path || item.small_poster_path || "";
            const card = document.createElement("article");
            card.className = "top10-card";
            card.tabIndex = 0;
            card.innerHTML = `
                <span class="top10-rank">${i + 1}</span>
                <div class="top10-poster">${poster ? `<img src="${poster}" alt="${title}" loading="lazy" decoding="async">` : `<div class="poster-placeholder">R</div>`}</div>
                <div class="top10-info"><h3>${title}</h3></div>`;
            card.addEventListener("click", () => {
                if (DOM.searchInput) DOM.searchInput.value = title;
                searchMedia(title);
            });
            grid.appendChild(card);
        });
        const prev = document.getElementById("top10Prev");
        const next = document.getElementById("top10Next");
        const amount = () => Math.max(160, grid.querySelector(".top10-card")?.offsetWidth || 160) * 2;
        const updateArrows = () => {
            if (prev) prev.disabled = grid.scrollLeft <= 4;
            if (next) next.disabled = grid.scrollLeft + grid.clientWidth >= grid.scrollWidth - 4;
        };
        prev?.addEventListener("click", () => grid.scrollBy({ left: -amount(), behavior: "smooth" }));
        next?.addEventListener("click", () => grid.scrollBy({ left: amount(), behavior: "smooth" }));
        grid.addEventListener("scroll", updateArrows);
        updateArrows();
    } catch (_) {
        grid.closest("#top10Section")?.remove();
    }
}

function renderExplorerGrid(items) {
    if (!DOM.mediaGrid) return;

    items.forEach(item => {
        const title = item.title || item.name || item.original_title || item.original_name || "Sans titre";
        const poster = item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : "";
        const year = (item.release_date || item.first_air_date || "").substring(0, 4);
        const type = item.media_type === "tv" || item.first_air_date ? "tv" : "movie";

        const card = document.createElement("article");
        card.className = "media-card";
        card.tabIndex = 0;

        card.innerHTML = `
            <div class="media-poster">
                ${poster ? `<img src="${poster}" alt="${title}" loading="lazy">` : `<div class="poster-placeholder">R</div>`}
                <span class="media-type">${type === "tv" ? "Série / Anime" : "Film"}</span>
            </div>
            <div class="media-card-info">
                <h3>${title}</h3>
                <span>${year || "Date inconnue"}</span>
            </div>`;

        card.addEventListener("click", () => {
            if (DOM.searchInput) DOM.searchInput.value = title;
            searchMedia(title);
        });

        DOM.mediaGrid.appendChild(card);
    });
}

function renderExplorerPagination() {
    const container = document.getElementById("mediaGrid");
    if (!container) return;

    let pag = document.getElementById("explorerPagination");
    if (!pag) {
        pag = document.createElement("div");
        pag.id = "explorerPagination";
        pag.className = "explorer-pagination";
        container.parentNode.appendChild(pag);
    }

    pag.hidden = false;

    const pageInfo = document.getElementById("explorerPageInfo");
    if (pageInfo) {
        pageInfo.textContent = `Page ${STATE.explorerPage} / ${STATE.explorerTotalPages}`;
    }

    const prevBtn = document.getElementById("explorerPrevPage");
    const nextBtn = document.getElementById("explorerNextPage");

    if (prevBtn) {
        prevBtn.disabled = STATE.explorerPage <= 1;
        prevBtn.classList.toggle("disabled", STATE.explorerPage <= 1);
        prevBtn.onclick = () => {
            if (STATE.explorerPage > 1) loadExplorer(STATE.explorerFilter, STATE.explorerPage - 1);
        };
    }

    if (nextBtn) {
        nextBtn.disabled = STATE.explorerPage >= STATE.explorerTotalPages;
        nextBtn.classList.toggle("disabled", STATE.explorerPage >= STATE.explorerTotalPages);
        nextBtn.onclick = () => {
            if (STATE.explorerPage < STATE.explorerTotalPages) loadExplorer(STATE.explorerFilter, STATE.explorerPage + 1);
        };
    }
}

function initializeExplorer() {
    const buttons = document.querySelectorAll(".filter-btn");

    buttons.forEach(btn => {
        btn.addEventListener("click", () => {
            buttons.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            loadExplorer(btn.getAttribute("data-filter"), 1);
        });
    });

    loadExplorer("trending", 1);
}

/* =========================================================
   LIVE TV — CHARGEMENT DES CHAÎNES
========================================================= */

const PRIORITY = [
    ["tf1", "tf1 fhd"],
    ["france 2", "france 2 hd"],
    ["france 3", "france 3 hd"],
    ["__canal__"],
    ["france 5", "france 5 hd"],
    ["m6", "m6 fhd"],
    ["arte", "arte hd"],
    ["c8", "c8 hd"],
    ["w9", "w9 hd"],
    ["tmc", "tmc hd"],
    ["tfx"],
    ["lcp", "lcp hd", "lcp public senat"],
    ["france 4", "france 4 hd"],
    ["bfm tv", "bfm tv hd"],
    ["cnews", "c news", "i tele"],
    ["cstar", "c star", "cstar fhd", "c star fhd"],
    ["gulli", "gulli fhd"],
    ["france o", "france o hd"],
    ["tf1 series films", "tf1 series film hd", "hd1"],
    ["l equipe", "lequipe", "l equipe 21"],
    ["6ter", "6 ter", "6ter fhd"],
    ["rmc story", "rmc story hd"],
    ["rmc decouverte", "rmc decouverte hd"],
    ["cherie 25", "cherie25"],
    ["lci", "lci hd"],
    ["france info", "franceinfo", "france info hd"],
];

const norm = s => String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function priorityIndex(ch) {
    const nn = norm(ch?.name);
    if (nn === "canal" || nn === "canal hd" || nn === "canal fhd" || nn === "canal plus") return 3;
    for (let i = 0; i < PRIORITY.length; i++) {
        if (PRIORITY[i].includes(nn)) return i;
    }
    return 999;
}

function getLiveChannelRoute(channel) {
    const raw = channel?.api_name || channel?.slug || channel?.code || channel?.name || "";
    const route = slugify(raw);
    console.log("[Live] Channel:", channel?.name, "-> raw:", raw, "-> route:", route);
    return route;
}

async function loadLiveTV(page = 1, category = "all") {
    const liveGrid = document.getElementById("liveGrid");
    if (!liveGrid) return;

    STATE.livePage = page;
    STATE.currentLiveCategory = category;

    liveGrid.innerHTML = `<div class="loading-spinner" style="margin: 40px auto;"></div>`;

    try {
        let allChannels = [];
        let apiPage = 1;
        const perPage = 100;

        while (true) {
            const params = new URLSearchParams({ page: String(apiPage), perPage: String(perPage) });
            if (category && category !== "all") params.set("categories", category);
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.LIVE()}?${params}`);
            const json = await res.json();

            const items = json?.data?.items || json?.items || [];
            if (!items || !items.length) break;

            allChannels = allChannels.concat(items);
            if (items.length < perPage) break;
            apiPage++;

            if (apiPage > 50) break;
        }

        let channels = allChannels;

        channels.sort((a, b) => {
            const pa = priorityIndex(a);
            const pb = priorityIndex(b);
            if (pa !== pb) return pa - pb;
            return String(a.name || "").localeCompare(String(b.name || ""));
        });

        // Liste des chaines avec logo (vue par defaut) + toutes les chaines (recherche)
        const LOGO_NAMES = new Set(PRIORITY.flat().filter(x => x && x !== "__canal__"));
        ["canal", "canal hd", "canal fhd", "canal plus"].forEach(n => LOGO_NAMES.add(n));
        STATE.liveLogoChannels = channels.filter(c => LOGO_NAMES.has(norm(c.name)));
        STATE.liveChannels = channels;

        const countEl = document.getElementById("liveCount");
        if (countEl) countEl.textContent = STATE.liveLogoChannels.length;

        const categories = ["all", ...new Set(STATE.liveChannels.map(c => c.category || "Autres"))];
        const catContainer = document.getElementById("liveCategories");

        if (catContainer) {
            catContainer.innerHTML = categories.map(cat => `
                <button class="filter-btn ${cat === category ? "active" : ""}" data-live-category="${escapeHTML(cat)}">
                    ${cat === "all" ? "Toutes les chaînes" : escapeHTML(cat)}
                </button>
            `).join("");

            catContainer.querySelectorAll(".filter-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    const cat = btn.getAttribute("data-live-category");
                    catContainer.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
                    btn.classList.add("active");
                    loadLiveTV(1, cat);
                });
            });
        }

        renderLiveGrid();
    } catch (err) {
        console.error("[Live] Erreur:", err);
        liveGrid.innerHTML = `<p class="empty-message">Erreur de chargement des chaînes.</p>`;
    }
}

function renderLiveGrid() {
    const liveGrid = document.getElementById("liveGrid");
    if (!liveGrid) return;

    const query = (document.getElementById("liveSearchInput")?.value || "").toLowerCase();

    // Sans recherche : uniquement les chaines avec logo. Avec recherche : toutes les chaines.
    const base = query ? STATE.liveChannels : (STATE.liveLogoChannels || STATE.liveChannels);

    const filtered = base.filter(c => {
        const name = String(c?.name || "");
        const category = String(c?.category || "Autres");

        const matchCat =
            STATE.currentLiveCategory === "all" ||
            category === STATE.currentLiveCategory;

        return matchCat && name.toLowerCase().includes(query);
    });

    const perPage = 48;
    const total = filtered.length;
    const countEl = document.getElementById("liveCount");
    if (countEl) countEl.textContent = total;
    STATE.liveTotalPages = Math.ceil(total / perPage) || 1;
    if (STATE.livePage > STATE.liveTotalPages) STATE.livePage = 1;

    const start = (STATE.livePage - 1) * perPage;
    const paged = filtered.slice(start, start + perPage);

    if (!paged.length) {
        liveGrid.innerHTML = `<p class="empty-message">Aucune chaîne trouvée.</p>`;
        renderLivePagination(0, 1);
        return;
    }

    liveGrid.innerHTML = paged.map((channel, index) => {
        const name = String(channel?.name || "Chaîne");
        const category = String(channel?.category || "Autres");
        const logo = typeof channel?.logo === "string" ? channel.logo : "";
        const route = getLiveChannelRoute(channel);
        const initials = name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "TV";
        const localLogo = `/logos/${route}.png`;

        return `
            <article class="media-card live-card"
                data-channel="${escapeHTML(route)}"
                data-name="${escapeHTML(name)}"
                data-index="${index}">
                <div class="live-logo-container"
                    style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;padding:15px;background:linear-gradient(160deg,#141220,#0d0b14);position:relative;overflow:hidden;">
                    <span class="live-logo-fallback">${escapeHTML(initials)}</span>
                    <img src="${escapeHTML(localLogo)}" data-fallback="${escapeHTML(logo)}" alt="${escapeHTML(name)}"
                        style="position:relative;z-index:1;max-width:100%;max-height:100%;object-fit:contain;" loading="lazy"
                        onload="this.previousElementSibling.style.display='none'"
                        onerror="var f=this.getAttribute('data-fallback');if(f&&this.dataset.t!=='1'){this.dataset.t='1';this.src=f;}else{this.remove();}">
                </div>
                <div class="media-card-info" style="text-align:center;">
                    <h3 style="font-size:13px;">${escapeHTML(name)}</h3>
                    <span style="font-size:10px;color:var(--purple-light);">${escapeHTML(category)}</span>
                </div>
            </article>`;
    }).join("");

    liveGrid.querySelectorAll(".live-card").forEach(card => {
        card.addEventListener("click", () => {
            history.pushState(null, "", `/direct/${encodeURIComponent(card.dataset.channel)}`);
            playLiveChannel(card.dataset.channel, card.dataset.name);
        });
    });

    renderLivePagination(total, STATE.liveTotalPages);
}

function renderLivePagination(total, totalPages) {
    let pag = document.getElementById("livePagination");
    if (!pag) {
        pag = document.createElement("div");
        pag.id = "livePagination";
        pag.className = "explorer-pagination";
        pag.innerHTML = `
            <button type="button" id="livePrevPage" class="filter-btn">← Précédent</button>
            <span id="livePageInfo" style="margin:0 12px;color:var(--text-soft);font-weight:700;">Page 1 / 1</span>
            <button type="button" id="liveNextPage" class="filter-btn">Suivant →</button>
        `;
        const liveGrid = document.getElementById("liveGrid");
        if (liveGrid && liveGrid.parentNode) {
            liveGrid.parentNode.appendChild(pag);
        } else {
            document.body.appendChild(pag);
        }
    }

    const pageInfo = document.getElementById("livePageInfo");
    const prevBtn = document.getElementById("livePrevPage");
    const nextBtn = document.getElementById("liveNextPage");

    if (!pageInfo || !prevBtn || !nextBtn) return;

    pageInfo.textContent = `Page ${STATE.livePage} / ${totalPages}`;
    pag.style.display = "flex";

    prevBtn.disabled = STATE.livePage <= 1;
    prevBtn.classList.toggle("disabled", STATE.livePage <= 1);
    prevBtn.onclick = () => {
        if (STATE.livePage > 1) loadLiveTV(STATE.livePage - 1);
    };

    nextBtn.disabled = STATE.livePage >= totalPages;
    nextBtn.classList.toggle("disabled", STATE.livePage >= totalPages);
    nextBtn.onclick = () => {
        if (STATE.livePage < totalPages) loadLiveTV(STATE.livePage + 1);
    };
}

/* =========================================================
   NORTHLIVE — LECTEUR TV INTÉGRÉ (AVEC HLS)
========================================================= */

let currentLiveServer = "";

async function playLiveChannel(channelRoute, channelName, server = currentLiveServer) {
    console.log("[Live] playLiveChannel called:", { channelRoute, channelName, server });
    showElement(DOM.playerSection);
    if (DOM.playerTitle) DOM.playerTitle.textContent = `EN DIRECT : ${channelName}`;
    if (DOM.playerMessage) DOM.playerMessage.textContent = "Chargement du flux...";
    if (DOM.playerSection) DOM.playerSection.scrollIntoView({ behavior: "smooth" });

    // Create server selector immediately
    createServerSelector();

    try {
        const serverParam = server ? `&server=${encodeURIComponent(server)}` : "";
        const res = await fetch(`/api/live?route=${encodeURIComponent(channelRoute)}${serverParam}`);
        const data = await res.json();

        if (!res.ok || !data.url) {
            throw new Error(data.error || "Flux indisponible.");
        }

        const player = initializePlayer();
        if (!player) return;

        if (STATE.hls) {
            try { STATE.hls.destroy(); } catch(_) {}
            STATE.hls = null;
        }

        const streamUrl = data.url;

        if (window.Hls && Hls.isSupported()) {
            const hls = new Hls();
            STATE.hls = hls;
            hls.loadSource(streamUrl);
            hls.attachMedia(DOM.video);
            hls.on(Hls.Events.MANIFEST_PARSED, function() {
                player.play().catch(() => {
                    if (DOM.playerMessage) DOM.playerMessage.textContent = "Clique sur Lecture.";
                });
            });
        } else if (DOM.video.canPlayType('application/vnd.apple.mpegurl')) {
            DOM.video.src = streamUrl;
            player.play().catch(() => {});
        } else {
            throw new Error("HLS non supporté par ce navigateur.");
        }

        if (DOM.playerMessage) DOM.playerMessage.textContent = "";
        if (player.setTitle) player.setTitle(`EN DIRECT : ${channelName}`);

        // Store current channel info for server switching
        STATE.currentLiveChannel = { route: channelRoute, name: channelName };
        currentLiveServer = server || data.server || "";
        
        // Fetch available servers for this channel
        fetchLiveServers(channelRoute);

    } catch (err) {
        console.error("[Live] Play error:", err);
        if (DOM.playerMessage) DOM.playerMessage.textContent = "Impossible de lire cette chaîne (flux introuvable).";
    }
}

async function fetchLiveServers(channelRoute) {
    try {
        const res = await fetch(`/api/live/servers?route=${encodeURIComponent(channelRoute)}`);
        const data = await res.json();
        if (data.servers && data.servers.length > 0) {
            STATE.liveServers = data.servers;
            updateServerSelector();
        }
    } catch (err) {
        console.warn("[Live] Failed to fetch servers:", err);
    }
}

function updateServerSelector() {
    const selector = document.getElementById("liveServerSelector");
    if (!selector) return;
    
    const servers = STATE.liveServers || [];
    // Always show selector with at least "Auto" option
    const options = [{ id: "auto", name: "Auto" }, ...servers];
    selector.style.display = "inline-block";
    selector.innerHTML = options.map(s => 
        `<option value="${escapeHTML(s.id)}" ${s.id === currentLiveServer ? "selected" : ""}>${escapeHTML(s.name)}</option>`
    ).join("");
    selector.value = currentLiveServer || "auto";
}

function createServerSelector() {
    if (document.getElementById("liveServerSelector")) return;
    
    const selector = document.createElement("select");
    selector.id = "liveServerSelector";
    selector.className = "live-server-selector";
    selector.style.cssText = "margin-left:10px;padding:6px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:#fff;font-size:12px;font-family:inherit;cursor:pointer;display:none;";
    
    selector.addEventListener("change", async () => {
        const server = selector.value;
        if (STATE.currentLiveChannel) {
            currentLiveServer = server;
            await playLiveChannel(STATE.currentLiveChannel.route, STATE.currentLiveChannel.name, server);
        }
    });
    
    const playerHeading = document.querySelector(".player-heading");
    if (playerHeading) {
        playerHeading.appendChild(selector);
    }
}

function closePlayer() { 
    if (STATE.hls) {
        try { STATE.hls.destroy(); } catch(_) {}
        STATE.hls = null;
    }
    if (STATE.player) { 
        STATE.player.pause(); 
        STATE.player.reset(); 
    } 
    stopResumeTick(); 
    hideElement(DOM.playerSection); 
}

/* =========================================================
   ROUTING
========================================================= */
function buildSearchUrl(q) { return `/search/${encodeURIComponent(q.trim())}`; }
function buildWatchUrl(title, season, episode) {
    const slug = slugify(title);
    if (season && episode) return `/watch/${slug}/s${season}/e${episode}`;
    if (season) return `/watch/${slug}/s${season}`;
    return `/watch/${slug}`;
}
function buildResumeUrl(title, season, episode) {
    return buildWatchUrl(title, season, episode);
}
function pushUrl(url) { if (location.pathname + location.search === url) return; history.pushState({ rayko: true }, "", url); }

function parseRoute() {
    const path = decodeURIComponent(location.pathname);
    const parts = path.split("/").filter(Boolean);
    if (parts[0] === "search" && parts[1]) return { type: "search", query: parts[1] };
    if (parts[0] === "watch" && parts[1]) {
        const route = { type: "watch", slug: parts[1] };
        const sm = parts[2]?.match(/^s(\d+)$/i); if (sm) route.season = Number(sm[1]);
        const em = parts[3]?.match(/^e(\d+)$/i); if (em) route.episode = Number(em[1]);
        return route;
    }
    return { type: "home" };
}

function findMediaBySlug(slug) { return STATE.currentSearch.find(m => slugify(getMediaTitle(m)) === slug) || null; }

async function applyRoute(route) {
    if (route.type === "search") { if (DOM.searchInput) DOM.searchInput.value = route.query; await searchMedia(route.query, { fromRoute: true }); return; }
    if (route.type === "watch") {
        let media = findMediaBySlug(route.slug);
        if (!media) { const guess = route.slug.replace(/-/g, " "); await searchMedia(guess, { fromRoute: true }); media = findMediaBySlug(route.slug); }
        if (!media) { setMessage("Contenu introuvable."); return; }
        await openMedia(media, { fromRoute: true });
        if (route.season) { await loadSeason(route.season); if (route.episode) await playEpisode(route.season, route.episode, { fromRoute: true }); }
    }
}

/* =========================================================
   API
========================================================= */
async function apiRequest(endpoint) {
    const res = await fetch(CONFIG.API_BASE + endpoint, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`);
    const json = await res.json();
    if (json?.type === "error") throw new Error(json.message || "Erreur API");
    return json;
}

async function apiRequestAuth(endpoint, options = {}) {
    const res = await fetch(CONFIG.API_BASE + endpoint, {
        ...options,
        headers: { Accept: "application/json", ...authHeaders(), ...(options.headers || {}) }
    });
    if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`);
    const json = await res.json();
    if (json?.type === "error") throw new Error(json.message || "Erreur API");
    return json;
}

function setApiStatus(online, message = "") {
    const msg = message || (online ? "API connectée" : "API indisponible");
    const el = document.getElementById("apiStatusText");
    if (el) el.textContent = msg;
    DOM.apiIndicator?.classList.toggle("online", online);
    DOM.apiIndicator?.classList.toggle("offline", !online);
}

/* =========================================================
   RECHERCHE
========================================================= */
function extractSearchResults(response) {
    const data = getData(response); const items = data?.items;
    if (Array.isArray(items)) return items;
    if (Array.isArray(items?.movies?.items)) return items.movies.items;
    if (Array.isArray(items?.series?.items)) return items.series.items;
    if (Array.isArray(items?.results)) return items.results;
    if (Array.isArray(data?.results)) return data.results;
    if (Array.isArray(data?.medias)) return data.medias;
    if (items && getMediaId(items)) return [items];
    return [];
}

async function searchMedia(query, options = {}) {
    const requestId = ++STATE.searchRequestId;
    if (!query.trim()) { setMessage("Entre un titre."); return; }
    setMessage("Recherche...");
    if (DOM.mediaGrid) DOM.mediaGrid.innerHTML = "";
    hideElement(DOM.detailSection); hideElement(DOM.playerSection);
    if (!options.fromRoute) pushUrl(buildSearchUrl(query));

    try {
        const response = await apiRequest(CONFIG.ENDPOINTS.SEARCH(query));
        if (requestId !== STATE.searchRequestId) return;
        const results = extractSearchResults(response);
        STATE.currentSearch = results;
        renderSearchResults(results);
        setApiStatus(true);
        setMessage(results.length ? "" : "Aucun résultat.");
    } catch (error) {
        if (requestId !== STATE.searchRequestId) return;
        setMessage("Impossible de charger les résultats.");
        setApiStatus(false);
    }
}

function renderSearchResults(results) {
    if (!DOM.mediaGrid) return;
    DOM.mediaGrid.innerHTML = "";
    if (DOM.resultCount) DOM.resultCount.textContent = results.length;
    const msgEl = document.getElementById("catalogMessage"); if (msgEl) msgEl.style.display = "none";

    results.forEach(media => {
        const id = getMediaId(media); if (!id) return;
        const title = getMediaTitle(media); const poster = getMediaPoster(media); const year = getMediaYear(media); const type = getMediaType(media);
        const card = document.createElement("article");
        card.className = "media-card"; card.tabIndex = 0;
        card.innerHTML = `
            <div class="media-poster">
                ${poster ? `<img src="${escapeHTML(poster)}" alt="${escapeHTML(title)}" loading="lazy">` : `<div class="poster-placeholder">R</div>`}
                <span class="media-type">${type === "tv" ? "Série / Anime" : "Film"}</span>
            </div>
            <div class="media-card-info"><h3>${escapeHTML(title)}</h3><span>${escapeHTML(year || "Date inconnue")}</span></div>`;
        card.addEventListener("click", () => openMedia(media));
        DOM.mediaGrid.appendChild(card);
    });
}

/* =========================================================
   SHEET + DETAILS
========================================================= */
function extractSheet(response) {
    let data = response?.data ?? response;
    for (let i = 0; i < 4; i++) {
        if (!data || typeof data !== "object") break;
        if (Array.isArray(data)) { data = data[0]; continue; }
        if (data.items && !Array.isArray(data.items) && typeof data.items === "object") { data = data.items; continue; }
        if (data.media && typeof data.media === "object") { data = data.media; continue; }
        break;
    }
    return data;
}

async function openMedia(media, options = {}) {
    const id = getMediaId(media); if (!id) return;
    if (!options.fromRoute) pushUrl(buildWatchUrl(getMediaTitle(media)));
    const requestId = ++STATE.sheetRequestId;
    STATE.seasonLoadId++; STATE.episodeRequestId++;
    STATE.currentMedia = media; STATE.currentSheet = null; STATE.currentSeason = 1; STATE.currentEpisode = 1;
    STATE.currentEpisodes = []; STATE.seasonNumbers = []; STATE.seasonCache.clear(); STATE.isLoadingEpisode = false;
    hideElement(DOM.playerSection); showElement(DOM.detailSection);
    if (DOM.detailContent) DOM.detailContent.innerHTML = `<div class="detail-loading"><div class="loading-spinner"></div><p>Chargement...</p></div>`;
    DOM.detailSection?.scrollIntoView({ behavior: "smooth", block: "start" });

    try {
        const response = await apiRequest(CONFIG.ENDPOINTS.SHEET(id));
        if (requestId !== STATE.sheetRequestId) return;
        const rawSheet = extractSheet(response);
        if (!rawSheet || typeof rawSheet !== "object") throw new Error("Réponse invalide.");
        const sheet = { ...media, ...rawSheet, id: rawSheet.id ?? id, type: rawSheet.type ?? media.type, title: rawSheet.title ?? media.title };
        STATE.currentSheet = sheet;
        renderDetail(sheet); showElement(DOM.detailSection);
        if (getMediaType(sheet) === "tv") await initializeSeries(sheet, requestId);
    } catch (error) {
        if (requestId !== STATE.sheetRequestId) return;
        DOM.detailContent.innerHTML = `<div class="error-message"><h3>Erreur.</h3><p>${escapeHTML(error.message)}</p></div>`;
        showElement(DOM.detailSection);
    }
}

function getSeasonNumbers(sheet) {
    const found = new Set();
    const seasonData = sheet?.seasons ?? sheet?.season_list ?? sheet?.seasonList ?? sheet?.available_seasons ?? sheet?.availableSeasons;
    if (typeof seasonData === "number" || (typeof seasonData === "string" && /^\d+$/.test(seasonData))) {
        const c = Number(seasonData); if (c > 0 && c < 100) for (let n = 1; n <= c; n++) found.add(n);
    }
    if (Array.isArray(seasonData)) {
        seasonData.forEach((season, index) => {
            let n = null;
            if (typeof season === "number") n = season;
            else if (typeof season === "string") { const m = season.match(/\d+/); if (m) n = Number(m[0]); }
            else if (season && typeof season === "object") { n = season.season_number ?? season.seasonNumber ?? season.number ?? season.season ?? null; }
            if (n !== null && Number(n) >= 0) found.add(Number(n));
            else if (seasonData.length) found.add(index + 1);
        });
    }
    const urls = Array.isArray(sheet?.urls) ? sheet.urls : [];
    urls.forEach(item => {
        const url = typeof item === "string" ? item : item?.url;
        if (url) for (const match of String(url).matchAll(/\/S(\d+)\/E\d+/gi)) found.add(Number(match[1]));
    });
    if (!found.size) {
        const c = Number(sheet?.season_count ?? sheet?.number_of_seasons ?? sheet?.numberOfSeasons ?? 0);
        if (c > 0 && c < 100) for (let n = 1; n <= c; n++) found.add(n);
    }
    return [...found].filter(n => Number.isInteger(n) && n >= 0).sort((a, b) => a - b);
}

function getSeasonCount(sheet) { return getSeasonNumbers(sheet).length; }

async function initializeSeries(sheet, requestId) {
    const seasons = getSeasonNumbers(sheet); STATE.seasonNumbers = seasons;
    if (!seasons.length) { showSeasonError("Aucune saison détectée."); return; }
    renderSeasonSelector(seasons);
    if (requestId !== STATE.sheetRequestId) return;
    await loadSeason(seasons[0]);
}

function renderSeasonSelector(seasons) {
    const container = document.getElementById("seasonSelector"); if (!container) return;
    container.innerHTML = `
        <div class="season-selector">
            <label for="seasonSelect">Choisir une saison</label>
            <select id="seasonSelect">${seasons.map(n => `<option value="${n}">Saison ${n}</option>`).join("")}</select>
        </div>
        <div id="seasonEpisodes"><p class="loading-text">Chargement des épisodes...</p></div>`;
    container.querySelector("#seasonSelect").addEventListener("change", ev => loadSeason(Number(ev.target.value)));
}

function extractEpisodeArray(response) {
    const data = getData(response);
    const c = [data?.episodes, data?.items?.episodes, data?.items?.items, data?.items, data?.results, data?.data?.episodes, data?.data?.items, data?.season?.episodes];
    for (const cand of c) if (Array.isArray(cand)) return cand;
    if (data && typeof data === "object") for (const v of Object.values(data)) { if (Array.isArray(v) && v.some(i => i && typeof i === "object" && (i.episode || i.episode_number || i.episodeNumber || i.url))) return v; }
    return [];
}

function getEpisodeNumber(ep, index) { return Number(ep?.episode ?? ep?.episode_number ?? ep?.episodeNumber ?? ep?.number ?? index + 1); }
function getEpisodeTitle(ep, index) { return ep?.title || ep?.name || ep?.episode_title || `Épisode ${getEpisodeNumber(ep, index)}`; }
function getEpisodeOverview(ep) { return ep?.overview || ep?.description || ep?.synopsis || ""; }
function getEpisodePoster(ep) { return normalizeImageUrl(ep?._stillUrl || ep?.still_path || ep?.image || ep?.thumbnail || ep?.poster_path || ""); }

function getEpisodesFromSheet(sheet, seasonNumber) {
    const urls = Array.isArray(sheet?.urls) ? sheet.urls : []; const found = [];
    urls.forEach(item => {
        const url = typeof item === "string" ? item : item?.url; if (!url) return;
        const m = String(url).match(/\/S(\d+)\/E(\d+)/i); if (!m) return;
        if (Number(m[1]) !== seasonNumber) return;
        found.push({ episode: Number(m[2]), title: `Épisode ${m[2]}`, url });
    });
    found.sort((a, b) => a.episode - b.episode); return found;
}

async function loadSeason(seasonNumber) {
    const id = getCurrentMediaId(); const sheet = STATE.currentSheet; if (!id || !sheet) return;
    const loadId = ++STATE.seasonLoadId; STATE.currentSeason = seasonNumber;
    const container = document.getElementById("seasonEpisodes");
    if (container) container.innerHTML = `<div class="season-loading"><div class="loading-spinner"></div><p>Chargement saison ${seasonNumber}...</p></div>`;
    try {
        let episodes = STATE.seasonCache.get(seasonNumber);
        if (!episodes) {
            const response = await apiRequest(CONFIG.ENDPOINTS.SEASON(id, seasonNumber));
            if (loadId !== STATE.seasonLoadId) return;
            episodes = extractEpisodeArray(response);
            episodes = episodes.map((ep, i) => ({ ...ep, episode: getEpisodeNumber(ep, i) }));
            episodes.sort((a, b) => a.episode - b.episode);
            if (!episodes.length) episodes = getEpisodesFromSheet(sheet, seasonNumber);
            if (episodes.some(ep => !getEpisodePoster(ep))) {
                const tmdbId = await resolveTmdbId(sheet);
                if (tmdbId) {
                    const stills = await fetchTmdbSeasonStills(tmdbId, seasonNumber);
                    episodes = episodes.map(ep => {
                        if (getEpisodePoster(ep)) return ep;
                        const still = stills.get(Number(ep.episode));
                        return still ? { ...ep, _stillUrl: still } : ep;
                    });
                }
            }
            STATE.seasonCache.set(seasonNumber, episodes);
        }
        if (loadId !== STATE.seasonLoadId) return;
        STATE.currentEpisodes = episodes; renderEpisodes(episodes, seasonNumber);
    } catch (error) {
        if (loadId !== STATE.seasonLoadId) return;
        const fallback = getEpisodesFromSheet(sheet, seasonNumber); STATE.currentEpisodes = fallback;
        if (fallback.length) renderEpisodes(fallback, seasonNumber);
        else if (container) container.innerHTML = `<p class="error-message">Impossible de charger la saison ${seasonNumber}.</p>`;
    }
}

function renderEpisodes(episodes, seasonNumber) {
    const container = document.getElementById("seasonEpisodes"); if (!container) return;
    if (!episodes.length) { container.innerHTML = `<p class="empty-message">Aucun épisode.</p>`; return; }
    const seriesPoster = getMediaPoster(STATE.currentSheet);
    container.innerHTML = `
        <div class="episodes-header"><h3>Saison ${seasonNumber}</h3><span>${episodes.length} épisodes</span></div>
        <div class="episodes-list">
            ${episodes.map((ep, i) => {
                const n = getEpisodeNumber(ep, i); const title = getEpisodeTitle(ep, i); const ov = getEpisodeOverview(ep); const poster = getEpisodePoster(ep);
                const thumb = poster ? `<img src="${escapeHTML(poster)}" alt="" loading="lazy">` : seriesPoster ? `<img src="${escapeHTML(seriesPoster)}" alt="" loading="lazy" style="object-fit:cover;filter:blur(6px) brightness(0.5);">` : `<div class="episode-placeholder">▶</div>`;
                return `
                    <article class="episode-card">
                        <div class="episode-thumbnail">${thumb}<span class="episode-number-badge">E${n}</span></div>
                        <div class="episode-info"><h4>${n}. ${escapeHTML(title)}</h4>${ov ? `<p>${escapeHTML(ov)}</p>` : ""}</div>
                        <button class="episode-play-button" data-episode="${n}" type="button">▶ Regarder</button>
                    </article>`;
            }).join("")}
        </div>`;
    container.querySelectorAll("[data-episode]").forEach(btn => btn.addEventListener("click", () => playEpisode(seasonNumber, Number(btn.dataset.episode))));
}

function showSeasonError(msg) { const c = document.getElementById("seasonEpisodes"); if (c) c.innerHTML = `<p class="error-message">${escapeHTML(msg)}</p>`; }

function renderDetail(sheet) {
    if (!DOM.detailContent) return;
    const title = getMediaTitle(sheet); const poster = getMediaPoster(sheet); const backdrop = getMediaBackdrop(sheet); const year = getMediaYear(sheet);
    const isSeries = getMediaType(sheet) === "tv"; const overview = sheet?.overview || sheet?.synopsis || sheet?.description || "Aucun synopsis.";
    const cats = Array.isArray(sheet?.categories) ? sheet.categories : []; const runtime = formatDuration(sheet?.runtime); const sc = getSeasonCount(sheet);
    DOM.detailContent.innerHTML = `
        <div class="detail-backdrop" ${backdrop ? `style="background-image:url('${escapeHTML(backdrop)}')"` : ""}></div>
        <div class="detail-layout">
            <div class="detail-poster">${poster ? `<img src="${escapeHTML(poster)}" alt="${escapeHTML(title)}">` : `<div class="poster-placeholder">R</div>`}</div>
            <div class="detail-information">
                <h1>${escapeHTML(title)}</h1>
                <div class="detail-meta">${year ? `<span>${escapeHTML(year)}</span>` : ""}<span>${isSeries ? "Série / Anime" : "Film"}</span>${runtime ? `<span>${escapeHTML(runtime)}</span>` : ""}${isSeries && sc ? `<span>${sc} saisons</span>` : ""}</div>
                ${cats.length ? `<div class="detail-categories">${cats.map(c => `<span>${escapeHTML(typeof c === "string" ? c : c?.name || c?.title || "")}</span>`).join("")}</div>` : ""}
                <h3>Synopsis</h3>
                <p class="detail-overview">${escapeHTML(overview)}</p>
                ${isSeries ? `<div id="seasonSelector"><p>Préparation...</p></div>` : `<button id="moviePlayButton" type="button">▶ Regarder le film</button>`}
            </div>
        </div>`;
    if (!isSeries) document.getElementById("moviePlayButton")?.addEventListener("click", () => playMovie(sheet));
}

/* =========================================================
   PLAYER (vidéo HTML natif)
========================================================= */
function initializePlayer() {
    if (STATE.player) return STATE.player;
    if (!DOM.video) return null;

    const v = DOM.video;
    const handlers = {};

    const ui = window.RaykoUI ? RaykoUI.attach(v) : null;

    STATE.player = {
        el() { return v; },
        play() { return v.play(); },
        pause() { v.pause(); },
        paused() { return v.paused; },
        playing() { return !v.paused; },
        currentTime(val) { if (val === undefined) return v.currentTime; v.currentTime = val; },
        duration() { return v.duration || 0; },
        readyState() { return v.readyState >= 1 ? 1 : 0; },
        volume(val) { if (val === undefined) return v.volume; v.volume = val; },
        muted(val) { if (val === undefined) return v.muted; v.muted = val; },
        setTitle(t) { if (ui && ui._ry) ui._ry.setTitle(t); },
        src(obj) {
            const s = obj && obj.src ? obj.src : obj;
            const t = obj && obj.type ? obj.type : "";
            v.src = s;
            if (t) {
                const old = v.querySelector("source");
                if (old) old.remove();
                const se = document.createElement("source");
                se.src = s; se.type = t;
                v.appendChild(se);
            }
            v.load();
        },
        reset() {
            try { v.pause(); } catch (_) {}
            v.removeAttribute("src");
            v.querySelectorAll("source").forEach(x => x.remove());
            v.load();
        },
        on(type, fn) { (handlers[type] = handlers[type] || []).push(fn); v.addEventListener(type, fn); },
        once(type, fn) {
            const onceFn = (d) => { this.off(type, onceFn); fn(d); };
            this.on(type, onceFn);
        },
        off(type, fn) {
            if (!handlers[type]) return;
            handlers[type] = handlers[type].filter(f => f !== fn);
            v.removeEventListener(type, fn);
        },
        showNext() {},
        requestFullscreen() { return (ui || v).requestFullscreen?.(); },
        exitFullscreen() { return document.exitFullscreen?.(); },
        isFullscreen() { return !!document.fullscreenElement; },
        toggleFullscreen() {
            if (!document.fullscreenElement) (ui || v).requestFullscreen?.();
            else document.exitFullscreen?.();
        }
    };

    STATE.player.on("pause", () => {
        if (resumePauseTimer) clearTimeout(resumePauseTimer);
        resumePauseTimer = setTimeout(() => {
            STATE.activeResumeKey = null;
            const entries = getResumeEntries();
            const ent = entries.find(e => e.status === "active");
            if (ent) { ent.status = null; saveResumeEntries(entries); renderResumeGrid(); }
        }, 30000);
    });
    STATE.player.on("play", () => {
        if (resumePauseTimer) { clearTimeout(resumePauseTimer); resumePauseTimer = null; }
    });

    return STATE.player;
}

function getSubtitles(response) {
    const data = getData(response) || {};
    const lists = [data.subtitles, data.captions, data.tracks, data.items && data.items.subtitles, data.items && data.items.tracks];
    const out = [];
    lists.filter(Array.isArray).flat().forEach(x => {
        const u = typeof x === "string" ? x : x && (x.url || x.file || x.src);
        if (u && /^https:\/\//i.test(u)) out.push({ url: u, label: (x && (x.label || x.name || x.lang || x.language)) || "Sous-titres", lang: (x && (x.lang || x.language)) || "" });
    });
    return out;
}

function applySubtitles(response) {
    const ui = DOM.video && DOM.video._ryRoot;
    if (!ui || !ui._ry) return;
    ui._ry.resetSubs();
    const subs = getSubtitles(response);
    if (subs.length) ui._ry.setSubtitles(subs);
}

function sourceLabel(src, i) {
    const raw = typeof src === "string" ? "" : (src.name || src.label || src.lang || "");
    const label = String(raw).replace(/^\s*pulse\s*\|\s*/i, "").trim();
    return label || `Version ${i + 1}`;
}

function parseQuality(label) {
    const l = String(label || "").toLowerCase();
    if (l.includes("1080") || l.includes("fhd") || l.includes("full hd")) return "1080p";
    if (l.includes("720") || l.includes("hd")) return "720p";
    if (l.includes("480") || l.includes("sd")) return "480p";
    if (l.includes("360")) return "360p";
    return "auto";
}

function collectSources(list) {
    const arr = Array.isArray(list) ? list : [];
    const seen = new Set(), out = [];
    arr.forEach(i => {
        const u = typeof i === "string" ? i : i?.stream_url || i?.url;
        if (!u || !isAuthorizedMediaUrl(u) || seen.has(u)) return;
        seen.add(u); 
        const label = sourceLabel(i, out.length);
        out.push({ url: u, label, quality: parseQuality(label) });
    });
    // Sort by quality: 1080p > 720p > 480p > 360p > auto
    const qualityOrder = { "1080p": 4, "720p": 3, "480p": 2, "360p": 1, "auto": 0 };
    out.sort((a, b) => (qualityOrder[b.quality] || 0) - (qualityOrder[a.quality] || 0));
    return out;
}

function updateLanguageMenu(sources, currentUrl) {
    if (sources) STATE.sources = sources;
    if (currentUrl) STATE.currentSourceUrl = currentUrl;
    const ui = DOM.video && DOM.video._ryRoot;
    if (!ui || !ui._ry) return;
    const hls = STATE.hls;
    const langItems = [];
    const qualItems = [];
    const versions = STATE.sources || [];
    const audios = hls && Array.isArray(hls.audioTracks) ? hls.audioTracks : [];
    
    // Group by quality
    const qualityGroups = {};
    versions.forEach(s => {
        const q = s.quality || "auto";
        if (!qualityGroups[q]) qualityGroups[q] = [];
        qualityGroups[q].push(s);
    });
    
    // Quality selector (1080p VIP only)
    const qualityOrder = ["1080p", "720p", "480p", "360p", "auto"];
    const availableQualities = qualityOrder.filter(q => qualityGroups[q] && qualityGroups[q].length > 0);
    
    if (availableQualities.length > 1) {
        const currentQuality = STATE.currentQuality || "auto";
        availableQualities.forEach(q => {
            const isVip = authUser && (authUser.role === "vip" || authUser.role === "admin" || authUser.paid);
            const locked = q === "1080p" && !isVip;
            qualItems.push({
                label: `${q}${locked ? " 🔒 VIP" : ""}`,
                active: q === currentQuality,
                disabled: locked,
                onSelect: () => {
                    if (locked) {
                        ensureLiveAccess(); // Shows payment modal
                        return;
                    }
                    const source = qualityGroups[q]?.[0];
                    if (source) {
                        const v = DOM.video; const t = v.currentTime || 0; const wasPlaying = !v.paused;
                        STATE.currentQuality = q;
                        STATE.currentSourceUrl = source.url;
                        setPlayerSource(source.url, { resumeAt: t, keepSources: true, autoplay: wasPlaying });
                        updateLanguageMenu();
                    }
                }
            });
        });
    }
    
    // Version sources (individual streams)
    if (versions.length > 1) versions.forEach(s => langItems.push({
        label: audios.length > 1 ? `Version : ${s.label}` : s.label,
        active: s.url === STATE.currentSourceUrl,
        onSelect: () => {
            const v = DOM.video; const t = v.currentTime || 0; const wasPlaying = !v.paused;
            STATE.currentSourceUrl = s.url;
            setPlayerSource(s.url, { resumeAt: t, keepSources: true, autoplay: wasPlaying });
            updateLanguageMenu();
        }
    }));
    if (audios.length > 1) audios.forEach((a, i) => langItems.push({
        label: (versions.length > 1 ? "Audio : " : "") + (a.name || (a.lang || "").toUpperCase() || `Piste ${i + 1}`),
        active: hls.audioTrack === i,
        onSelect: () => { hls.audioTrack = i; updateLanguageMenu(); }
    }));
    
    ui._ry.setLanguages({ langs: langItems, quals: qualItems });
}

function setPlayerSource(url, opts = {}) {
    const player = initializePlayer();
    if (!player) return;
    const resumeAt = opts.resumeAt || 0;
    const autoplay = opts.autoplay !== false;
    if (!opts.keepSources) { STATE.sources = []; STATE.currentSourceUrl = url; try { DOM.video._ryRoot?._ry?.setLanguages([]); } catch (_) {} }
    try { DOM.video._ryRoot?._ry?.resetSubs(); if (!opts.keepSources) DOM.video._ryRoot?._ry?.setNext(null); } catch (_) {}
    if (!isAuthorizedMediaUrl(url)) { if (DOM.playerMessage) DOM.playerMessage.textContent = "Source non autorisée."; return; }

    if (STATE.hls) { try { STATE.hls.destroy(); } catch(_) {} STATE.hls = null; }

    const isHLS = /\.m3u8($|\?)/i.test(url);
    if (isHLS && window.Hls && Hls.isSupported()) {
        const hls = new Hls({ subtitleDisplay: false });
        STATE.hls = hls;
        DOM.video._ryRoot?._ry?.setSubtitleHook((tr, idx) => {
            if (STATE.hls !== hls) return;
            if (!tr) { hls.subtitleTrack = -1; return; }
            const list = hls.subtitleTracks || [];
            let i = list.findIndex(x => (x.name && x.name === tr.label) || (x.lang && x.lang === tr.language && x.name === tr.label));
            if (i < 0) i = idx;
            hls.subtitleTrack = i;
        });
        const refreshLangs = () => updateLanguageMenu();
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, refreshLangs);
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, refreshLangs);
        hls.on(Hls.Events.MANIFEST_PARSED, refreshLangs);
        hls.loadSource(url);
        hls.attachMedia(DOM.video);
        hls.on(Hls.Events.MANIFEST_PARSED, function() {
            if (resumeAt) DOM.video.currentTime = resumeAt;
            if (autoplay) player.play().catch(() => {});
        });
    } else {
        player.src({ src: url, type: isHLS ? "application/x-mpegURL" : "video/mp4" });
        if (resumeAt) DOM.video.addEventListener("loadedmetadata", () => { DOM.video.currentTime = resumeAt; }, { once: true });
        if (autoplay) player.play().catch(() => { if (DOM.playerMessage) DOM.playerMessage.textContent = "Clique sur Lecture."; });
    }
    if (DOM.playerMessage) DOM.playerMessage.textContent = "";
}

function isAuthorizedMediaUrl(url) {
    try { const u = new URL(url); return u.protocol === "https:" && CONFIG.AUTHORIZED_MEDIA_HOSTS.includes(u.hostname); } catch { return false; }
}

function getStreamUrl(response) {
    const data = getData(response);
    const sources = [...(Array.isArray(data?.sources) ? data.sources : []), ...(Array.isArray(data?.items?.sources) ? data.items.sources : []), ...(Array.isArray(data?.items) ? data.items : [])];
    const src = sources.find(i => { const u = typeof i === "string" ? i : i?.stream_url || i?.url; return u && isAuthorizedMediaUrl(u); });
    if (src) return typeof src === "string" ? src : src.stream_url || src.url;
    const direct = data?.stream_url || data?.url || data?.items?.stream_url || data?.items?.url;
    return direct && isAuthorizedMediaUrl(direct) ? direct : "";
}

function openPlayer(title) {
    showElement(DOM.playerSection);
    if (DOM.playerTitle) DOM.playerTitle.textContent = title;
    if (DOM.playerMessage) DOM.playerMessage.textContent = "Préparation...";
    const player = initializePlayer();
    if (player && player.setTitle) player.setTitle(title);
    ensureDownloadPanel();
    DOM.playerSection?.scrollIntoView({ behavior: "smooth", block: "start" });
    startResumeTick();
}

/* =========================================================
   TÉLÉCHARGEMENTS
========================================================= */
function ensureDownloadPanel() {
    if (document.getElementById("downloadPanel")) return;
    const panel = document.createElement("section");
    panel.id = "downloadPanel"; panel.className = "download-panel";
    panel.innerHTML = `
        <div class="download-actions">
            <button type="button" id="downloadCurrentButton" class="download-button">⬇ Télécharger cet épisode</button>
            <button type="button" id="downloadRangeToggle" class="download-button secondary">▤ Plusieurs épisodes</button>
        </div>
        <div id="downloadRangeBox" class="download-range-box" hidden>
            <div class="download-range-fields">
                <label>Début<input id="downloadStartEpisode" type="number" min="1" value="1"></label>
                <label>Fin<input id="downloadEndEpisode" type="number" min="1" value="12"></label>
            </div>
            <button type="button" id="downloadRangeStart" class="download-button">▶ Commencer</button>
        </div>
        <div id="downloadProgressBox" class="download-progress-box" hidden>
            <div class="download-progress-heading"><strong id="downloadProgressTitle">Préparation...</strong><span id="downloadProgressPercent">0 %</span></div>
            <div class="download-progress-track"><div id="downloadProgressFill" class="download-progress-fill"></div></div>
            <p id="downloadProgressMessage" aria-live="polite">En attente</p>
            <div class="download-progress-buttons"><button type="button" id="downloadCancelButton" class="download-cancel-button">Annuler</button></div>
        </div>`;
    const nav = document.getElementById("episodeNavigation");
    if (nav) nav.insertAdjacentElement("afterend", panel); else DOM.playerSection?.appendChild(panel);

    document.getElementById("downloadCurrentButton")?.addEventListener("click", () => downloadEpisodes([{ season: STATE.currentSeason, episode: STATE.currentEpisode }]));
    document.getElementById("downloadRangeToggle")?.addEventListener("click", () => {
        const box = document.getElementById("downloadRangeBox"); box.hidden = !box.hidden;
        const nums = STATE.currentEpisodes.map((i, idx) => getEpisodeNumber(i, idx)).sort((a, b) => a - b);
        if (nums.length) { document.getElementById("downloadStartEpisode").value = nums[0]; document.getElementById("downloadEndEpisode").value = nums[nums.length - 1]; }
    });
    document.getElementById("downloadRangeStart")?.addEventListener("click", () => {
        const s = Number(document.getElementById("downloadStartEpisode").value); const e = Number(document.getElementById("downloadEndEpisode").value);
        const avail = STATE.currentEpisodes.map((i, idx) => getEpisodeNumber(i, idx)).sort((a, b) => a - b);
        if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e < s) { alert("Numéros invalides."); return; }
        const sel = avail.filter(n => n >= s && n <= e); if (!sel.length) { alert("Aucun épisode."); return; }
        downloadEpisodes(sel.map(ep => ({ season: STATE.currentSeason, episode: ep })));
    });
    document.getElementById("downloadCancelButton")?.addEventListener("click", () => {
        STATE.downloadCancelled = true;
        if (STATE.downloadJob) fetch(`/api/download/${encodeURIComponent(STATE.downloadJob)}`, { method: "DELETE" }).catch(() => {});
        setDownloadProgress(0, "Annulation", "Annulé.");
    });
}

function setDownloadProgress(p, title, msg) {
    const box = document.getElementById("downloadProgressBox"); if (!box) return;
    box.hidden = false; const v = Math.max(0, Math.min(100, Number(p) || 0));
    document.getElementById("downloadProgressFill").style.width = `${v}%`;
    document.getElementById("downloadProgressPercent").textContent = `${Math.round(v)} %`;
    document.getElementById("downloadProgressTitle").textContent = title;
    document.getElementById("downloadProgressMessage").textContent = msg;
}

async function fetchEpisodeStream(season, episode) {
    const id = getCurrentMediaId(); if (!id) throw new Error("Fiche introuvable.");
    const r = await apiRequest(CONFIG.ENDPOINTS.EPISODE(id, season, episode)); const url = getStreamUrl(r);
    if (!url) throw new Error(`Aucune source pour S${season}E${episode}.`); return url;
}

function safeDownloadName(v) {
    return String(v || "rayko-stream").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100) || "rayko-stream";
}

async function downloadOneEpisode(season, episode, index, total) {
    const url = await fetchEpisodeStream(season, episode); if (STATE.downloadCancelled) throw new Error("Annulé.");
    const mediaTitle = safeDownloadName(getMediaTitle(STATE.currentSheet));
    const filename = `${mediaTitle}_S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}.mp4`;
    const r = await fetch("/api/download", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ url, filename }) });
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || `Erreur ${r.status}.`); }
    const { id } = await r.json(); STATE.downloadJob = id;

    let status;
    while (!STATE.downloadCancelled) {
        const sr = await fetch(`/api/download/${encodeURIComponent(id)}/status`, { headers: authHeaders() }); if (!sr.ok) throw new Error("Statut indisponible.");
        status = await sr.json();
        const cur = Number(status.percent) || 0; const global = ((index + cur / 100) / total) * 100;
        setDownloadProgress(global, `Épisode ${index + 1}/${total} — S${season}E${episode}`, status.message || (status.state === "done" ? "Terminé." : "Conversion…"));
        if (status.state === "error") throw new Error(status.error || "Échec.");
        if (status.state === "done") break;
        await new Promise(r => setTimeout(r, 700));
    }
    if (STATE.downloadCancelled) { await fetch(`/api/download/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeaders() }).catch(() => {}); throw new Error("Annulé."); }
    const fr = await fetch(`/api/download/${encodeURIComponent(id)}/file`, { headers: authHeaders() }); if (!fr.ok) throw new Error("Fichier indisponible.");
    const blob = await fr.blob(); const url2 = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url2; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url2), 30000); STATE.downloadJob = null;
}

async function downloadEpisodes(queue) {
    if (STATE.downloadJob) { alert("Téléchargement en cours."); return; }
    STATE.downloadCancelled = false; ensureDownloadPanel(); const total = queue.length;
    try {
        for (let i = 0; i < total; i++) { if (STATE.downloadCancelled) break; await downloadOneEpisode(queue[i].season, queue[i].episode, i, total); }
        if (!STATE.downloadCancelled) setDownloadProgress(100, "Terminé", `${total} épisode(s) téléchargé(s).`);
    } catch (err) { setDownloadProgress(0, "Interrompu", err.message); } finally { STATE.downloadJob = null; }
}

async function playMovie(sheet, options = {}) {
    if (!options.fromRoute) pushUrl(buildWatchUrl(getMediaTitle(sheet)));
    STATE.currentQuality = "auto";
    openPlayer(getMediaTitle(sheet));
    try {
        const urls = Array.isArray(sheet.urls) ? sheet.urls : [];
        const src = urls.find(i => { const u = typeof i === "string" ? i : i?.url; return u && isAuthorizedMediaUrl(u); });
        if (src) {
            const first = typeof src === "string" ? src : src.url;
            setPlayerSource(first); updateLanguageMenu(collectSources(urls), first); return;
        }
        if (DOM.playerMessage) DOM.playerMessage.textContent = "Aucune source.";
    } catch { if (DOM.playerMessage) DOM.playerMessage.textContent = "Erreur."; }
}

async function playEpisode(seasonNumber, episodeNumber, options = {}) {
    const id = getCurrentMediaId(); if (!id || STATE.isLoadingEpisode) return;
    const requestId = ++STATE.episodeRequestId; STATE.isLoadingEpisode = true;
    STATE.currentSeason = seasonNumber; STATE.currentEpisode = episodeNumber;
    STATE.currentQuality = "auto";
    if (!options.fromRoute) pushUrl(buildWatchUrl(getMediaTitle(STATE.currentSheet), seasonNumber, episodeNumber));
    const ep = STATE.currentEpisodes.find((i, idx) => getEpisodeNumber(i, idx) === episodeNumber);
    const epName = ep ? (ep.title || ep.name || ep.episode_title || "") : "";
    openPlayer(`${getMediaTitle(STATE.currentSheet)} — Saison ${seasonNumber}, Épisode ${episodeNumber}${epName ? ` — ${epName}` : ""}`);
    try {
        const r = await apiRequest(CONFIG.ENDPOINTS.EPISODE(id, seasonNumber, episodeNumber));
        if (requestId !== STATE.episodeRequestId) return;
        const url = getStreamUrl(r); if (!url) throw new Error("Aucune source.");
        setPlayerSource(url); applySubtitles(r);
        { const d = getData(r) || {}; updateLanguageMenu(collectSources([...(Array.isArray(d.sources) ? d.sources : []), ...(Array.isArray(d.items?.sources) ? d.items.sources : []), ...(Array.isArray(d.items) ? d.items : [])]), url); }
        renderEpisodeNavigation();
    } catch {
        if (requestId !== STATE.episodeRequestId) return;
        if (DOM.playerMessage) DOM.playerMessage.textContent = "Impossible de récupérer cet épisode.";
    } finally { if (requestId === STATE.episodeRequestId) STATE.isLoadingEpisode = false; }
}

async function navigateEpisode(direction) {
    const seasons = STATE.seasonNumbers; const cs = STATE.currentSeason, ce = STATE.currentEpisode;
    const nums = STATE.currentEpisodes.map((e, i) => getEpisodeNumber(e, i)).sort((a, b) => a - b); const idx = nums.indexOf(ce);
    if (direction > 0) {
        if (idx !== -1 && idx < nums.length - 1) { await playEpisode(cs, nums[idx + 1]); return; }
        const nextS = seasons[seasons.indexOf(cs) + 1];
        if (nextS !== undefined) {
            await loadSeason(nextS); const nn = STATE.currentEpisodes.map((e, i) => getEpisodeNumber(e, i)).sort((a, b) => a - b);
            if (nn.length) await playEpisode(nextS, nn[0]);
        }
    } else {
        if (idx > 0) { await playEpisode(cs, nums[idx - 1]); return; }
        const prevS = seasons[seasons.indexOf(cs) - 1];
        if (prevS !== undefined) {
            await loadSeason(prevS); const pn = STATE.currentEpisodes.map((e, i) => getEpisodeNumber(e, i)).sort((a, b) => a - b);
            if (pn.length) await playEpisode(prevS, pn[pn.length - 1]);
        }
    }
}

function getNextEpisodeInfo() {
    const seasons = STATE.seasonNumbers || [], cs = STATE.currentSeason, ce = STATE.currentEpisode;
    const nums = (STATE.currentEpisodes || []).map((e, i) => getEpisodeNumber(e, i)).sort((a, b) => a - b);
    const idx = nums.indexOf(ce);
    if (idx !== -1 && idx < nums.length - 1) return { s: cs, e: nums[idx + 1] };
    const nextS = seasons[seasons.indexOf(cs) + 1];
    if (nextS !== undefined) return { s: nextS, e: 1 };
    return null;
}

function updatePlayerNextButton() {
    const ui = DOM.video && DOM.video._ryRoot;
    if (!ui || !ui._ry) return;
    const n = getNextEpisodeInfo();
    ui._ry.setNext(n ? `Épisode suivant · S${n.s} E${n.e}` : null, () => navigateEpisode(1));
}

function renderEpisodeNavigation() {
    let nav = document.getElementById("episodeNavigation");
    if (!nav) { nav = document.createElement("div"); nav.id = "episodeNavigation"; nav.className = "episode-navigation"; DOM.playerSection?.appendChild(nav); }
    nav.innerHTML = `
        <button id="previousEpisodeButton" type="button">◀ Précédent</button>
        <span>Saison ${STATE.currentSeason} · Épisode ${STATE.currentEpisode}</span>
        <button id="nextEpisodeButton" type="button">Suivant ▶</button>`;
    document.getElementById("previousEpisodeButton")?.addEventListener("click", () => navigateEpisode(-1));
    document.getElementById("nextEpisodeButton")?.addEventListener("click", () => navigateEpisode(1));
    updatePlayerNextButton();
    ensureDownloadPanel();
}

/* =========================================================
   AUTH UI — COMPTE UTILISATEUR
========================================================= */

const AUTH_TOKEN_KEY = "rayko-stream:auth-token";

function getStoredToken() {
    try { 
        const token = localStorage.getItem(AUTH_TOKEN_KEY);
        console.log("[Auth] getStoredToken:", token ? "found" : "none");
        return token; 
    } catch { return null; }
}

function setStoredToken(token) {
    try { 
        localStorage.setItem(AUTH_TOKEN_KEY, token);
        console.log("[Auth] setStoredToken: ok");
    } catch { }
}

function clearStoredToken() {
    try { 
        localStorage.removeItem(AUTH_TOKEN_KEY);
        console.log("[Auth] clearStoredToken: ok");
    } catch { }
}

let authToken = getStoredToken();
console.log("[Auth] Initial authToken:", authToken ? "loaded" : "none");
let authUser = null;

function authHeaders() {
    return authToken ? { "Authorization": `Bearer ${authToken}` } : {};
}

function injectAuthUI() {
    const headerRight = document.querySelector(".header-right");
    if (!headerRight) return;
    if (document.getElementById("accountButton")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "accountButton";
    btn.className = "account-button";
    btn.innerHTML = `<span class="account-avatar">👤</span><span class="account-label">Connexion</span>`;
    btn.style.cssText = "display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border:1px solid var(--border,rgba(192,132,252,.14));border-radius:20px;background:rgba(168,85,247,.05);color:var(--text-soft,#c4bbd0);font-size:13px;font-weight:600;cursor:pointer;transition:all .2s ease;font-family:inherit;";
    headerRight.appendChild(btn);
}

function updateAccountButton() {
    const btn = document.getElementById("accountButton");
    if (!btn) return;

    if (!authUser) {
        btn.innerHTML = `<span class="account-avatar">👤</span><span class="account-label">Connexion</span>`;
        btn.style.background = "rgba(168,85,247,.05)";
        btn.style.color = "var(--text-soft,#c4bbd0)";
        return;
    }

    const isVip = authUser.role === "vip" || authUser.role === "admin" || authUser.paid;
    const isAdmin = authUser.role === "admin";

    let badge = "";
    if (isAdmin) badge = `<span class="account-badge admin">ADMIN</span>`;
    else if (isVip) badge = `<span class="account-badge vip">VIP</span>`;

    btn.innerHTML = `
        <span class="account-avatar">${escapeHTML(authUser.username[0].toUpperCase())}</span>
        <span class="account-label">${escapeHTML(authUser.username)}</span>
        ${badge}
    `;
    btn.style.background = isVip ? "rgba(168,85,247,.18)" : "rgba(168,85,247,.05)";
    btn.style.borderColor = isVip ? "rgba(168,85,247,.45)" : "rgba(192,132,252,.14)";
    btn.style.color = "#fff";
}

async function refreshAuth() {
    console.log("[Auth] refreshAuth called, token:", authToken ? "present" : "none");
    try {
        const res = await fetch("/api/auth/me", { headers: authHeaders() });
        console.log("[Auth] /api/auth/me response:", res.status);
        const data = await res.json();
        console.log("[Auth] /api/auth/me data:", data);
        if (data.authenticated) {
            authUser = { username: data.username, role: data.role, paid: data.paid };
        } else {
            authUser = null;
            authToken = null;
            clearStoredToken();
        }
    } catch (err) {
        console.error("[Auth] refreshAuth error:", err);
        authUser = null;
        authToken = null;
        clearStoredToken();
    }
    updateAccountButton();
    return authUser;
}

function showAuthModal() {
    if (document.getElementById("authModal")) return;

    const modal = document.createElement("div");
    modal.id = "authModal";
    modal.className = "modal-overlay";
    modal.innerHTML = `
        <div class="modal auth-modal">
            <div class="auth-tabs">
                <button type="button" class="auth-tab active" data-tab="login">Connexion</button>
                <button type="button" class="auth-tab" data-tab="register">Inscription</button>
            </div>
            <div class="auth-panels">
                <div class="auth-panel active" id="panel-login">
                    <form id="loginForm">
                        <div class="form-group"><label>Nom d'utilisateur</label><input type="text" name="username" required minlength="3" maxlength="20" pattern="[a-zA-Z0-9_]+"></div>
                        <div class="form-group"><label>Mot de passe</label><input type="password" name="password" required minlength="4"></div>
                        <button type="submit" class="auth-submit">Se connecter</button>
                    </form>
                    <p class="auth-error" id="loginError"></p>
                </div>
                <div class="auth-panel" id="panel-register">
                    <form id="registerForm">
                        <div class="form-group"><label>Nom d'utilisateur</label><input type="text" name="username" required minlength="3" maxlength="20" pattern="[a-zA-Z0-9_]+"></div>
                        <div class="form-group"><label>Mot de passe</label><input type="password" name="password" required minlength="4"></div>
                        <button type="submit" class="auth-submit">S'inscrire</button>
                    </form>
                    <p class="auth-error" id="registerError"></p>
                </div>
            </div>
            <button type="button" class="modal-close" id="closeAuthModal">✕</button>
        </div>`;

    document.body.appendChild(modal);

    modal.querySelectorAll(".auth-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            modal.querySelectorAll(".auth-tab").forEach(t => t.classList.remove("active"));
            modal.querySelectorAll(".auth-panel").forEach(p => p.classList.remove("active"));
            tab.classList.add("active");
            modal.querySelector(`#panel-${tab.dataset.tab}`).classList.add("active");
        });
    });

    modal.querySelector("#loginForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.target;
        const data = new FormData(form);
        const errEl = modal.querySelector("#loginError");
        errEl.textContent = "";
        try {
            const res = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: data.get("username"), password: data.get("password") })
            });
            const json = await res.json();
            console.log("[Auth] login response:", res.status, json);
            if (!res.ok) throw new Error(json.error || "Erreur");
            authToken = json.token;
            console.log("[Auth] token received:", authToken ? "yes" : "no");
            setStoredToken(authToken);
            await refreshAuth();
            closeAuthModal();
            loadResumeFromServer();
        } catch (err) {
            errEl.textContent = err.message;
        }
    });

    modal.querySelector("#registerForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.target;
        const data = new FormData(form);
        const errEl = modal.querySelector("#registerError");
        errEl.textContent = "";
        try {
            const res = await fetch("/api/auth/register", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: data.get("username"), password: data.get("password") })
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || "Erreur");
            authToken = json.token;
            setStoredToken(authToken);
            await refreshAuth();
            closeAuthModal();
            loadResumeFromServer();
        } catch (err) {
            errEl.textContent = err.message;
        }
    });

    modal.querySelector("#closeAuthModal").addEventListener("click", closeAuthModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeAuthModal(); });
}

function closeAuthModal() {
    const modal = document.getElementById("authModal");
    if (modal) modal.remove();
}

function showAccountMenu() {
    if (!authUser && authToken) {
        // Token exists but user not loaded yet - try to refresh
        const btn = document.getElementById("accountButton");
        if (btn) btn.innerHTML = `<span class="account-avatar">⏳</span><span class="account-label">Chargement...</span>`;
        refreshAuth().then(user => {
            if (user) showAccountMenu();
            else if (btn) updateAccountButton();
        });
        return;
    }
    if (!authUser) { showAuthModal(); return; }

    if (document.getElementById("accountMenu")) return;

    const btn = document.getElementById("accountButton");
    const menu = document.createElement("div");
    menu.id = "accountMenu";
    menu.className = "account-menu";
    menu.innerHTML = `
        <div class="account-header">
            <span class="account-avatar-large">${escapeHTML(authUser.username[0].toUpperCase())}</span>
            <div>
                <strong>${escapeHTML(authUser.username)}</strong>
                <span class="account-role ${authUser.role === 'admin' ? 'admin' : (authUser.paid || authUser.role === 'vip' ? 'vip' : 'member')}">${authUser.role === 'admin' ? 'Administrateur' : (authUser.paid || authUser.role === 'vip' ? 'VIP' : 'Membre')}</span>
            </div>
        </div>
        <hr>
        <button type="button" class="account-menu-btn" id="menuResume">📖 Reprise de lecture</button>
        ${authUser.role === "admin" ? `<button type="button" class="account-menu-btn" id="menuAdmin">⚙️ Panneau Admin</button>` : ""}
        <button type="button" class="account-menu-btn danger" id="menuLogout">🚪 Déconnexion</button>
    `;

    const rect = btn.getBoundingClientRect();
    menu.style.cssText = `position:fixed;top:${rect.bottom + 8}px;right:${window.innerWidth - rect.right}px;min-width:220px;background:var(--card,#1a1826);border:1px solid var(--border,rgba(192,132,252,.14));border-radius:12px;padding:8px;z-index:1000;box-shadow:0 8px 32px rgba(0,0,0,.4);font-family:inherit;`;
    document.body.appendChild(menu);

    menu.querySelector("#menuLogout").addEventListener("click", async () => {
        await fetch("/api/auth/logout", { method: "POST", headers: authHeaders() });
        authUser = null; authToken = null; clearStoredToken();
        updateAccountButton();
        menu.remove();
    });

    menu.querySelector("#menuResume")?.addEventListener("click", () => {
        menu.remove();
        document.getElementById("resumeGrid")?.scrollIntoView({ behavior: "smooth" });
    });

    menu.querySelector("#menuAdmin")?.addEventListener("click", () => {
        menu.remove();
        showAdminPanel();
    });

    document.addEventListener("click", function onClickOutside(e) {
        if (!menu.contains(e.target) && e.target !== btn) {
            menu.remove();
            document.removeEventListener("click", onClickOutside);
        }
    });
}

function ensureLiveAccess() {
    if (!authUser) {
        showAuthModal();
        return false;
    }
    const isVip = authUser.role === "vip" || authUser.role === "admin" || authUser.paid;
    if (!isVip) {
        showPaymentModal();
        return false;
    }
    return true;
}

function showPaymentModal() {
    if (document.getElementById("paymentModal")) return;

    const modal = document.createElement("div");
    modal.id = "paymentModal";
    modal.className = "modal-overlay";
    modal.innerHTML = `
        <div class="modal payment-modal">
            <h3>🔒 Accès VIP Requis</h3>
            <p>Les chaînes en direct sont réservées aux membres VIP (2€ à vie).</p>
            <button type="button" class="payment-btn" id="paypalBtn">💳 Payer 2€ via PayPal</button>
            <p class="payment-note">Après paiement, cliquez sur <strong>"J'ai payé"</strong> pour notifier l'admin.</p>
            <button type="button" class="payment-btn secondary" id="paidBtn">✅ J'ai payé</button>
            <p class="payment-status" id="paymentStatus"></p>
            <button type="button" class="modal-close" id="closePaymentModal">✕</button>
        </div>`;

    document.body.appendChild(modal);

    modal.querySelector("#paypalBtn").addEventListener("click", () => {
        window.open("https://paypal.me/itzrvyko/2EUR", "_blank");
    });

    modal.querySelector("#paidBtn").addEventListener("click", async () => {
        const statusEl = modal.querySelector("#paymentStatus");
        statusEl.textContent = "Notification envoyée à l'admin...";
        statusEl.style.color = "var(--purple-light)";
        try {
            const res = await fetch("/api/payment/notify", { method: "POST", headers: authHeaders() });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || "Erreur");
            statusEl.textContent = "✅ Paiement signalé ! Un admin va valider sous peu.";
            statusEl.style.color = "var(--success,#22c55e)";
        } catch (err) {
            statusEl.textContent = "❌ " + err.message;
            statusEl.style.color = "var(--destructive,#ef4444)";
        }
    });

    modal.querySelector("#closePaymentModal").addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });
}

async function loadResumeFromServer() {
    if (!authUser) return;
    try {
        const res = await fetch("/api/resume", { headers: authHeaders() });
        const data = await res.json();
        if (data.entries?.length) {
            const entries = data.entries.map(e => ({ ...e, key: e.key || `tv:${e.mediaId}` }));
            const current = getResumeEntries();
            const merged = [...entries, ...current].filter((e, i, a) => a.findIndex(x => x.key === e.key) === i);
            saveResumeEntries(merged);
            renderResumeGrid();
        }
    } catch (e) { console.warn("[Resume] Load failed:", e); }
}

function showAdminPanel() {
    if (document.getElementById("adminModal")) return;

    const modal = document.createElement("div");
    modal.id = "adminModal";
    modal.className = "modal-overlay";
    modal.innerHTML = `
        <div class="modal admin-modal" style="max-width:600px;">
            <h3>⚙️ Panneau Admin</h3>
            <div id="adminUsers" class="admin-users">Chargement...</div>
            <button type="button" class="modal-close" id="closeAdminModal">✕</button>
        </div>`;

    document.body.appendChild(modal);

    loadAdminUsers();

    modal.querySelector("#closeAdminModal").addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });
}

async function loadAdminUsers() {
    const container = document.getElementById("adminUsers");
    if (!container) return;
    try {
        const res = await fetch("/api/admin/users", { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Erreur");
        container.innerHTML = `
            <table class="admin-table">
                <thead><tr><th>Utilisateur</th><th>Rôle</th><th>Inscrit le</th><th>Action</th></tr></thead>
                <tbody>
                    ${data.users.map(u => `
                        <tr>
                            <td>${escapeHTML(u.username)}</td>
                            <td>${escapeHTML(u.role)}</td>
                            <td>${new Date(u.createdAt).toLocaleDateString("fr-FR")}</td>
                            <td>
                                <select class="role-select" data-user="${escapeHTML(u.username)}">
                                    <option value="member" ${u.role === "member" ? "selected" : ""}>Membre</option>
                                    <option value="vip" ${u.role === "vip" ? "selected" : ""}>VIP</option>
                                    <option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option>
                                </select>
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        `;
        container.querySelectorAll(".role-select").forEach(sel => {
            sel.addEventListener("change", async () => {
                const username = sel.dataset.user;
                const role = sel.value;
                try {
                    const res = await fetch("/api/admin/role", {
                        method: "POST",
                        headers: { "Content-Type": "application/json", ...authHeaders() },
                        body: JSON.stringify({ username, role })
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json.error || "Erreur");
                    loadAdminUsers();
                } catch (err) {
                    sel.value = role === "member" ? "vip" : "member";
                    alert("Erreur: " + err.message);
                }
            });
        });
    } catch (err) {
        container.innerHTML = `<p class="error-message">Erreur: ${err.message}</p>`;
    }
}

// Override account button click
document.addEventListener("click", (e) => {
    if (e.target.closest("#accountButton")) {
        showAccountMenu();
    }
});

// Override live channel click to check VIP
const originalPlayLiveChannel = window.playLiveChannel;
window.playLiveChannel = async function(channelRoute, channelName) {
    if (!ensureLiveAccess()) return;
    return originalPlayLiveChannel(channelRoute, channelName);
};
function setupKeyboardControls() {
    document.addEventListener("keydown", ev => {
        const t = ev.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
        const p = STATE.player; if (!p || !DOM.playerSection || DOM.playerSection.hidden) return;
        if (t && t.closest && t.closest(".ry-player")) return;
        if (ev.key.toLowerCase() === "f") { ev.preventDefault(); p.isFullscreen ? (p.isFullscreen() ? p.exitFullscreen() : p.requestFullscreen()) : null; return; }
        if (ev.key === "ArrowRight") { ev.preventDefault(); p.currentTime(Math.min(p.duration() || Infinity, p.currentTime() + CONFIG.SEEK_SECONDS)); return; }
        if (ev.key === "ArrowLeft") { ev.preventDefault(); p.currentTime(Math.max(0, p.currentTime() - CONFIG.SEEK_SECONDS)); return; }
        if (ev.code === "Space") { ev.preventDefault(); p.paused() ? p.play().catch(() => {}) : p.pause(); }
    });
}

function showCatalog() {
    STATE.sheetRequestId++; STATE.seasonLoadId++; STATE.episodeRequestId++; stopResumeTick();
    hideElement(DOM.detailSection); hideElement(DOM.playerSection);
    if (location.pathname !== "/") history.pushState({ rayko: true }, "", "/");
    DOM.mediaGrid?.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function checkAPI() { try { await apiRequest(CONFIG.ENDPOINTS.SEARCH("test")); setApiStatus(true); } catch { setApiStatus(false); } }

async function initializeRaykoStream() {
    // 0. Top 10 (accueil)
    if (document.getElementById("top10Grid")) loadTop10();

    // Auth
    injectAuthUI();
    await refreshAuth();
    if (authUser) loadResumeFromServer();

    // 1. Reprendre
    renderResumeGrid();
    document.getElementById("resumeClearAll")?.addEventListener("click", () => { 
        if(confirm("Effacer tout l'historique de lecture ?")) clearAllResume(); 
    });

    // 2. Explorateur
    initializeExplorer(); 

    // 3. Live TV
    if (document.getElementById("liveGrid")) {
        loadLiveTV();
        document.getElementById("liveSearchInput")?.addEventListener("input", renderLiveGrid);
    }

    // 4. Recherche
    if (DOM.searchForm) {
        DOM.searchForm.addEventListener("submit", ev => { 
            ev.preventDefault(); 
            searchMedia(DOM.searchInput?.value || ""); 
        });
    }

    // 5. Navigation (Menu)
    document.getElementById("homeNav")?.addEventListener("click", ev => {
        const homeSection = document.getElementById("home") || document.querySelector(".hero");
        if (homeSection) {
            ev.preventDefault();
            window.scrollTo({top:0, behavior:'smooth'});
        }
    });
    document.getElementById("catalogNav")?.addEventListener("click", ev => {
        const catalogSection = document.getElementById("catalog");
        if (catalogSection) {
            ev.preventDefault();
            catalogSection.scrollIntoView({ behavior: "smooth" });
        }
    });
    document.getElementById("liveNav")?.addEventListener("click", ev => {
        const liveSection = document.getElementById("live");
        if (liveSection) {
            ev.preventDefault();
            liveSection.scrollIntoView({ behavior: "smooth" });
        }
    });

    DOM.closePlayerButton?.addEventListener("click", closePlayer);
    document.getElementById("backToCatalog")?.addEventListener("click", showCatalog);
    document.getElementById("homeButton")?.addEventListener("click", ev => { ev.preventDefault(); showCatalog(); });

    // 6. Masquer les sections
    if (DOM.detailSection?.hasAttribute("hidden")) hideElement(DOM.detailSection);
    if (DOM.playerSection?.hasAttribute("hidden")) hideElement(DOM.playerSection);

    // 7. Clavier + API
    setupKeyboardControls(); 
    initializeBlurToggle();
    checkAPI();

    // 8. Routing
    window.addEventListener("popstate", async () => { 
        stopResumeTick(); 
        await applyRoute(parseRoute()); 
    });

    const initialRoute = parseRoute(); 
    if (initialRoute.type !== "home") {
        await applyRoute(initialRoute);
    }
}
if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", () => initializeRaykoStream()); } else { initializeRaykoStream(); }