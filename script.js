const search = document.getElementById("search");
if (search) {
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    document.querySelectorAll(".game-card").forEach(card => {
      card.hidden = !card.dataset.search.includes(q);
    });
  });
}
