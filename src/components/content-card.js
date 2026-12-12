export function createContentCard(item, { onOpen, isFavorite = false, onToggleFavorite } = {}) {
  const template = document.getElementById("card-template");
  const card = template.content.firstElementChild.cloneNode(true);
  const openButton = card.querySelector(".card-open");
  const image = card.querySelector("img");
  const quality = card.querySelector(".quality-badge");
  const availability = card.querySelector(".availability-badge");
  const favoriteButton = document.createElement("button");

  if (item.poster_url) image.src = item.poster_url;
  else image.hidden = true;
  image.alt = `Póster de ${item.title}`;
  image.addEventListener("error", () => { image.hidden = true; }, { once: true });
  quality.textContent = item.quality || "HD";
  quality.hidden = item.type !== "movie" || !item.quality;
  availability.textContent = item.playbackAvailable ? "Disponible" : "Próximamente";
  availability.classList.toggle("unavailable", !item.playbackAvailable);
  card.querySelector(".card-title").textContent = item.title;
  card.querySelector(".card-meta").textContent = [item.type === "series" ? "Serie" : "Película", item.release_year].filter(Boolean).join(" · ");
  openButton.setAttribute("aria-label", `Ver detalles de ${item.title}`);
  openButton.addEventListener("click", () => onOpen?.(item));

  if (onToggleFavorite) {
    favoriteButton.className = "favorite-quick";
    favoriteButton.type = "button";
    favoriteButton.setAttribute("aria-label", isFavorite ? `Quitar ${item.title} de favoritos` : `Agregar ${item.title} a favoritos`);
    favoriteButton.setAttribute("aria-pressed", String(isFavorite));
    favoriteButton.textContent = isFavorite ? "♥" : "♡";
    favoriteButton.addEventListener("click", (event) => {
      event.stopPropagation();
      onToggleFavorite(item);
    });
    card.querySelector(".poster-frame").append(favoriteButton);
  }
  return card;
}
