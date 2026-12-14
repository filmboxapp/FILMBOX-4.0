export function createContentCard(item, { onOpen } = {}) {
  const template = document.getElementById("card-template");
  const card = template.content.firstElementChild.cloneNode(true);
  const openButton = card.querySelector(".card-open");
  const image = card.querySelector("img");
  const ratingBadge = card.querySelector(".rating-badge");
  const availability = card.querySelector(".availability-badge");

  if (item.poster_url) image.src = item.poster_url;
  else image.hidden = true;
  image.alt = `Póster de ${item.title}`;
  image.addEventListener("error", () => { image.hidden = true; }, { once: true });
  const rating = Number(item.tmdb_rating);
  if (Number.isFinite(rating) && rating > 0) {
    ratingBadge.textContent = rating.toFixed(1);
    ratingBadge.style.setProperty("--score", `${Math.min(rating, 10) * 36}deg`);
    ratingBadge.setAttribute("aria-label", `Calificación de TMDB: ${rating.toFixed(1)} de 10`);
  } else {
    ratingBadge.hidden = true;
  }
  availability.textContent = item.playbackAvailable ? "Disponible" : "Próximamente";
  availability.classList.toggle("unavailable", !item.playbackAvailable);
  card.querySelector(".card-title").textContent = item.title;
  card.querySelector(".card-meta").textContent = [item.type === "series" ? "Serie" : "Película", item.release_year].filter(Boolean).join(" · ");
  openButton.setAttribute("aria-label", `Ver detalles de ${item.title}`);
  openButton.addEventListener("click", () => onOpen?.(item));

  return card;
}
