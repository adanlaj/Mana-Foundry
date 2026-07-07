const SCRYFALL_SEARCH_URL = "https://api.scryfall.com/cards/search";
const SCRYFALL_CARD_URL = "https://api.scryfall.com/cards";
const MAX_PAGES = 4;
const STORAGE_KEY = "mana-foundry.library";
const LEGACY_DECK_KEY = "mtg-deck-builder.deck";
const COLORS = ["W", "U", "B", "R", "G"];
const CURVE_COLORS = ["W", "U", "B", "R", "G", "M", "C"];
const TYPE_BUCKETS = [
  { key: "lands", label: "Lands", pattern: /\bLand\b/ },
  { key: "creatures", label: "Creatures", pattern: /\bCreature\b/ },
  { key: "planeswalkers", label: "Planeswalkers", pattern: /\bPlaneswalker\b/ },
  { key: "battles", label: "Battles", pattern: /\bBattle\b/ },
  { key: "instants", label: "Instants", pattern: /\bInstant\b/ },
  { key: "sorceries", label: "Sorceries", pattern: /\bSorcery\b/ },
  { key: "artifacts", label: "Artifacts", pattern: /\bArtifact\b/ },
  { key: "enchantments", label: "Enchantments", pattern: /\bEnchantment\b/ },
  { key: "other", label: "Other", pattern: null }
];
const FORMAT_LABELS = {
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  legacy: "Legacy",
  vintage: "Vintage",
  commander: "Commander",
  pauper: "Pauper",
  brawl: "Brawl",
  historic: "Historic",
  timeless: "Timeless"
};

const state = {
  selectedColors: new Set(),
  cards: [],
  decks: [],
  activeDeckId: "",
  activeZone: "main",
  lastQuery: "",
  hydratingCards: new Set(),
  imageLookupCards: new Set()
};

const els = {
  form: document.querySelector("#search-form"),
  nameQuery: document.querySelector("#name-query"),
  oracleQuery: document.querySelector("#oracle-query"),
  colorMode: document.querySelector("#color-mode"),
  supertypeFilter: document.querySelector("#supertype-filter"),
  typeFilter: document.querySelector("#type-filter"),
  formatFilter: document.querySelector("#format-filter"),
  manaValueMode: document.querySelector("#mana-value-mode"),
  manaValue: document.querySelector("#mana-value"),
  manaValueMax: document.querySelector("#mana-value-max"),
  resetSearch: document.querySelector("#reset-search"),
  displayMode: document.querySelector("#display-mode"),
  results: document.querySelector("#results"),
  status: document.querySelector("#status"),
  resultSummary: document.querySelector("#result-summary"),
  deckSwitcher: document.querySelector("#deck-switcher"),
  newDeck: document.querySelector("#new-deck"),
  deleteDeck: document.querySelector("#delete-deck"),
  deckName: document.querySelector("#deck-name"),
  clearDeck: document.querySelector("#clear-deck"),
  copyDeck: document.querySelector("#copy-deck"),
  exportLibrary: document.querySelector("#export-library"),
  importLibrary: document.querySelector("#import-library"),
  importFile: document.querySelector("#import-file"),
  deckSummary: document.querySelector("#deck-summary"),
  deckComposition: document.querySelector("#deck-composition"),
  compositionSummary: document.querySelector("#composition-summary"),
  deckList: document.querySelector("#deck-list"),
  deckExport: document.querySelector("#deck-export"),
  manaCurve: document.querySelector("#mana-curve"),
  averageMv: document.querySelector("#average-mv"),
  cardTemplate: document.querySelector("#card-template")
};

loadLibrary();
els.deckName.value = getActiveDeck().name;

document.querySelectorAll(".mana-toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const color = button.dataset.color;
    if (state.selectedColors.has(color)) {
      state.selectedColors.delete(color);
      button.setAttribute("aria-pressed", "false");
    } else {
      state.selectedColors.add(color);
      button.setAttribute("aria-pressed", "true");
      if (els.colorMode.value === "colorless") {
        els.colorMode.value = "any";
      }
    }
  });
});

els.colorMode.addEventListener("change", () => {
  if (els.colorMode.value === "colorless") {
    state.selectedColors.clear();
    document.querySelectorAll(".mana-toggle").forEach((button) => {
      button.setAttribute("aria-pressed", "false");
    });
  }
});

els.manaValueMode.addEventListener("change", updateManaValueMode);
els.manaValue.addEventListener("input", () => {
  if (!els.manaValueMode.value && els.manaValue.value.trim()) {
    els.manaValueMode.value = "=";
    updateManaValueMode();
  }
});

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  searchCards();
});

els.resetSearch.addEventListener("click", () => {
  els.form.reset();
  state.selectedColors.clear();
  document.querySelectorAll(".mana-toggle").forEach((button) => {
    button.setAttribute("aria-pressed", "false");
  });
  state.cards = [];
  state.lastQuery = "";
  updateManaValueMode();
  els.resultSummary.textContent = "Search by name, oracle text, or filters.";
  setStatus("");
  renderResults();
});

els.displayMode.addEventListener("change", renderResults);

els.deckSwitcher.addEventListener("change", () => {
  state.activeDeckId = els.deckSwitcher.value;
  state.activeZone = "main";
  saveLibrary();
  renderDeck();
  setStatus(`Switched to ${getActiveDeck().name}.`);
});

els.newDeck.addEventListener("click", () => {
  const deck = createDeck(nextDeckName());
  state.decks.push(deck);
  state.activeDeckId = deck.id;
  state.activeZone = "main";
  saveLibrary();
  renderDeck();
  els.deckName.focus();
  els.deckName.select();
  setStatus(`${deck.name} created.`);
});

els.deleteDeck.addEventListener("click", () => {
  const activeDeck = getActiveDeck();
  const shouldDelete = window.confirm(`Delete ${activeDeck.name}?`);
  if (!shouldDelete) return;

  if (state.decks.length === 1) {
    const replacement = createDeck("New Brew");
    state.decks = [replacement];
    state.activeDeckId = replacement.id;
  } else {
    const activeIndex = state.decks.findIndex((deck) => deck.id === state.activeDeckId);
    state.decks = state.decks.filter((deck) => deck.id !== state.activeDeckId);
    const nextDeck = state.decks[Math.max(0, activeIndex - 1)];
    state.activeDeckId = nextDeck.id;
  }

  state.activeZone = "main";
  saveLibrary();
  renderDeck();
  setStatus(`${activeDeck.name} deleted.`);
});

els.deckName.addEventListener("input", () => {
  getActiveDeck().name = els.deckName.value.trim() || "Untitled Deck";
  saveLibrary();
  renderDeck();
});

els.clearDeck.addEventListener("click", () => {
  const hasCards = getDeckEntries("main").length || getDeckEntries("sideboard").length;
  if (!hasCards || window.confirm("Clear every card from this deck?")) {
    const activeDeck = getActiveDeck();
    activeDeck.main = {};
    activeDeck.sideboard = {};
    saveLibrary();
    renderDeck();
  }
});

els.copyDeck.addEventListener("click", async () => {
  const text = buildExportText();
  const hasCards = countEntries(getDeckEntries("main")) || countEntries(getDeckEntries("sideboard"));
  if (!hasCards) {
    setStatus("Deck is empty.");
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    setStatus("Deck list copied.");
  } catch {
    els.deckExport.select();
    document.execCommand("copy");
    setStatus("Deck list selected for copying.");
  }
});

els.exportLibrary.addEventListener("click", exportLibraryFile);
els.importLibrary.addEventListener("click", () => els.importFile.click());
els.importFile.addEventListener("change", importLibraryFile);

document.querySelectorAll(".deck-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    state.activeZone = tab.dataset.zone;
    document.querySelectorAll(".deck-tab").forEach((item) => {
      const isActive = item.dataset.zone === state.activeZone;
      item.classList.toggle("active", isActive);
      item.setAttribute("aria-selected", String(isActive));
    });
    renderDeckList();
  });
});

function quoteSearch(value) {
  return value.trim().replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function buildQuery() {
  const terms = ["game:paper"];
  const name = quoteSearch(els.nameQuery.value);
  const oracle = quoteSearch(els.oracleQuery.value);
  const supertype = els.supertypeFilter.value;
  const type = els.typeFilter.value;
  const format = els.formatFilter.value;
  const manaValueTerms = getManaValueTerms();
  const colorMode = els.colorMode.value;
  const selectedColors = COLORS.filter((color) => state.selectedColors.has(color)).join("").toLowerCase();

  if (name) terms.push(`name:"${name}"`);
  if (oracle) terms.push(`oracle:"${oracle}"`);
  if (supertype) terms.push(`type:${supertype}`);
  if (type) terms.push(`type:${type}`);
  if (format) terms.push(`legal:${format}`);
  terms.push(...manaValueTerms);

  if (colorMode === "colorless") {
    terms.push("id=c");
  } else if (selectedColors) {
    if (colorMode === "exact") terms.push(`id=${selectedColors}`);
    if (colorMode === "include") terms.push(`id>=${selectedColors}`);
    if (colorMode === "at-most") terms.push(`id<=${selectedColors}`);
    if (colorMode === "any") {
      const colorTerms = selectedColors.split("").map((color) => `id>=${color}`);
      terms.push(`(${colorTerms.join(" or ")})`);
    }
  }

  return terms.join(" ");
}

function getManaValueTerms() {
  const mode = els.manaValueMode.value;
  const value = parseManaValue(els.manaValue.value);
  const maxValue = parseManaValue(els.manaValueMax.value);

  if (mode === "range") {
    if (value === null && maxValue === null) return [];
    if (value !== null && maxValue !== null) {
      const min = Math.min(value, maxValue);
      const max = Math.max(value, maxValue);
      return [`mv>=${min}`, `mv<=${max}`];
    }
    if (value !== null) return [`mv>=${value}`];
    return [`mv<=${maxValue}`];
  }

  if (value === null) return [];
  return [`mv${mode || "="}${value}`];
}

function parseManaValue(value) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.floor(parsed));
}

function updateManaValueMode() {
  const isRange = els.manaValueMode.value === "range";
  els.manaValueMax.closest(".field").hidden = !isRange;
  if (!isRange) els.manaValueMax.value = "";
}

async function searchCards() {
  const query = buildQuery();
  state.lastQuery = query;
  setStatus("Searching Scryfall...");
  els.results.innerHTML = "";
  els.resultSummary.textContent = "Loading results.";

  try {
    const result = await fetchScryfallCards(query);
    state.cards = sortCards(result.cards);
    const cappedText = result.capped ? " Refine the search for a tighter set." : "";
    els.resultSummary.textContent = `${state.cards.length} cards found. Ordered by mana value.${cappedText}`;
    setStatus(state.cards.length ? "" : "No cards matched that search.");
    renderResults();
  } catch (error) {
    state.cards = [];
    renderResults();
    els.resultSummary.textContent = "Search failed.";
    setStatus(error.message || "Unable to reach Scryfall.", true);
  }
}

async function fetchScryfallCards(query) {
  let url = `${SCRYFALL_SEARCH_URL}?${new URLSearchParams({
    q: query,
    unique: "cards",
    order: "cmc",
    dir: "auto"
  })}`;
  const cards = [];
  let pageCount = 0;
  let capped = false;

  while (url && pageCount < MAX_PAGES) {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json"
      }
    });
    const payload = await response.json();
    if (response.status === 404 && payload.code === "not_found") {
      return { cards: [], capped: false };
    }
    if (!response.ok) {
      throw new Error(payload.details || "Scryfall returned an error.");
    }
    cards.push(...payload.data);
    url = payload.has_more ? payload.next_page : "";
    pageCount += 1;
  }

  capped = Boolean(url);
  return { cards, capped };
}

function sortCards(cards) {
  return [...cards].sort((a, b) => {
    const cmcA = Number.isFinite(a.cmc) ? a.cmc : 0;
    const cmcB = Number.isFinite(b.cmc) ? b.cmc : 0;
    if (cmcA !== cmcB) return cmcA - cmcB;
    return a.name.localeCompare(b.name);
  });
}

function renderResults() {
  els.results.innerHTML = "";
  if (!state.cards.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No results to display.";
    els.results.append(empty);
    return;
  }

  if (els.displayMode.value === "flat") {
    state.cards.forEach((card) => els.results.append(createCardNode(card)));
    return;
  }

  const groups = new Map();
  state.cards.forEach((card) => {
    const mv = getManaValueBucket(card.cmc);
    if (!groups.has(mv)) groups.set(mv, []);
    groups.get(mv).push(card);
  });

  [...groups.entries()].forEach(([mv, cards]) => {
    const group = document.createElement("section");
    group.className = "mv-group";
    const heading = document.createElement("h3");
    heading.className = "mv-heading";
    heading.textContent = `${mv} mana value (${cards.length})`;
    group.append(heading);
    cards.forEach((card) => group.append(createCardNode(card)));
    els.results.append(group);
  });
}

function createCardNode(card) {
  const fragment = els.cardTemplate.content.cloneNode(true);
  const article = fragment.querySelector(".card-result");
  const imageButton = fragment.querySelector(".image-button");
  const image = fragment.querySelector(".card-image");
  const title = fragment.querySelector("h3");
  const typeLine = fragment.querySelector(".type-line");
  const oracleText = fragment.querySelector(".oracle-text");
  const manaCost = fragment.querySelector(".mana-cost");
  const legalBadge = fragment.querySelector(".legal-badge");
  const resultCount = fragment.querySelector(".result-count");
  const addMain = fragment.querySelector(".add-main");
  const addSide = fragment.querySelector(".add-side");

  article.dataset.cardId = card.id;
  article.dataset.cardName = card.name;
  title.textContent = card.name;
  typeLine.textContent = card.type_line || "Unknown type";
  oracleText.textContent = getOracleText(card);
  legalBadge.textContent = getLegalityLabel(card);
  updateResultCountNode(resultCount, card);
  renderManaCost(manaCost, getManaCost(card));

  renderCardImages(imageButton, image, card);

  imageButton.addEventListener("click", () => {
    const previewUrls = getImageUrls(card, "normal");
    if (previewUrls.length) openPreview(previewUrls, card.name);
  });
  addMain.addEventListener("click", () => addCardToDeck(card, "main"));
  addSide.addEventListener("click", () => addCardToDeck(card, "sideboard"));

  return fragment;
}

function getOracleText(card) {
  if (card.oracle_text) return card.oracle_text;
  if (card.card_faces) {
    return card.card_faces.map((face) => `${face.name}: ${face.oracle_text || ""}`).join(" // ");
  }
  return "";
}

function getManaCost(card) {
  if (card.mana_cost) return card.mana_cost;
  if (card.card_faces) {
    return card.card_faces.map((face) => face.mana_cost || "").filter(Boolean).join(" // ");
  }
  return "";
}

function getImageUrl(card, size) {
  return getImageUrls(card, size)[0] || "";
}

function getImageUrls(card, size) {
  const urls = [];
  if (card.image_uris?.[size]) urls.push(card.image_uris[size]);
  if (card.card_faces) {
    card.card_faces.forEach((face) => {
      if (face.image_uris?.[size]) urls.push(face.image_uris[size]);
    });
  }
  return [...new Set(urls)];
}

function getEntryImageUrls(entry, size) {
  return normalizeImageList(entry.imageUris?.[size]);
}

function normalizeImageList(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (typeof value === "string" && value.trim()) return [value];
  return [];
}

function normalizeImageUris(imageUris = {}) {
  return {
    small: normalizeImageList(imageUris.small),
    normal: normalizeImageList(imageUris.normal)
  };
}

function renderCardImages(button, originalImage, card) {
  const urls = getImageUrls(card, "small");
  button.innerHTML = "";
  button.classList.toggle("dual-card", urls.length > 1);
  button.closest(".card-result").classList.toggle("double-faced", urls.length > 1);

  if (!urls.length) {
    originalImage.hidden = true;
    button.classList.add("no-image");
    button.append(originalImage);
    return;
  }

  urls.forEach((url, index) => {
    const image = index === 0 ? originalImage : document.createElement("img");
    image.className = "card-image";
    image.src = url;
    image.alt = urls.length > 1 ? `${card.name} face ${index + 1}` : `${card.name} card image`;
    image.hidden = false;
    button.append(image);
  });
}

function getLegalityLabel(card) {
  const format = els.formatFilter.value;
  if (!format) return `MV ${card.cmc ?? 0}`;
  const legality = card.legalities?.[format] || "unknown";
  return `${FORMAT_LABELS[format] || format}: ${legality}`;
}

function renderManaCost(container, manaCost) {
  container.innerHTML = "";
  const symbols = manaCost.match(/\{[^}]+\}/g) || [];
  if (!symbols.length) {
    const empty = document.createElement("span");
    empty.className = "mana-symbol";
    empty.textContent = "-";
    container.append(empty);
    return;
  }

  symbols.forEach((symbol) => {
    const symbolText = symbol.slice(1, -1);
    const span = document.createElement("span");
    const colors = COLORS.filter((color) => symbolText.includes(color));
    span.className = `mana-symbol ${colors.map((color) => `symbol-${color}`).join(" ")}`;
    span.textContent = symbolText;
    container.append(span);
  });
}

function addCardToDeck(card, zone) {
  const zoneData = getActiveDeck()[zone];
  if (!zoneData[card.id]) {
    zoneData[card.id] = {
      id: card.id,
      name: card.name,
      count: 0,
      cmc: Number.isFinite(card.cmc) ? card.cmc : 0,
      typeLine: card.type_line || "",
      colors: card.color_identity || [],
      manaCost: getManaCost(card),
      imageUris: {
        small: getImageUrls(card, "small"),
        normal: getImageUrls(card, "normal")
      }
    };
  }
  zoneData[card.id].count += 1;
  saveLibrary();
  renderDeck();
  updateVisibleResultCounts();
  setStatus(`${card.name} added to ${zone === "main" ? "main deck" : "sideboard"}.`);
}

function changeDeckCount(zone, cardId, delta) {
  const item = getActiveDeck()[zone][cardId];
  if (!item) return;
  item.count += delta;
  if (item.count <= 0) {
    delete getActiveDeck()[zone][cardId];
  }
  saveLibrary();
  renderDeck();
  updateVisibleResultCounts();
}

function getDeckEntries(zone) {
  return Object.values(getActiveDeck()[zone]).sort((a, b) => {
    if (a.cmc !== b.cmc) return a.cmc - b.cmc;
    return a.name.localeCompare(b.name);
  });
}

function renderDeck() {
  const activeDeck = getActiveDeck();
  const mainEntries = getDeckEntries("main");
  const sideEntries = getDeckEntries("sideboard");
  const mainCount = countEntries(mainEntries);
  const sideCount = countEntries(sideEntries);
  els.deckName.value = activeDeck.name;
  els.deckSummary.textContent = `${mainCount} main, ${sideCount} side`;
  els.deckExport.value = buildExportText();
  renderDeckSwitcher();
  renderDeckComposition(mainEntries, sideEntries);
  renderManaCurve(mainEntries);
  renderDeckList();
  updateVisibleResultCounts();
}

function renderDeckList() {
  els.deckList.innerHTML = "";
  const entries = getDeckEntries(state.activeZone);

  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = state.activeZone === "main" ? "Main deck is empty." : "Sideboard is empty.";
    els.deckList.append(empty);
    return;
  }

  entries.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "deck-row";

    const nameWrap = document.createElement("div");
    nameWrap.className = "deck-row-name";
    const name = document.createElement("div");
    name.className = "deck-row-title";
    name.textContent = entry.name;
    const meta = document.createElement("div");
    meta.className = "deck-row-meta";
    meta.textContent = `MV ${getManaValueBucket(entry.cmc)} ${entry.typeLine}`;
    nameWrap.append(name, meta);

    const actions = document.createElement("div");
    actions.className = "deck-row-actions";
    const minus = document.createElement("button");
    minus.className = "tiny-button";
    minus.type = "button";
    minus.textContent = "-";
    minus.setAttribute("aria-label", `Remove one ${entry.name}`);
    const count = document.createElement("span");
    count.className = "deck-count";
    count.textContent = entry.count;
    const plus = document.createElement("button");
    plus.className = "tiny-button";
    plus.type = "button";
    plus.textContent = "+";
    plus.setAttribute("aria-label", `Add one ${entry.name}`);
    minus.addEventListener("click", () => changeDeckCount(state.activeZone, entry.id, -1));
    plus.addEventListener("click", () => changeDeckCount(state.activeZone, entry.id, 1));
    actions.append(minus, count, plus);

    row.append(nameWrap, actions);
    els.deckList.append(row);
  });
}

function renderManaCurve(entries) {
  els.manaCurve.innerHTML = "";
  const buckets = Array.from({ length: 8 }, () => ({
    total: 0,
    colors: Object.fromEntries(CURVE_COLORS.map((color) => [color, 0]))
  }));
  let totalCmc = 0;
  let totalCards = 0;

  entries.forEach((entry) => {
    const bucket = Math.min(Math.max(Math.floor(entry.cmc), 0), 7);
    const curveColor = getCurveColor(entry.colors);
    buckets[bucket].total += entry.count;
    buckets[bucket].colors[curveColor] += entry.count;
    totalCmc += entry.cmc * entry.count;
    totalCards += entry.count;
  });

  const max = Math.max(...buckets.map((bucket) => bucket.total), 1);
  buckets.forEach((bucket, index) => {
    const column = document.createElement("div");
    column.className = "curve-column";

    const bar = document.createElement("div");
    bar.className = "curve-bar";
    bar.style.height = `${Math.max(3, (bucket.total / max) * 56)}px`;
    CURVE_COLORS.forEach((color) => {
      const count = bucket.colors[color];
      if (!count) return;
      const segment = document.createElement("span");
      segment.className = `curve-segment curve-${color}`;
      segment.style.flex = String(count);
      bar.append(segment);
    });

    const countLabel = document.createElement("div");
    countLabel.className = "curve-count";
    countLabel.textContent = bucket.total;

    const label = document.createElement("div");
    label.className = "curve-label";
    label.textContent = index === 7 ? "7+" : String(index);

    column.append(bar, countLabel, label);
    els.manaCurve.append(column);
  });

  const average = totalCards ? totalCmc / totalCards : 0;
  els.averageMv.textContent = `Avg ${average.toFixed(2)}`;
}

function getCurveColor(colors = []) {
  if (!colors.length) return "C";
  if (colors.length > 1) return "M";
  return colors[0];
}

function renderDeckComposition(mainEntries, sideEntries) {
  els.deckComposition.innerHTML = "";
  const mainCount = countEntries(mainEntries);
  const sideCount = countEntries(sideEntries);
  els.compositionSummary.textContent = `${mainCount} main, ${sideCount} side`;

  if (!mainEntries.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state compact-empty";
    empty.textContent = "Main deck is empty.";
    els.deckComposition.append(empty);
    return;
  }

  const openAllGroups = mainEntries.length <= 12;
  const groups = TYPE_BUCKETS.map((bucket) => ({ ...bucket, entries: [], count: 0 }));
  mainEntries.forEach((entry) => {
    const group = groups.find((bucket) => bucket.pattern?.test(entry.typeLine)) || groups.find((bucket) => bucket.key === "other");
    group.entries.push(entry);
    group.count += entry.count;
  });

  groups
    .filter((group) => group.count > 0)
    .forEach((group) => {
      const details = document.createElement("details");
      details.className = "composition-group";
      details.open = openAllGroups || ["lands", "creatures"].includes(group.key);

      const summary = document.createElement("summary");
      summary.innerHTML = `<span>${group.label}</span><strong>${group.count}</strong>`;
      details.append(summary);

      const cards = document.createElement("div");
      cards.className = "composition-cards";
      group.entries.forEach((entry) => {
        const row = document.createElement("div");
        row.className = "composition-card-row";
        row.append(createCompositionPreview(entry));

        const detailsWrap = document.createElement("div");
        detailsWrap.className = "composition-card-details";

        const name = document.createElement("span");
        name.textContent = `${entry.count} ${entry.name}`;

        const meta = document.createElement("small");
        meta.textContent = `MV ${getManaValueBucket(entry.cmc)} ${entry.typeLine || ""}`.trim();

        detailsWrap.append(name, meta);
        row.append(detailsWrap);
        cards.append(row);

        if (!getEntryImageUrls(entry, "small").length) {
          hydrateDeckEntryImages(entry);
        }
      });
      details.append(cards);
      els.deckComposition.append(details);
    });
}

function createCompositionPreview(entry) {
  const smallUrls = getEntryImageUrls(entry, "small");
  const previewUrls = getEntryImageUrls(entry, "normal");
  const imageUrls = previewUrls.length ? previewUrls : smallUrls;
  const button = document.createElement("button");
  button.className = "composition-card-preview";
  button.type = "button";
  button.classList.toggle("dual-entry", smallUrls.length > 1);
  button.setAttribute("aria-label", smallUrls.length ? `Preview ${entry.name}` : `${entry.name} image loading`);

  if (!smallUrls.length) {
    const placeholder = document.createElement("span");
    placeholder.className = "composition-card-placeholder";
    placeholder.textContent = getCardInitials(entry.name);
    button.append(placeholder);
  } else {
    smallUrls.slice(0, 2).forEach((url, index) => {
      const image = document.createElement("img");
      image.src = url;
      image.alt = smallUrls.length > 1 ? `${entry.name} face ${index + 1}` : `${entry.name} card image`;
      button.append(image);
    });
  }

  button.addEventListener("click", () => {
    if (imageUrls.length) {
      openPreview(imageUrls, entry.name);
      return;
    }
    setStatus("Card images are still loading.");
  });

  return button;
}

function getCardInitials(name = "") {
  return name
    .replace(/\/\/.*/, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() || "")
    .join("");
}

async function hydrateDeckEntryImages(entry) {
  if (!entry?.id || state.hydratingCards.has(entry.id) || state.imageLookupCards.has(entry.id)) return;

  state.hydratingCards.add(entry.id);
  try {
    const response = await fetch(`${SCRYFALL_CARD_URL}/${encodeURIComponent(entry.id)}`, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) throw new Error("Could not load card images.");
    const card = await response.json();
    updateDeckEntriesFromCard(card);
    saveLibrary();
    renderDeck();
  } catch {
    // Older saved entries can keep using placeholders when the image lookup is unavailable.
  } finally {
    state.hydratingCards.delete(entry.id);
    state.imageLookupCards.add(entry.id);
  }
}

function updateDeckEntriesFromCard(card) {
  const updates = {
    cmc: Number.isFinite(card.cmc) ? card.cmc : 0,
    typeLine: card.type_line || "",
    colors: card.color_identity || [],
    manaCost: getManaCost(card),
    imageUris: {
      small: getImageUrls(card, "small"),
      normal: getImageUrls(card, "normal")
    }
  };

  state.decks.forEach((deck) => {
    ["main", "sideboard"].forEach((zone) => {
      if (!deck[zone]?.[card.id]) return;
      Object.assign(deck[zone][card.id], updates);
    });
  });
}

function buildExportText() {
  const main = getDeckEntries("main");
  const side = getDeckEntries("sideboard");
  const lines = [];
  const activeDeck = getActiveDeck();

  if (activeDeck.name) lines.push(activeDeck.name, "");
  main.forEach((entry) => lines.push(`${entry.count} ${entry.name}`));
  if (side.length) {
    lines.push("", "Sideboard");
    side.forEach((entry) => lines.push(`${entry.count} ${entry.name}`));
  }
  return lines.join("\n");
}

function countEntries(entries) {
  return entries.reduce((sum, entry) => sum + entry.count, 0);
}

function getDeckCardCount(card) {
  const entries = [...getDeckEntries("main"), ...getDeckEntries("sideboard")];
  return entries.reduce((sum, entry) => {
    if (entry.id === card.id || entry.name === card.name) return sum + entry.count;
    return sum;
  }, 0);
}

function updateResultCountNode(node, card) {
  if (!node) return;
  const count = getDeckCardCount(card);
  node.textContent = count === 1 ? "1 in deck" : `${count} in deck`;
  node.classList.toggle("has-copies", count > 0);
}

function updateVisibleResultCounts() {
  const cardsById = new Map(state.cards.map((card) => [card.id, card]));
  document.querySelectorAll(".card-result").forEach((article) => {
    const card = cardsById.get(article.dataset.cardId);
    if (!card) return;
    updateResultCountNode(article.querySelector(".result-count"), card);
  });
}

function getManaValueBucket(value) {
  const number = Number.isFinite(value) ? value : 0;
  if (number >= 7) return "7+";
  return String(Math.floor(number));
}

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle("error", isError);
}

function createDeck(name) {
  return {
    id: createId(),
    name,
    main: {},
    sideboard: {}
  };
}

function createId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `deck-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function nextDeckName() {
  let index = state.decks.length + 1;
  let name = `New Brew ${index}`;
  const existingNames = new Set(state.decks.map((deck) => deck.name));
  while (existingNames.has(name)) {
    index += 1;
    name = `New Brew ${index}`;
  }
  return name;
}

function loadLibrary() {
  const savedLibrary = localStorage.getItem(STORAGE_KEY);
  if (savedLibrary) {
    try {
      const parsed = JSON.parse(savedLibrary);
      const decks = Array.isArray(parsed.decks) ? parsed.decks.map(normalizeDeck).filter(Boolean) : [];
      if (decks.length) {
        state.decks = decks;
        state.activeDeckId = decks.some((deck) => deck.id === parsed.activeDeckId) ? parsed.activeDeckId : decks[0].id;
        return;
      }
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  const legacyDeck = localStorage.getItem(LEGACY_DECK_KEY);
  if (legacyDeck) {
    try {
      const parsed = JSON.parse(legacyDeck);
      const migrated = normalizeDeck({ ...parsed, id: createId() });
      if (migrated) {
        state.decks = [migrated];
        state.activeDeckId = migrated.id;
        saveLibrary();
        return;
      }
    } catch {
      localStorage.removeItem(LEGACY_DECK_KEY);
    }
  }

  const starterDeck = createDeck("First Brew");
  state.decks = [starterDeck];
  state.activeDeckId = starterDeck.id;
  saveLibrary();
}

function normalizeDeck(deck) {
  if (!deck || typeof deck !== "object") return null;
  return {
    id: deck.id || createId(),
    name: deck.name || "Untitled Deck",
    main: normalizeDeckEntries(deck.main),
    sideboard: normalizeDeckEntries(deck.sideboard)
  };
}

function normalizeDeckEntries(entries) {
  if (!entries || typeof entries !== "object") return {};

  return Object.entries(entries).reduce((normalized, [fallbackId, entry]) => {
    const nextEntry = normalizeDeckEntry(entry, fallbackId);
    if (nextEntry) normalized[nextEntry.id] = nextEntry;
    return normalized;
  }, {});
}

function normalizeDeckEntry(entry, fallbackId) {
  if (!entry || typeof entry !== "object") return null;

  const count = Math.floor(Number(entry.count) || 0);
  const cmc = Number(entry.cmc);
  const id = entry.id || fallbackId;
  if (!id || !entry.name || count <= 0) return null;

  return {
    id,
    name: String(entry.name),
    count,
    cmc: Number.isFinite(cmc) ? cmc : 0,
    typeLine: entry.typeLine || "",
    colors: Array.isArray(entry.colors) ? entry.colors : [],
    manaCost: entry.manaCost || "",
    imageUris: normalizeImageUris(entry.imageUris)
  };
}

function getActiveDeck() {
  const activeDeck = state.decks.find((deck) => deck.id === state.activeDeckId);
  if (activeDeck) return activeDeck;
  if (!state.decks.length) {
    const deck = createDeck("First Brew");
    state.decks.push(deck);
  }
  state.activeDeckId = state.decks[0].id;
  return state.decks[0];
}

function renderDeckSwitcher() {
  const activeDeck = getActiveDeck();
  els.deckSwitcher.innerHTML = "";
  state.decks.forEach((deck) => {
    const option = document.createElement("option");
    option.value = deck.id;
    option.textContent = deck.name;
    option.selected = deck.id === activeDeck.id;
    els.deckSwitcher.append(option);
  });
  els.deleteDeck.disabled = state.decks.length === 0;
}

function saveLibrary() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    activeDeckId: state.activeDeckId,
    decks: state.decks.map(normalizeDeck).filter(Boolean)
  }));
}

function exportLibraryFile() {
  const payload = {
    app: "Mana Foundry",
    version: 1,
    exportedAt: new Date().toISOString(),
    activeDeckId: state.activeDeckId,
    decks: state.decks.map(normalizeDeck).filter(Boolean)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const date = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `mana-foundry-decks-${date}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  setStatus("Deck library backup created.");
}

async function importLibraryFile(event) {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;

  try {
    const imported = JSON.parse(await file.text());
    const decks = Array.isArray(imported.decks) ? imported.decks.map(normalizeDeck).filter(Boolean) : [];
    if (!decks.length) throw new Error("No decks were found in that file.");
    const shouldImport = window.confirm("Importing this file will replace the current deck library.");
    if (!shouldImport) return;

    state.decks = decks;
    state.activeDeckId = decks.some((deck) => deck.id === imported.activeDeckId) ? imported.activeDeckId : decks[0].id;
    state.activeZone = "main";
    saveLibrary();
    renderDeck();
    setStatus("Deck library imported.");
  } catch (error) {
    setStatus(error.message || "Could not import that file.", true);
  }
}

function openPreview(imageUrls, name) {
  const urls = Array.isArray(imageUrls) ? imageUrls : [imageUrls].filter(Boolean);
  if (!urls.length) return;

  let backdrop = document.querySelector(".modal-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="preview-modal" role="dialog" aria-modal="true">
        <button class="ghost-button" type="button">Close</button>
        <div class="preview-images"></div>
      </div>
    `;
    document.body.append(backdrop);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop || event.target.tagName === "BUTTON") {
        backdrop.classList.remove("open");
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") backdrop.classList.remove("open");
    });
  }

  const container = backdrop.querySelector(".preview-images");
  container.innerHTML = "";
  urls.forEach((url, index) => {
    const image = document.createElement("img");
    image.src = url;
    image.alt = urls.length > 1 ? `${name} face ${index + 1} preview` : `${name} card preview`;
    container.append(image);
  });
  backdrop.classList.add("open");
}

updateManaValueMode();
renderDeck();
renderResults();
