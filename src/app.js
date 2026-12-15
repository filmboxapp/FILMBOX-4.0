import { getCatalog, getSeriesSeasons } from "./data/catalog.js";
import { createContentCard } from "./components/content-card.js";

const $ = (selector, root = document) => root.querySelector(selector);
const appState = {
  items: [],
  sections: [],
  navigation: { view: "home-view", list: "favorites" },
  catalogError: null,
  tmdbMetadataReady: true,
};
let searchIdleTimer = null;
let detailRenderToken = 0;
const keys = { favorites: "filmbox_favorites_v5", history: "filmbox_history_v5" };

function stored(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.warn(`No se pudo leer ${key} desde el almacenamiento local.`, error);
    return [];
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    showToast("No se pudo guardar en este dispositivo.");
    console.error("No se pudo guardar información local.", error);
  }
}

function itemKey(item) {
  return `${item.type}:${item.id}`;
}

function findItem(type, slug) {
  return appState.items.find((item) => item.type === type && item.slug === slug);
}

function showToast(message) {
  let toast = $("#toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    toast.setAttribute("role", "status");
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => toast.classList.remove("visible"), 2800);
}

function syncNavigationSelection() {
  document.querySelectorAll(".nav-button").forEach((button) => {
    const active = button.dataset.view === appState.navigation.view &&
      (appState.navigation.view !== "list-view" || button.dataset.list === appState.navigation.list);
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function clearSearchIdleTimer() {
  window.clearTimeout(searchIdleTimer);
  searchIdleTimer = null;
}

function setView(viewId, { updateHash = true } = {}) {
  if (viewId !== "search-view") {
    clearSearchIdleTimer();
    $("#search-input").blur();
  }
  appState.navigation.view = viewId;
  document.body.classList.toggle("showing-details", viewId === "details-view");
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === viewId));
  syncNavigationSelection();
  if (updateHash && viewId !== "details-view") {
    const route = viewId.replace("-view", "");
    history.replaceState(null, "", route === "home" ? "#/inicio" : `#/${route}`);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showEmpty(container, title, description) {
  container.replaceChildren();
  const state = document.createElement("div");
  state.className = "empty-state";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = description;
  state.append(heading, paragraph);
  container.append(state);
}

function showError(container, error) {
  container.replaceChildren();
  const state = document.createElement("div");
  state.className = "error-state";
  const heading = document.createElement("h2");
  heading.textContent = "No se pudo cargar el catálogo";
  const paragraph = document.createElement("p");
  paragraph.textContent = error instanceof Error ? error.message : "Comprueba la conexión e inténtalo de nuevo.";
  const retry = document.createElement("button");
  retry.className = "secondary-button";
  retry.type = "button";
  retry.textContent = "Reintentar";
  retry.addEventListener("click", loadCatalog);
  state.append(heading, paragraph, retry);
  container.append(state);
}

function renderSkeletons(container) {
  container.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < 6; index += 1) {
    fragment.append($("#skeleton-template").content.firstElementChild.cloneNode(true));
  }
  container.append(fragment);
}

function getGenres(item) {
  return (item.genres ?? []).map((genre) => genre.name);
}

function toggleFavorite(item) {
  const id = itemKey(item);
  const favorites = stored(keys.favorites);
  const next = favorites.includes(id) ? favorites.filter((value) => value !== id) : [id, ...favorites];
  store(keys.favorites, next);
  renderCatalog();
  $("#tmdb-notice").hidden = appState.tmdbMetadataReady;
  if (appState.navigation.view === "details-view") renderDetailsSafely(item);
  if (appState.navigation.view === "list-view") renderList();
}

function addToHistory(item) {
  const id = itemKey(item);
  const historyItems = stored(keys.history).filter((value) => value !== id);
  store(keys.history, [id, ...historyItems].slice(0, 60));
}

function openDetails(item) {
  history.pushState({ detail: true }, "", `#/titulo/${item.type}/${encodeURIComponent(item.slug)}`);
  setView("details-view", { updateHash: false });
  renderDetailsSafely(item);
}

function createCard(item) {
  return createContentCard(item, { onOpen: openDetails });
}

function renderHero() {
  const hero = $("#hero");
  const featured = appState.items[0];
  hero.replaceChildren();
  const content = document.createElement("div");
  content.className = "hero-content";
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "FILMBOX · DESCUBRE ALGO NUEVO";
  const title = document.createElement("h1");
  const description = document.createElement("p");
  const actions = document.createElement("div");
  actions.className = "hero-actions";

  if (featured) {
    title.textContent = featured.title;
    description.textContent = featured.description || "Descubre la información y disponibilidad de este título.";
    if (featured.backdrop_url) hero.style.backgroundImage = `url("${featured.backdrop_url.replaceAll('"', "%22")}")`;
    const details = document.createElement("button");
    details.type = "button";
    details.className = "primary-button";
    details.textContent = "Ver detalles";
    details.addEventListener("click", () => openDetails(featured));
    actions.append(details);
    if (featured.playbackAvailable) {
      const play = document.createElement("button");
      play.type = "button";
      play.className = "secondary-button";
      play.textContent = "Reproducir";
      play.addEventListener("click", () => playItem(featured));
      actions.append(play);
    }
  } else {
    title.textContent = "Tus historias empiezan aquí.";
    description.textContent = "El catálogo está listo para recibir contenido publicado desde la base de datos.";
  }
  content.append(eyebrow, title, description, actions);
  hero.append(content);
}

function sectionItems(section) {
  const items = appState.items;
  switch (section.section_type) {
    case "latest":
      return [...items].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0, 18);
    case "trending":
    case "manual":
      return (section.items ?? []).map((record) => record.movie || record.series).filter(Boolean).map((item) => {
        const type = item.movie_genres ? "movie" : "series";
        const joins = type === "movie" ? item.movie_genres : item.series_genres;
        const sources = type === "movie" ? (item.movie_sources ?? []).filter((source) => source.is_active) : [];
        const hasPublishedEpisode = type === "series" && (item.seasons ?? []).some((season) =>
          (season.episodes ?? []).some((episode) => Boolean(episode.playback_url)),
        );
        return {
          ...item,
          type,
          genres: (joins ?? []).map((join) => join.genres).filter(Boolean),
          sources,
          playbackAvailable: type === "series" ? hasPublishedEpisode : sources.length > 0,
        };
      });
    case "movies":
      return items.filter((item) => item.type === "movie");
    case "series":
      return items.filter((item) => item.type === "series");
    case "genre":
      return items.filter((item) => item.genres.some((genre) => genre.slug === section.filter_value));
    default:
      return [];
  }
}

function renderCatalog() {
  renderHero();
  const container = $("#catalog");
  container.replaceChildren();
  if (!appState.sections.length) {
    showEmpty(container, "Todavía no hay secciones publicadas", "Activa las secciones de inicio desde la base de datos para organizar el catálogo.");
    return;
  }
  appState.sections.forEach((section) => {
    const sectionElement = document.createElement("section");
    sectionElement.className = "catalog-section";
    const heading = document.createElement("div");
    heading.className = "section-heading";
    const title = document.createElement("h2");
    title.textContent = section.title;
    const count = document.createElement("span");
    count.className = "muted";
    const items = sectionItems(section);
    count.textContent = `${items.length}`;
    heading.append(title, count);
    const wrap = document.createElement("div");
    wrap.className = "rail-wrap";
    const rail = document.createElement("div");
    rail.className = "rail";
    rail.setAttribute("aria-label", section.title);
    if (items.length) items.forEach((item) => rail.append(createCard(item)));
    else {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Aún no hay títulos publicados en esta sección.";
      rail.append(empty);
    }
    const previous = document.createElement("button");
    previous.type = "button";
    previous.className = "rail-control previous";
    previous.setAttribute("aria-label", `Desplazar ${section.title} a la izquierda`);
    previous.textContent = "‹";
    previous.addEventListener("click", () => rail.scrollBy({ left: -rail.clientWidth * .8, behavior: "smooth" }));
    const next = document.createElement("button");
    next.type = "button";
    next.className = "rail-control next";
    next.setAttribute("aria-label", `Desplazar ${section.title} a la derecha`);
    next.textContent = "›";
    next.addEventListener("click", () => rail.scrollBy({ left: rail.clientWidth * .8, behavior: "smooth" }));
    wrap.append(previous, rail, next);
    sectionElement.append(heading, wrap);
    container.append(sectionElement);
  });
}

function renderSearch(query = $("#search-input").value) {
  const results = $("#search-results");
  const normalized = query.trim().toLocaleLowerCase("es");
  results.replaceChildren();
  if (!normalized) {
    $("#search-caption").textContent = "Busca en el catálogo publicado.";
    return;
  }
  const matches = appState.items.filter((item) =>
    item.title.toLocaleLowerCase("es").includes(normalized) ||
    (item.description ?? "").toLocaleLowerCase("es").includes(normalized) ||
    getGenres(item).some((genre) => genre.toLocaleLowerCase("es").includes(normalized)),
  );
  $("#search-caption").textContent = `${matches.length} ${matches.length === 1 ? "resultado" : "resultados"}`;
  if (!matches.length) {
    showEmpty(results, "¡Ups! No pudimos encontrar tu contenido", "Prueba con otro título.");
    return;
  }
  matches.forEach((item) => results.append(createCard(item)));
}

function renderList() {
  document.querySelectorAll(".switcher-button").forEach((tab) => {
    const selected = tab.dataset.list === appState.navigation.list;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  const content = $("#list-content");
  const key = appState.navigation.list === "favorites" ? keys.favorites : keys.history;
  const saved = new Set(stored(key));
  const items = appState.items.filter((item) => saved.has(itemKey(item)));
  content.replaceChildren();
  if (!items.length) {
    const description = appState.navigation.list === "favorites"
      ? "Guarda una película o serie con el icono del corazón."
      : "Los títulos que reproduzcas aparecerán aquí.";
    showEmpty(content, appState.navigation.list === "favorites" ? "Tu lista está vacía" : "Aún no hay historial", description);
    return;
  }
  const grid = document.createElement("div");
  grid.className = "card-grid";
  items.forEach((item) => grid.append(createCard(item)));
  content.append(grid);
  if (appState.navigation.list === "history") {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "secondary-button";
    clear.textContent = "Borrar historial";
    clear.addEventListener("click", () => { store(keys.history, []); renderList(); });
    content.append(clear);
  }
}

function makeDetailMeta(item) {
  const score = Number(item.tmdb_rating);
  const parts = [
    item.type === "movie" ? "Película" : "Serie",
    item.release_year ? String(item.release_year) : null,
    Number.isFinite(score) && score > 0 ? `★ ${score.toFixed(1)}/10 TMDB` : null,
    item.type === "movie" && item.quality ? item.quality : null,
    item.type === "movie" && item.duration ? `${item.duration} min` : null,
  ].filter(Boolean);
  const meta = document.createElement("div");
  meta.className = "detail-meta";
  parts.forEach((part) => {
    const value = document.createElement("span");
    value.textContent = String(part);
    meta.append(value);
  });
  return meta;
}

function makeDetailFact(label, value, className = "") {
  const fact = document.createElement("div");
  fact.className = `detail-fact ${className}`.trim();
  const factLabel = document.createElement("span");
  factLabel.className = "detail-fact-label";
  factLabel.textContent = label;
  const factValue = document.createElement("strong");
  factValue.className = "detail-fact-value";
  factValue.textContent = value;
  fact.append(factLabel, factValue);
  return fact;
}

async function renderDetails(item) {
  const container = $("#details-content");
  container.replaceChildren();
  const screen = document.createElement("article");
  screen.className = `detail-screen detail-screen-${item.type}`;
  const hero = document.createElement("header");
  hero.className = "detail-hero";
  const backdropUrl = item.backdrop_url || item.poster_url;
  if (backdropUrl) {
    hero.style.backgroundImage = `url("${backdropUrl.replaceAll('"', "%22")}")`;
    hero.classList.add("has-backdrop");
  }
  const backButton = $("#back-button");
  backButton.setAttribute("aria-label", `Volver desde los detalles de ${item.title}`);

  const heroContent = document.createElement("div");
  heroContent.className = "detail-hero-content";
  const poster = document.createElement("img");
  poster.className = "detail-poster";
  if (item.poster_url) {
    poster.src = item.poster_url;
    poster.addEventListener("error", () => { poster.hidden = true; }, { once: true });
  } else poster.hidden = true;
  poster.alt = `Póster de ${item.title}`;
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow detail-kicker";
  eyebrow.textContent = item.type === "series" ? "SERIE" : "PELÍCULA";
  const title = document.createElement("h1");
  title.textContent = item.title;
  const genres = document.createElement("div");
  genres.className = "genre-list detail-genres";
  getGenres(item).forEach((name) => {
    const chip = document.createElement("span");
    chip.className = "genre-chip";
    chip.textContent = name;
    genres.append(chip);
  });
  const actions = document.createElement("div");
  actions.className = "detail-actions";
  const play = document.createElement("button");
  play.type = "button";
  play.className = "detail-play-button";
  const playIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  playIcon.setAttribute("viewBox", "0 0 24 24");
  playIcon.setAttribute("aria-hidden", "true");
  const playPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  playPath.setAttribute("d", "M8 5v14l11-7z");
  playIcon.append(playPath);
  play.append(playIcon, document.createTextNode(item.playbackAvailable ? "Reproducir" : "Próximamente"));
  play.disabled = !item.playbackAvailable;
  play.addEventListener("click", () => playItem(item));
  const favorite = document.createElement("button");
  favorite.type = "button";
  favorite.className = "detail-list-button";
  const updateFavoriteLabel = () => {
    const saved = stored(keys.favorites).includes(itemKey(item));
    favorite.replaceChildren();
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", saved ? "M5 12h14M12 5v14" : "M6 3h12a2 2 0 0 1 2 2v17l-8-4-8 4V5a2 2 0 0 1 2-2z");
    icon.append(path);
    favorite.append(icon, document.createTextNode(saved ? "En mi lista" : "Mi lista"));
    favorite.setAttribute("aria-label", saved ? "Quitar de Mi lista" : "Agregar a Mi lista");
    favorite.setAttribute("aria-pressed", String(saved));
  };
  updateFavoriteLabel();
  favorite.addEventListener("click", () => { toggleFavorite(item); updateFavoriteLabel(); });
  actions.append(play, favorite);

  heroContent.append(eyebrow, title, makeDetailMeta(item), genres, actions);
  hero.append(heroContent, poster);
  screen.append(hero);

  const content = document.createElement("div");
  content.className = "detail-content";
  const synopsis = document.createElement("section");
  synopsis.className = "detail-section detail-synopsis";
  const synopsisHeading = document.createElement("h2");
  synopsisHeading.textContent = "Sinopsis";
  const description = document.createElement("p");
  description.textContent = item.description || "No hay sinopsis disponible para este título.";
  synopsis.append(synopsisHeading, description);
  const facts = document.createElement("section");
  facts.className = "detail-facts";
  facts.setAttribute("aria-label", "Información del título");
  if (item.release_year) facts.append(makeDetailFact("Año", String(item.release_year)));
  if (item.type === "movie" && item.duration) facts.append(makeDetailFact("Duración", `${item.duration} min`));
  if (item.type === "movie" && item.quality) facts.append(makeDetailFact("Calidad", item.quality));
  const rating = Number(item.tmdb_rating);
  facts.append(makeDetailFact(
    "Calificación TMDB",
    Number.isFinite(rating) && rating > 0 ? `${rating.toFixed(1)} / 10` : "Aún sin calificación",
    Number.isFinite(rating) && rating > 0 ? "detail-fact-rating" : "",
  ));
  content.append(synopsis, facts);
  screen.append(content);
  container.append(screen);

  if (item.type === "series") {
    const episodes = document.createElement("section");
    episodes.className = "episodes";
    const heading = document.createElement("h2");
    heading.textContent = "Temporadas y episodios";
    episodes.append(heading);
    const loading = document.createElement("p");
    loading.className = "muted";
    loading.textContent = "Cargando temporadas...";
    episodes.append(loading);
    content.append(episodes);
    try {
      const seasons = await getSeriesSeasons(item.id);
      if (container.firstElementChild !== screen) return;
      episodes.replaceChildren(heading);
      if (!seasons.length) {
        showEmpty(episodes, "No hay episodios disponibles", "Los episodios aparecerán aquí cuando se publiquen.");
        return;
      }
      const allEpisodes = seasons.flatMap((season) => season.episodes ?? []);
      const seriesFacts = [
        item.release_year ? makeDetailFact("Estreno", String(item.release_year)) : null,
        makeDetailFact("Temporadas", String(seasons.length)),
        makeDetailFact("Episodios", String(allEpisodes.length)),
      ].filter(Boolean);
      facts.replaceChildren(...seriesFacts);
      const seasonPicker = document.createElement("label");
      seasonPicker.className = "season-picker";
      const seasonLabel = document.createElement("span");
      seasonLabel.textContent = "Seleccionar temporada";
      const seasonSelect = document.createElement("select");
      seasonSelect.setAttribute("aria-label", "Seleccionar temporada");
      seasons.forEach((season, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = season.title || `Temporada ${season.season_number}`;
        seasonSelect.append(option);
      });
      const episodeList = document.createElement("div");
      episodeList.className = "episode-list";
      const renderSeason = (season) => {
        episodeList.replaceChildren();
        if (!season.episodes?.length) {
          const empty = document.createElement("p");
          empty.className = "muted";
          empty.textContent = "Esta temporada aún no tiene episodios publicados.";
          episodeList.append(empty);
          return;
        }
        season.episodes.forEach((episode) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "episode-button";
          button.disabled = !episode.playback_url;
          if (episode.thumbnail_url) {
            const thumbnail = document.createElement("img");
            thumbnail.className = "episode-thumbnail";
            thumbnail.src = episode.thumbnail_url;
            thumbnail.alt = "";
            thumbnail.loading = "lazy";
            thumbnail.addEventListener("error", () => { thumbnail.hidden = true; }, { once: true });
            button.append(thumbnail);
          }
          const number = document.createElement("span");
          number.className = "episode-number";
          number.textContent = String(episode.episode_number).padStart(2, "0");
          const info = document.createElement("span");
          info.className = "episode-info";
          const episodeTitle = document.createElement("strong");
          episodeTitle.textContent = episode.title;
          const episodeDescription = document.createElement("span");
          episodeDescription.textContent = [episode.duration ? `${episode.duration} min` : "", episode.description || ""].filter(Boolean).join(" · ") || "Episodio";
          info.append(episodeTitle, episodeDescription);
          const playMark = document.createElement("span");
          playMark.className = "episode-play-mark";
          playMark.textContent = episode.playback_url ? "▶" : "Próximamente";
          button.append(number, info, playMark);
          button.addEventListener("click", () => playEpisode(item, episode, allEpisodes));
          episodeList.append(button);
        });
      };
      seasonSelect.addEventListener("change", () => renderSeason(seasons[Number(seasonSelect.value)]));
      seasonPicker.append(seasonLabel, seasonSelect);
      episodes.append(seasonPicker, episodeList);
      renderSeason(seasons[0]);
    } catch (error) {
      showError(episodes, error);
    }
  }
}

function renderDetailsSafely(item) {
  const renderToken = ++detailRenderToken;
  renderDetails(item).catch((error) => {
    if (renderToken !== detailRenderToken || appState.navigation.view !== "details-view") return;
    console.error("No se pudieron abrir los detalles del título.", error);
    const container = $("#details-content");
    container.replaceChildren();
    const state = document.createElement("div");
    state.className = "error-state detail-error";
    const heading = document.createElement("h2");
    heading.textContent = "No se pudieron abrir los detalles";
    const paragraph = document.createElement("p");
    paragraph.textContent = error instanceof Error
      ? error.message
      : "Ocurrió un problema al cargar este título. Inténtalo de nuevo.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "detail-list-button";
    retry.textContent = "Intentar de nuevo";
    retry.addEventListener("click", () => renderDetailsSafely(item));
    state.append(heading, paragraph, retry);
    container.append(state);
  });
}

function safeMediaUrl(url) {
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.protocol === "https:" || parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

function showPlayer(title, url, options = {}) {
  const dialog = $("#player-dialog");
  const video = $("#video-player");
  const message = $("#player-message");
  video.pause();
  video.removeAttribute("src");
  video.load();
  message.textContent = "";
  $("#player-title").textContent = title;
  $("#episode-controls").replaceChildren();
  if (!safeMediaUrl(url)) {
    message.textContent = "La fuente no es segura o no tiene un formato de URL válido.";
    if (!dialog.open) dialog.showModal();
    return;
  }
  video.src = url;
  video.onerror = () => { message.textContent = "No se pudo reproducir esta fuente. Comprueba el enlace y su compatibilidad con el navegador."; };
  video.oncanplay = () => { message.textContent = ""; };
  if (options.controls) $("#episode-controls").append(options.controls);
  if (!dialog.open) dialog.showModal();
  video.play().catch(() => { message.textContent = "Pulsa reproducir para iniciar el contenido."; });
}

async function playItem(item) {
  if (item.type === "series") {
    try {
      const seasons = await getSeriesSeasons(item.id);
      const episodes = seasons.flatMap((season) => season.episodes ?? []);
      const firstAvailable = episodes.find((episode) => episode.playback_url);
      if (!firstAvailable) {
        showToast("Esta serie todavía no tiene episodios disponibles.");
        return;
      }
      playEpisode(item, firstAvailable, episodes);
    } catch (error) {
      console.error("No se pudieron cargar los episodios.", error);
      showToast("No se pudieron cargar los episodios. Inténtalo de nuevo.");
    }
    return;
  }
  const sources = item.sources ?? [];
  if (!sources.length) {
    showToast("Este título todavía no tiene una fuente de reproducción activa.");
    return;
  }
  addToHistory(item);
  const controls = document.createElement("label");
  controls.className = "source-select";
  const sourceSelect = document.createElement("select");
  sourceSelect.setAttribute("aria-label", "Seleccionar fuente y calidad");
  sources.forEach((source, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = [source.quality, source.source_name].filter(Boolean).join(" · ") || "Fuente";
    sourceSelect.append(option);
  });
  sourceSelect.addEventListener("change", () => {
    const selected = sources[Number(sourceSelect.value)];
    showPlayer(item.title, selected.playback_url, { controls });
  });
  controls.append(sourceSelect);
  showPlayer(item.title, sources[0].playback_url, { controls });
}

function playEpisode(series, episode, episodes) {
  if (!episode.playback_url) return;
  addToHistory(series);
  const index = episodes.findIndex((entry) => entry.id === episode.id);
  const controls = document.createElement("div");
  controls.className = "player-episode-nav";
  const previous = document.createElement("button");
  previous.type = "button";
  previous.className = "secondary-button";
  previous.textContent = "← Anterior";
  previous.disabled = index <= 0;
  previous.addEventListener("click", () => playEpisode(series, episodes[index - 1], episodes));
  const next = document.createElement("button");
  next.type = "button";
  next.className = "secondary-button";
  next.textContent = "Siguiente →";
  next.disabled = index < 0 || index >= episodes.length - 1;
  next.addEventListener("click", () => playEpisode(series, episodes[index + 1], episodes));
  controls.append(previous, next);
  showPlayer(`${series.title} · ${episode.title}`, episode.playback_url, { controls });
}

async function loadCatalog() {
  const container = $("#catalog");
  container.setAttribute("aria-busy", "true");
  const skeletonSection = document.createElement("div");
  skeletonSection.className = "catalog-section";
  const skeletonRail = document.createElement("div");
  skeletonRail.className = "rail";
  renderSkeletons(skeletonRail);
  skeletonSection.append(skeletonRail);
  container.replaceChildren(skeletonSection, skeletonSection.cloneNode(true));
  try {
    const result = await getCatalog();
    appState.items = result.items;
    appState.sections = result.sections;
    appState.tmdbMetadataReady = result.tmdbMetadataReady;
    appState.catalogError = null;
    const sectionItemsNeeded = result.sections.filter((section) => ["trending", "manual"].includes(section.section_type));
    if (sectionItemsNeeded.length) {
      const { getSectionItems } = await import("./data/catalog.js");
      const configured = await Promise.all(sectionItemsNeeded.map(async (section) => [section.id, await getSectionItems(section.id)]));
      const itemMap = new Map(configured);
      appState.sections = result.sections.map((section) => ({ ...section, items: itemMap.get(section.id) ?? [] }));
    }
    renderCatalog();
    renderSearch();
    renderList();
    window.dispatchEvent(new Event("hashchange"));
  } catch (error) {
    appState.catalogError = error;
    console.error("Error cargando el catálogo desde Supabase.", error);
    showError(container, error);
  } finally {
    container.setAttribute("aria-busy", "false");
  }
}

document.querySelectorAll(".nav-button").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.list) appState.navigation.list = button.dataset.list;
    setView(button.dataset.view);
    if (button.dataset.view === "list-view") renderList();
  });
});
document.querySelectorAll(".switcher-button").forEach((button) => {
  button.addEventListener("click", () => {
    appState.navigation.list = button.dataset.list;
    syncNavigationSelection();
    renderList();
  });
});
$("#search-input").addEventListener("input", (event) => {
  const searchInput = event.currentTarget;
  const query = searchInput.value;
  renderSearch(query);
  clearSearchIdleTimer();
  if (!query.trim()) {
    searchInput.blur();
    return;
  }
  if (!window.matchMedia("(pointer: coarse)").matches && navigator.maxTouchPoints === 0) return;
  searchIdleTimer = window.setTimeout(() => {
    searchIdleTimer = null;
    if (appState.navigation.view === "search-view" && document.activeElement === searchInput) {
      searchInput.blur();
    }
  }, 2000);
});
$("#back-button").addEventListener("click", () => {
  if (history.state?.detail) history.back();
  else setView("home-view");
});
$("#close-player").addEventListener("click", () => $("#player-dialog").close());
$("#player-dialog").addEventListener("close", () => {
  const video = $("#video-player");
  video.pause();
  video.removeAttribute("src");
  video.load();
});
document.addEventListener("click", (event) => {
  const homeButton = event.target.closest('[data-action="home"]');
  if (homeButton) setView("home-view");
});
window.addEventListener("hashchange", () => {
  const match = window.location.hash.match(/^#\/titulo\/(movie|series)\/(.+)$/);
  if (match) {
    const [, type, encodedSlug] = match;
    const item = findItem(type, decodeURIComponent(encodedSlug));
    if (item) {
      setView("details-view", { updateHash: false });
      renderDetailsSafely(item);
    } else if (appState.items.length) setView("empty-view", { updateHash: false });
    return;
  }
  const route = window.location.hash.replace(/^#\//, "");
  const routes = { inicio: "home-view", search: "search-view", list: "list-view" };
  setView(routes[route] || "home-view", { updateHash: false });
  if (routes[route] === "list-view") renderList();
});

loadCatalog();
