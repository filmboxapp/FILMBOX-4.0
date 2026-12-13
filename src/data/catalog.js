import { selectRows } from "./supabase.js";

const movieSelect = `
  id,title,slug,description,poster_url,backdrop_url,release_year,rating,quality,duration,created_at,
  movie_genres(genres(id,name,slug)),
  movie_sources(id,playback_url,quality,source_name,is_active)
`;
const seriesSelect = `
  id,title,slug,description,poster_url,backdrop_url,release_year,rating,created_at,
  series_genres(genres(id,name,slug)),
  seasons(episodes(id,playback_url))
`;

function normalize(item, type) {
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
}

export async function getCatalog() {
  const [moviesResult, seriesResult, sectionsResult] = await Promise.all([
    selectRows("movies", { select: movieSelect, status: "eq.published", order: "created_at.desc", limit: 500 }),
    selectRows("series", { select: seriesSelect, status: "eq.published", order: "created_at.desc", limit: 500 }),
    selectRows("home_sections", { select: "id,title,slug,section_type,filter_value,display_order", is_active: "eq.true", order: "display_order.asc" }),
  ]);
  const movies = moviesResult.map((item) => normalize(item, "movie"));
  const series = seriesResult.map((item) => normalize(item, "series"));
  return {
    items: [...movies, ...series].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
    sections: sectionsResult,
  };
}

export async function getSeriesSeasons(seriesId) {
  return selectRows("seasons", {
    select: "id,season_number,title,episodes(id,title,episode_number,description,duration,playback_url,thumbnail_url)",
    series_id: `eq.${seriesId}`,
    order: "season_number.asc",
    "episodes.order": "episode_number.asc",
  });
}

export async function getSectionItems(sectionId) {
  return selectRows("home_section_items", {
    select: "display_order,movie:movies(id,title,slug,description,poster_url,backdrop_url,release_year,rating,quality,duration,movie_genres(genres(id,name,slug)),movie_sources(id,playback_url,quality,source_name,is_active)),series:series(id,title,slug,description,poster_url,backdrop_url,release_year,rating,series_genres(genres(id,name,slug)),seasons(episodes(id,playback_url)))",
    section_id: `eq.${sectionId}`,
    order: "display_order.asc",
  });
}
