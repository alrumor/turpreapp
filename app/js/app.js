const COLORS = {
  ink: "#17181a",
  inkSoft: "#4a4d50",
  muted: "#73777c",
  teal: "#1f4e79",
  tealDeep: "#163a5a",
  tealSoft: "#8fb4ad",
  terracotta: "#9c3b2e",
  terracottaDeep: "#7a2c22",
  green: "#3d6b5a",
  red: "#9c3b2e",
  neutral: "#d3d8dc",
  line: "#d9dde0",
  surface: "#ffffff",
  grey: "#e8ecef"
};

const DENSITY_STOPS = ["#e6edf5", "#b9cfe0", "#7fa3c0", "#3f6f98", "#163a5a"];
const PRICE_STOPS = ["#f0e0dc", "#d9a99a", "#c07462", "#a44a39", "#7a2c22"];
const ROOM_LABELS = {
  E: "Vivienda entera",
  P: "Habitación privada",
  S: "Habitación compartida",
  H: "Habitación de hotel"
};
const numberFormatter = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
const compactFormatter = new Intl.NumberFormat("es-ES", {
  notation: "compact",
  maximumFractionDigits: 1
});
const monthFormatter = new Intl.DateTimeFormat("es-ES", {
  month: "short",
  year: "numeric"
});

const state = {
  meta: null,
  geo: null,
  dashboard: null,
  reviews: null,
  filters: {
    neighbourhood: "",
    roomType: "",
    priceMin: null,
    priceMax: null
  },
  metric: "density",
  mainTab: "price",
  reviewTab: "topics",
  priceLimits: { min: 0, max: 1 },
  metricScale: null,
  ciudadBaseline: null,
  neighLookup: new Map(),
  map: null,
  geoLayer: null,
  geoLayers: new Map(),
  clusterGroup: null,
  charts: { main: null, reviews: null },
  requestToken: 0,
  controller: null,
  refreshTimer: null,
  toastTimer: null,
  loadingTimers: []
};

const el = {};

function cacheElements() {
  el.statusPill = document.getElementById("statusPill");
  el.statusText = document.getElementById("statusText");
  el.mapTitle = document.getElementById("mapTitle");
  el.metricSwitch = document.getElementById("metricSwitch");
  el.sidePanelToggle = document.getElementById("sidePanelToggle");
  el.workspace = document.querySelector(".workspace");
  el.sidePanel = document.querySelector(".side-panel");
  el.mapSummary = document.getElementById("mapSummary");
  el.mapLegend = document.getElementById("mapLegend");
  el.neighbourhoodFilter = document.getElementById("neighbourhoodFilter");
  el.roomTypeFilter = document.getElementById("roomTypeFilter");
  el.resetFilters = document.getElementById("resetFilters");
  el.priceMinSlider = document.getElementById("priceMinSlider");
  el.priceMaxSlider = document.getElementById("priceMaxSlider");
  el.priceOutput = document.getElementById("priceOutput");
  el.priceMinLabel = document.getElementById("priceMinLabel");
  el.priceMaxLabel = document.getElementById("priceMaxLabel");
  el.rangeFill = document.getElementById("rangeFill");
  el.kpiListings = document.getElementById("kpiListings");
  el.kpiListingsHint = document.getElementById("kpiListingsHint");
  el.kpiPrice = document.getElementById("kpiPrice");
  el.kpiEntire = document.getElementById("kpiEntire");
  el.kpiRating = document.getElementById("kpiRating");
  el.kpiListingsBadge = document.getElementById("kpiListingsBadge");
  el.kpiPriceBadge = document.getElementById("kpiPriceBadge");
  el.kpiEntireBadge = document.getElementById("kpiEntireBadge");
  el.kpiRatingBadge = document.getElementById("kpiRatingBadge");
  el.mainChartTabs = document.getElementById("mainChartTabs");
  el.mainChart = document.getElementById("mainChart");
  el.mainChartWrap = document.getElementById("mainChartWrap");
  el.mainChartFoot = document.getElementById("mainChartFoot");
  el.reviewChartTabs = document.getElementById("reviewChartTabs");
  el.reviewChart = document.getElementById("reviewChart");
  el.reviewChartWrap = document.getElementById("reviewChartWrap");
  el.reviewChartFoot = document.getElementById("reviewChartFoot");
  el.sentPositive = document.getElementById("sentPositive");
  el.sentNegative = document.getElementById("sentNegative");
  el.sentNeutral = document.getElementById("sentNeutral");
  el.loadingScreen = document.getElementById("loadingScreen");
  el.loadingTitle = document.getElementById("loadingTitle");
  el.loadingDetail = document.getElementById("loadingDetail");
  el.retryButton = document.getElementById("retryButton");
  el.toast = document.getElementById("toast");
}

function configureCharts() {
  if (typeof Chart === "undefined") {
    return;
  }
  Chart.defaults.font.family = '"IBM Plex Sans", "Segoe UI", sans-serif';
  Chart.defaults.font.size = 9;
  Chart.defaults.color = "#61656a";
  Chart.defaults.borderColor = "rgba(216, 221, 224, 0.85)";
  Chart.defaults.animation.duration = 280;
  Chart.defaults.plugins.tooltip.backgroundColor = COLORS.ink;
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.cornerRadius = 6;
  Chart.defaults.plugins.tooltip.displayColors = false;
  Chart.defaults.plugins.tooltip.titleFont = {
    family: '"IBM Plex Sans", "Segoe UI", sans-serif',
    size: 9,
    weight: "700"
  };
  Chart.defaults.plugins.tooltip.bodyFont = {
    family: '"IBM Plex Sans", "Segoe UI", sans-serif',
    size: 9,
    weight: "600"
  };
}

function wireEvents() {
  el.sidePanelToggle.addEventListener("click", toggleSidePanel);
  el.metricSwitch.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-metric]");
    if (!button || !state.dashboard) {
      return;
    }
    state.metric = button.dataset.metric;
    el.metricSwitch.querySelectorAll("button").forEach((item) => {
      item.classList.toggle("is-active", item === button);
    });
    if (el.mapTitle) {
      el.mapTitle.textContent =
        state.metric === "density"
          ? "Densidad de alojamientos"
          : "Precio medio por noche";
    }
    computeMetricScale();
    updateChoropleth();
    renderLegend();
  });

  el.mainChartTabs.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (!button) {
      return;
    }
    state.mainTab = button.dataset.tab;
    el.mainChartTabs.querySelectorAll("button").forEach((item) => {
      item.classList.toggle("is-active", item === button);
    });
    renderMainChart();
  });

  el.reviewChartTabs.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (!button) {
      return;
    }
    state.reviewTab = button.dataset.tab;
    el.reviewChartTabs.querySelectorAll("button").forEach((item) => {
      item.classList.toggle("is-active", item === button);
    });
    renderReviewChart();
  });

  el.neighbourhoodFilter.addEventListener("change", () => {
    state.filters.neighbourhood = el.neighbourhoodFilter.value;
    if (state.filters.neighbourhood) {
      focusNeighbourhood(state.filters.neighbourhood);
    } else {
      fitAllNeighbourhoods();
    }
    scheduleRefresh(80);
  });

  el.roomTypeFilter.addEventListener("change", () => {
    state.filters.roomType = el.roomTypeFilter.value;
    scheduleRefresh(80);
  });

  el.priceMinSlider.addEventListener("input", handlePriceInput);
  el.priceMaxSlider.addEventListener("input", handlePriceInput);
  el.resetFilters.addEventListener("click", resetFilters);
  el.retryButton.addEventListener("click", bootstrap);
  window.addEventListener("resize", () => {
    window.clearTimeout(state.resizeTimer);
    state.resizeTimer = window.setTimeout(() => {
      if (state.map) {
        state.map.invalidateSize();
      }
    }, 140);
  });
}

const REQUEST_TIMEOUT_MS = 65000;
const CONNECTING_MESSAGE =
  "Conectando con el servidor de datos (puede tardar unos segundos en el primer inicio)...";

async function bootstrap() {
  stopLoadingHints();
  showLoading("Conectando con el servidor de datos...", CONNECTING_MESSAGE);
  setStatus("connecting", "Conectando...");
  try {
    await connectWithRetry();
    setStatus("connecting", "Cargando datos...");
    el.loadingTitle.textContent = "Cargando datos...";
    el.loadingDetail.textContent = "Preparando la capa de barrios y los indicadores de Málaga...";
    const [meta, geo] = await Promise.all([api("/api/meta"), loadGeo()]);
    state.meta = meta;
    state.geo = geo;
    state.ciudadBaseline = meta.ciudad_baseline || null;
    populateFilters();
    initPriceRange();
    initMapLayers();
    const ready = await refreshAll(true);
    if (ready) {
      hideLoading();
      stopLoadingHints();
      window.setTimeout(() => {
        if (state.map) {
          state.map.invalidateSize();
          fitAllNeighbourhoods();
        }
      }, 120);
    }
  } catch (error) {
    stopLoadingHints();
    setStatus("error", "Sin conexión");
    showLoadError();
  }
}

async function connectWithRetry(options = {}) {
  const maxAttempts = options.maxAttempts ?? 6;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const path = options.path ?? "/health";
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await apiOnce(path, null, timeoutMs);
      return true;
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) {
        break;
      }
      await wait(backoffDelay(attempt));
    }
  }
  throw lastError;
}

async function api(path, signal, options = {}) {
  const maxAttempts = options.maxAttempts ?? 4;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal && signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    try {
      return await apiOnce(path, signal, timeoutMs);
    } catch (error) {
      if (error.name === "AbortError" && signal && signal.aborted) {
        throw error;
      }
      lastError = error;
      if (error.status && error.status >= 400 && error.status < 500) {
        throw error;
      }
      if (attempt === maxAttempts) {
        break;
      }
      await wait(backoffDelay(attempt), signal);
    }
  }
  throw lastError;
}

async function apiOnce(path, externalSignal, timeoutMs) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    externalSignal.addEventListener("abort", forwardAbort, { once: true });
  }
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store"
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") {
      if (externalSignal && externalSignal.aborted) {
        throw error;
      }
      const timeoutError = new Error("timeout");
      timeoutError.name = "TimeoutError";
      throw timeoutError;
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", forwardAbort);
    }
  }
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

function backoffDelay(attempt) {
  return Math.min(600 * 2 ** (attempt - 1), 8000);
}

async function loadGeo() {
  const response = await fetch("data/barrios.geojson", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("No se pudo cargar la capa de barrios");
  }
  return response.json();
}

function populateFilters() {
  el.neighbourhoodFilter.length = 1;
  const names = [...(state.meta.neighbourhoods || [])].sort((a, b) =>
    a.localeCompare(b, "es")
  );
  names.forEach((name) => {
    el.neighbourhoodFilter.add(new Option(name, name));
  });
  el.neighbourhoodFilter.value = state.filters.neighbourhood;

  el.roomTypeFilter.length = 1;
  (state.meta.room_types || []).forEach((room) => {
    if (room.count > 0) {
      el.roomTypeFilter.add(new Option(room.label, room.value));
    }
  });
  el.roomTypeFilter.value = state.filters.roomType;
}

function initPriceRange() {
  const minimum = Number(state.meta?.price?.min ?? 0);
  const maximum = Number(state.meta?.price?.max ?? minimum + 1);
  state.priceLimits = {
    min: Math.max(minimum, 0.01),
    max: Math.max(maximum, minimum + 1)
  };
  state.filters.priceMin = null;
  state.filters.priceMax = null;
  el.priceMinSlider.value = "0";
  el.priceMaxSlider.value = "1000";
  updatePriceRangeUI();
}

function positionToPrice(position) {
  const { min, max } = state.priceLimits;
  if (position <= 0) {
    return min;
  }
  if (position >= 1000) {
    return max;
  }
  const value = min * Math.pow(max / min, position / 1000);
  if (value < 100) {
    return Math.round(value);
  }
  return Math.round(value / 5) * 5;
}

function handlePriceInput(event) {
  let minimumPosition = Number(el.priceMinSlider.value);
  let maximumPosition = Number(el.priceMaxSlider.value);
  if (maximumPosition - minimumPosition < 12) {
    if (event.target === el.priceMinSlider) {
      minimumPosition = Math.max(0, maximumPosition - 12);
      el.priceMinSlider.value = String(minimumPosition);
    } else {
      maximumPosition = Math.min(1000, minimumPosition + 12);
      el.priceMaxSlider.value = String(maximumPosition);
    }
  }
  updatePriceRangeUI();
  state.filters.priceMin =
    minimumPosition <= 2 ? null : positionToPrice(minimumPosition);
  state.filters.priceMax =
    maximumPosition >= 998 ? null : positionToPrice(maximumPosition);
  scheduleRefresh(260);
}

function updatePriceRangeUI() {
  const minimumPosition = Number(el.priceMinSlider.value);
  const maximumPosition = Number(el.priceMaxSlider.value);
  el.rangeFill.style.left = `${minimumPosition / 10}%`;
  el.rangeFill.style.right = `${100 - maximumPosition / 10}%`;
  const minimumPrice =
    minimumPosition <= 2
      ? state.priceLimits.min
      : positionToPrice(minimumPosition);
  const maximumPrice =
    maximumPosition >= 998
      ? state.priceLimits.max
      : positionToPrice(maximumPosition);
  el.priceMinLabel.textContent = formatMoney(minimumPrice);
  el.priceMaxLabel.textContent = formatMoney(maximumPrice);
  el.priceOutput.textContent = `${formatMoney(minimumPrice)} – ${formatMoney(
    maximumPrice
  )}`;
}

function buildQuery() {
  const params = new URLSearchParams();
  if (state.filters.neighbourhood) {
    params.set("neighbourhood", state.filters.neighbourhood);
  }
  if (state.filters.roomType) {
    params.set("room_type", state.filters.roomType);
  }
  if (state.filters.priceMin !== null) {
    params.set("price_min", String(state.filters.priceMin));
  }
  if (state.filters.priceMax !== null) {
    params.set("price_max", String(state.filters.priceMax));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function scheduleRefresh(delay = 220) {
  window.clearTimeout(state.refreshTimer);
  state.refreshTimer = window.setTimeout(() => refreshAll(false), delay);
}

async function refreshAll(initial = false) {
  const token = ++state.requestToken;
  if (state.controller) {
    state.controller.abort();
  }
  state.controller = new AbortController();
  setStatus(initial ? "connecting" : "updating", initial ? "Conectando..." : "Actualizando...");
  try {
    const query = buildQuery();
    const [dashboard, reviews] = await Promise.all([
      api(`/api/dashboard${query}`, state.controller.signal),
      api(`/api/reviews${query}`, state.controller.signal)
    ]);
    if (token !== state.requestToken) {
      return false;
    }
    state.dashboard = dashboard;
    state.reviews = reviews;
    buildNeighbourhoodLookup();
    computeMetricScale();
    renderDashboard();
    renderReviews();
    setStatus("online", "Conectado");
    return true;
  } catch (error) {
    if (error.name === "AbortError" || token !== state.requestToken) {
      return false;
    }
    setStatus("error", "Sin conexión");
    if (initial) {
      showLoadError();
    } else {
      showToast("No se pudo actualizar la vista. Comprueba que el servidor local siga activo.");
    }
    return false;
  }
}

function initMap() {
  if (typeof L === "undefined") {
    return;
  }
  state.map = L.map("map", {
    zoomControl: false,
    attributionControl: true,
    minZoom: 10,
    maxZoom: 19
  }).setView([36.72, -4.42], 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(state.map);
  L.control.zoom({ position: "bottomright" }).addTo(state.map);
}

function initMapLayers() {
  if (!state.map || !state.geo) {
    return;
  }
  if (state.geoLayer) {
    state.map.removeLayer(state.geoLayer);
    state.geoLayer = null;
  }
  if (state.clusterGroup) {
    state.map.removeLayer(state.clusterGroup);
    state.clusterGroup = null;
  }
  state.geoLayers.clear();
  state.geoLayer = L.geoJSON(state.geo, {
    style: featureStyle,
    onEachFeature: (feature, layer) => {
      const name = feature.properties.neighbourhood;
      state.geoLayers.set(name, layer);
      layer.bindPopup(neighbourhoodPopup(name), {
        maxWidth: 340,
        minWidth: 300,
        closeButton: true
      });
      layer.on("mouseover", () => {
        layer.setStyle({
          color: "#ffffff",
          weight: 2.4,
          fillOpacity: 0.84
        });
      });
      layer.on("mouseout", () => {
        layer.setStyle(featureStyle(feature));
      });
      layer.on("popupopen", (event) => {
        const button = event.popup
          .getElement()
          ?.querySelector(".popup-action");
        if (button) {
          button.addEventListener("click", () => {
            state.map.closePopup();
            applyNeighbourhoodFilter(name);
          });
        }
      });
    }
  }).addTo(state.map);

  state.clusterGroup = L.markerClusterGroup({
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    removeOutsideVisibleBounds: true,
    chunkedLoading: true,
    maxClusterRadius: 44,
    iconCreateFunction: (cluster) => clusterIcon(cluster.getChildCount())
  }).addTo(state.map);
  window.requestAnimationFrame(() => {
    if (state.map) {
      state.map.invalidateSize();
      fitAllNeighbourhoods();
    }
  });
}

function featureStyle(feature) {
  const name = feature.properties.neighbourhood;
  const stat = state.neighLookup.get(name);
  const value = stat ? metricValue(stat) : null;
  const selected = state.filters.neighbourhood === name;
  return {
    fillColor: colorForValue(value),
    fillOpacity: value ? 0.74 : 0.4,
    color: selected ? COLORS.ink : "rgba(255, 253, 248, 0.96)",
    weight: selected ? 2.6 : 1.2,
    opacity: 1
  };
}

function metricValue(stat) {
  return state.metric === "density" ? stat.density : stat.avg_price;
}

function colorForValue(value) {
  if (value === null || value === undefined || Number(value) <= 0) {
    return COLORS.grey;
  }
  const scale = state.metricScale;
  if (!scale) {
    return COLORS.teal;
  }
  let ratio;
  if (scale.log) {
    ratio =
      (Math.log(Number(value)) - Math.log(scale.min)) /
      (Math.log(scale.max) - Math.log(scale.min));
  } else {
    ratio = (Number(value) - scale.min) / (scale.max - scale.min);
  }
  return interpolateColor(scale.stops, clamp(ratio, 0, 1));
}

function interpolateColor(stops, ratio) {
  const segments = stops.length - 1;
  const position = clamp(ratio, 0, 1) * segments;
  const index = Math.min(Math.floor(position), segments - 1);
  const local = position - index;
  return mixHex(stops[index], stops[index + 1], local);
}

function mixHex(start, end, amount) {
  const from = hexToRgb(start);
  const to = hexToRgb(end);
  const channel = (key) =>
    Math.round(from[key] + (to[key] - from[key]) * amount)
      .toString(16)
      .padStart(2, "0");
  return `#${channel("r")}${channel("g")}${channel("b")}`;
}

function hexToRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16)
  };
}

function buildNeighbourhoodLookup() {
  state.neighLookup = new Map(
    (state.dashboard?.neighbourhoods || []).map((item) => [item.name, item])
  );
}

function computeMetricScale() {
  const values = (state.dashboard?.neighbourhoods || [])
    .map((item) => Number(metricValue(item)))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (!values.length) {
    state.metricScale = {
      min: 0,
      max: 1,
      log: false,
      stops: state.metric === "density" ? DENSITY_STOPS : PRICE_STOPS
    };
    return;
  }
  const minimum = state.metric === "density" ? Math.max(values[0], 0.1) : values[0];
  const maximum = Math.max(values[values.length - 1], minimum + 1);
  state.metricScale = {
    min: minimum,
    max: maximum,
    log: state.metric === "density",
    stops: state.metric === "density" ? DENSITY_STOPS : PRICE_STOPS
  };
}

function renderDashboard() {
  if (!state.dashboard) {
    return;
  }
  renderKpis();
  renderMapSummary();
  updateChoropleth();
  renderLegend();
  renderPoints();
  renderMainChart();
}

function renderKpis() {
  const kpis = state.dashboard.kpis;
  el.kpiListings.textContent = formatNumber(kpis.listings);
  el.kpiListingsHint.textContent =
    kpis.neighbourhoods === 1 ? "en 1 barrio" : `en ${formatNumber(kpis.neighbourhoods)} barrios`;
  el.kpiPrice.textContent = formatMoney(kpis.avg_price);
  el.kpiEntire.textContent = formatPercent(kpis.entire_pct);
  el.kpiRating.textContent =
    kpis.avg_rating === null ? "—" : formatDecimal(kpis.avg_rating, 2);

  const active = isFilterActive();
  const vsCity = kpis.vs_city || {};
  if (state.dashboard.ciudad_baseline) {
    state.ciudadBaseline = state.dashboard.ciudad_baseline;
  }
  setBadge(el.kpiListingsBadge, vsCity.listings, active);
  setBadge(el.kpiPriceBadge, vsCity.avg_price, active);
  setBadge(el.kpiEntireBadge, vsCity.entire_pct, active);
  setBadge(el.kpiRatingBadge, vsCity.avg_rating, active);
}

function isFilterActive() {
  const filters = state.filters;
  return Boolean(
    filters.neighbourhood ||
      filters.roomType ||
      filters.priceMin !== null ||
      filters.priceMax !== null
  );
}

function setBadge(element, pct, visible) {
  if (!element) {
    return;
  }
  if (!visible || pct === null || pct === undefined || Number.isNaN(Number(pct))) {
    element.hidden = true;
    element.textContent = "";
    element.classList.remove("is-up", "is-down", "is-flat");
    return;
  }
  element.hidden = false;
  element.textContent = formatDeltaPct(pct);
  element.classList.remove("is-up", "is-down", "is-flat");
  element.classList.add(badgeClass(pct));
}

function renderMapSummary() {
  if (!el.mapSummary) return;
  const kpis = state.dashboard.kpis;
  if (state.filters.neighbourhood) {
    el.mapSummary.textContent = `${state.filters.neighbourhood} · ${formatNumber(
      kpis.listings
    )} alojamientos`;
  } else {
    el.mapSummary.textContent = `${formatNumber(
      kpis.listings
    )} alojamientos · ${formatNumber(kpis.neighbourhoods)} barrios`;
  }
}

function renderLegend() {
  const scale = state.metricScale || {
    min: 0,
    max: 1,
    stops: state.metric === "density" ? DENSITY_STOPS : PRICE_STOPS
  };
  const isDensity = state.metric === "density";
  const title = isDensity ? "Densidad de alojamientos" : "Precio medio por noche";
  const minimum = isDensity ? formatDecimal(scale.min, 1) : formatMoney(scale.min);
  const maximum = isDensity ? formatNumber(scale.max) : formatMoney(scale.max);
  const unit = isDensity
    ? "Alojamientos por km² · clic en un barrio para ver el detalle"
    : "USD por noche · clic en un barrio para ver el detalle";
  el.mapLegend.innerHTML = `
    <p class="legend-title">${title}</p>
    <div class="legend-scale" style="background: linear-gradient(90deg, ${scale.stops.join(
      ", "
    )})"></div>
    <div class="legend-values"><span>${minimum}</span><span>${maximum}</span></div>
    <p class="legend-unit">${unit}</p>
    <div class="legend-points">
      <span><i style="background:#d9a99a"></i>&lt;100 $</span>
      <span><i style="background:#c07462"></i>100–200 $</span>
      <span><i style="background:#a44a39"></i>200–350 $</span>
      <span><i style="background:#7a2c22"></i>&gt;350 $</span>
    </div>
  `;
}

function updateChoropleth() {
  if (!state.geoLayer) {
    return;
  }
  state.geoLayer.eachLayer((layer) => {
    const name = layer.feature.properties.neighbourhood;
    layer.setStyle(featureStyle(layer.feature));
    layer.setPopupContent(neighbourhoodPopup(name));
  });
}

function neighbourhoodPopup(name) {
  const stat = state.neighLookup.get(name);
  if (!stat) {
    return `<div class="bar-pop"><p class="bar-pop__kicker">Barrio</p><h3>${escapeHtml(
      name
    )}</h3><p class="bar-pop__note">Sin datos para los filtros seleccionados.</p></div>`;
  }
  const entire = stat.entire_pct ?? 0;
  const vsCity = stat.vs_city || {};
  return `
    <div class="bar-pop">
      <p class="bar-pop__kicker">Barrio</p>
      <h3>${escapeHtml(name)}</h3>
      <div class="bar-pop__grid">
        <div class="bar-pop__stat"><span>Alojamientos</span><strong>${formatNumber(
          stat.listings
        )}</strong>${deltaBadgeHtml(vsCity.listings)}</div>
        <div class="bar-pop__stat"><span>Precio medio</span><strong>${formatMoney(
          stat.avg_price
        )}</strong>${deltaBadgeHtml(vsCity.avg_price)}</div>
        <div class="bar-pop__stat"><span>Densidad</span><strong>${formatDecimal(
          stat.density,
          1
        )}/km²</strong>${deltaBadgeHtml(vsCity.density)}</div>
        <div class="bar-pop__stat"><span>Valoración</span><strong>${
          stat.avg_rating === null ? "—" : `${formatDecimal(stat.avg_rating, 2)} / 5`
        }</strong>${deltaBadgeHtml(vsCity.avg_rating)}</div>
      </div>
      <div class="bar-pop__split"><span style="width:${clamp(
        entire,
        0,
        100
      )}%"></span></div>
      <p class="bar-pop__note">Vivienda entera ${formatPercent(
        stat.entire_pct
      )} · Habitación ${formatPercent(stat.private_pct)} · Compartida ${formatPercent(
        stat.shared_pct
      )}</p>
      <button type="button" class="popup-action">Filtrar este barrio</button>
    </div>
  `;
}

function renderPoints() {
  if (!state.clusterGroup) {
    return;
  }
  state.clusterGroup.clearLayers();
  const markers = (state.dashboard?.points || []).map((point) => {
    const [latitude, longitude, price, roomCode, id, rating, reviews] = point;
    const marker = L.circleMarker([latitude, longitude], {
      radius: 3.7,
      stroke: false,
      fillColor: priceColor(price),
      fillOpacity: 0.84
    });
    marker.bindPopup(
      `<div class="listing-pop"><p class="listing-pop__kicker">Alojamiento #${id}</p><span class="listing-pop__price">${formatMoney(
        price
      )}</span><p class="listing-pop__meta">${escapeHtml(
        ROOM_LABELS[roomCode] || "Alojamiento"
      )}<br>${rating === null ? "Sin valoración" : `${formatDecimal(rating, 2)} / 5`} · ${formatNumber(
        reviews
      )} reseñas</p></div>`,
      { maxWidth: 230, minWidth: 190 }
    );
    return marker;
  });
  state.clusterGroup.addLayers(markers);
}

function priceColor(price) {
  if (price === null || price === undefined) {
    return "#8a8f94";
  }
  if (price < 100) {
    return "#d9a99a";
  }
  if (price < 200) {
    return "#c07462";
  }
  if (price < 350) {
    return "#a44a39";
  }
  return "#7a2c22";
}

function clusterIcon(count) {
  const size = count > 1000 ? 54 : count > 250 ? 44 : 34;
  const extra = count > 1000 ? "is-large" : count > 250 ? "is-medium" : "";
  return L.divIcon({
    className: "",
    html: `<div class="cluster-icon ${extra}" style="width:${size}px;height:${size}px">${formatClusterCount(
      count
    )}</div>`,
    iconSize: [size, size]
  });
}

function renderMainChart() {
  const data = state.dashboard;
  if (!data || typeof Chart === "undefined") {
    return;
  }
  if (state.charts.main) {
    state.charts.main.destroy();
    state.charts.main = null;
  }
  const isPrice = state.mainTab === "price";
  el.mainChartWrap.classList.toggle("is-tall", !isPrice);
  if (isPrice) {
    renderPriceChart(data);
  } else {
    renderSupplyChart(data);
  }
}

function renderPriceChart(data) {
  const distribution = data.charts.price_distribution;
  const total = distribution.values.reduce((sum, value) => sum + value, 0);
  const background = distribution.values.map((_, index) =>
    index === distribution.values.length - 1 ? COLORS.terracotta : COLORS.teal
  );
  state.charts.main = new Chart(el.mainChart, {
    type: "bar",
    data: {
      labels: distribution.labels,
      datasets: [
        {
          data: distribution.values,
          backgroundColor: background,
          borderRadius: 4,
          borderSkipped: false,
          maxBarThickness: 34
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => {
              const value = context.parsed.y;
              const share = total ? (value / total) * 100 : 0;
              return `${formatNumber(value)} alojamientos · ${formatPercent(share)}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 8 }, maxRotation: 0, autoSkip: false }
        },
        y: {
          beginAtZero: true,
          grid: { color: "rgba(226, 223, 213, 0.55)" },
          border: { display: false },
          ticks: {
            precision: 0,
            font: { size: 8 },
            callback: (value) => compactFormatter.format(value)
          }
        }
      }
    }
  });
  const latest = distribution.values[distribution.values.length - 1] || 0;
  el.mainChartFoot.textContent = `${formatNumber(
    data.kpis.listings
  )} alojamientos · media ${formatMoney(
    data.kpis.avg_price
  )} · último tramo (${formatNumber(latest)} ofertas) por encima de 1.000 $`;
}

function renderSupplyChart(data) {
  const items = (data.charts.supply_by_neighbourhood || []).filter(
    (item) => item.listings > 0
  );
  const ordered = [...items].reverse();
  const colors = ordered.map((item) => {
    if (item.name === state.filters.neighbourhood) {
      return COLORS.terracotta;
    }
    return item.listings > items[0]?.listings * 0.5
      ? COLORS.tealDeep
      : COLORS.tealSoft;
  });
  state.charts.main = new Chart(el.mainChart, {
    type: "bar",
    data: {
      labels: ordered.map((item) => item.name),
      datasets: [
        {
          data: ordered.map((item) => item.listings),
          backgroundColor: colors,
          borderRadius: 4,
          borderSkipped: false,
          maxBarThickness: 16
        }
      ]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => `${formatNumber(context.parsed.x)} alojamientos`,
            afterLabel: (context) =>
              `Precio medio ${formatMoney(ordered[context.dataIndex]?.avg_price)}`
          }
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: "rgba(226, 223, 213, 0.55)" },
          border: { display: false },
          ticks: {
            precision: 0,
            font: { size: 8 },
            callback: (value) => compactFormatter.format(value)
          }
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            autoSkip: false,
            font: { size: 8 },
            callback: (value, index) => {
              const label = ordered[index]?.name || value;
              return label.length > 18 ? `${label.slice(0, 17)}…` : label;
            }
          }
        }
      }
    }
  });
  const top = items[0];
  const share = top && data.kpis.listings ? (top.listings / data.kpis.listings) * 100 : 0;
  el.mainChartFoot.textContent = top
    ? `${top.name} concentra el ${formatPercent(share)} de la oferta filtrada · ${formatNumber(
        items.length
      )} ${items.length === 1 ? "barrio" : "barrios"} con actividad`
    : "Sin alojamientos para los filtros seleccionados.";
}

function renderReviews() {
  if (!state.reviews) {
    return;
  }
  const overall = state.reviews.overall;
  el.sentPositive.textContent = formatPercent(overall.positive_pct);
  el.sentNegative.textContent = formatPercent(overall.negative_pct);
  el.sentNeutral.textContent = formatPercent(overall.neutral_pct);
  renderReviewChart();
}

function renderReviewChart() {
  const data = state.reviews;
  if (!data || typeof Chart === "undefined") {
    return;
  }
  if (state.charts.reviews) {
    state.charts.reviews.destroy();
    state.charts.reviews = null;
  }
  const isTopics = state.reviewTab === "topics";
  el.reviewChartWrap.classList.toggle("is-tall", !isTopics);
  if (data.sample_size === 0) {
    el.reviewChartFoot.textContent = "Sin reseñas para esta combinación de filtros.";
    return;
  }
  if (isTopics) {
    renderTopicChart(data);
  } else {
    renderZoneChart(data);
  }
}

function renderTopicChart(data) {
  const keywords = [...data.keywords].sort((a, b) => a.mentions - b.mentions);
  state.charts.reviews = new Chart(el.reviewChart, {
    type: "bar",
    data: {
      labels: keywords.map((item) => item.label),
      datasets: [
        {
          label: "Positivas",
          data: keywords.map((item) => item.positive),
          backgroundColor: COLORS.green,
          borderRadius: 3
        },
        {
          label: "Negativas",
          data: keywords.map((item) => item.negative),
          backgroundColor: COLORS.red,
          borderRadius: 3
        },
        {
          label: "Neutras",
          data: keywords.map((item) => item.neutral),
          backgroundColor: COLORS.neutral,
          borderRadius: 3
        }
      ]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) =>
              `${context.dataset.label}: ${formatNumber(context.parsed.x)}`,
            afterBody: (items) => {
              const item = keywords[items[0].dataIndex];
              return `${formatNumber(item.mentions)} menciones en la muestra`;
            }
          }
        }
      },
      scales: {
        x: {
          stacked: true,
          beginAtZero: true,
          grid: { color: "rgba(226, 223, 213, 0.55)" },
          border: { display: false },
          ticks: {
            precision: 0,
            font: { size: 8 },
            callback: (value) => compactFormatter.format(value)
          }
        },
        y: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 9, weight: "600" }, autoSkip: false }
        }
      }
    }
  });
  el.reviewChartFoot.textContent = `${formatNumber(
    data.sample_size
  )} reseñas analizadas · frecuencia y tono de los temas detectados`;
}

function renderZoneChart(data) {
  const zones = (data.by_neighbourhood || []).filter((item) => item.reviews > 0);
  const ordered = [...zones].reverse();
  const zoneLookup = new Map(data.by_neighbourhood.map((item) => [item.name, item]));
  state.charts.reviews = new Chart(el.reviewChart, {
    type: "bar",
    data: {
      labels: ordered.map((item) => item.name),
      datasets: [
        {
          label: "Positivas",
          data: ordered.map((item) => item.positive),
          backgroundColor: COLORS.green,
          borderRadius: 3
        },
        {
          label: "Negativas",
          data: ordered.map((item) => item.negative),
          backgroundColor: COLORS.red,
          borderRadius: 3
        },
        {
          label: "Neutras",
          data: ordered.map((item) => item.neutral),
          backgroundColor: COLORS.neutral,
          borderRadius: 3
        }
      ]
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) =>
              `${context.dataset.label}: ${formatNumber(context.parsed.x)}`,
            afterBody: (items) => {
              const zone = zoneLookup.get(ordered[items[0].dataIndex]?.name);
              if (!zone) {
                return "";
              }
              const sign = zone.score > 0 ? "+" : "";
              return `Índice de sentimiento: ${sign}${formatDecimal(
                zone.score,
                1
              )} puntos`;
            }
          }
        }
      },
      scales: {
        x: {
          stacked: true,
          beginAtZero: true,
          grid: { color: "rgba(226, 223, 213, 0.55)" },
          border: { display: false },
          ticks: {
            precision: 0,
            font: { size: 8 },
            callback: (value) => compactFormatter.format(value)
          }
        },
        y: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: {
            autoSkip: false,
            font: { size: 8 },
            callback: (value, index) => {
              const label = ordered[index]?.name || value;
              return label.length > 18 ? `${label.slice(0, 17)}…` : label;
            }
          }
        }
      }
    }
  });
  el.reviewChartFoot.textContent = `${formatNumber(
    data.sample_size
  )} reseñas · ${formatPeriod(data.date_range)} · zonas ordenadas por volumen`;
}

function applyNeighbourhoodFilter(name) {
  state.filters.neighbourhood = name;
  el.neighbourhoodFilter.value = name;
  focusNeighbourhood(name);
  scheduleRefresh(60);
}

function focusNeighbourhood(name) {
  const layer = state.geoLayers.get(name);
  if (state.map && layer) {
    state.map.fitBounds(layer.getBounds(), {
      padding: [36, 36],
      maxZoom: 14,
      animate: true
    });
  }
}

function fitAllNeighbourhoods() {
  if (state.map && state.geoLayer) {
    state.map.fitBounds(state.geoLayer.getBounds(), {
      padding: [28, 28],
      maxZoom: 13,
      animate: false
    });
  }
}

function toggleSidePanel() {
  if (!el.workspace || !el.sidePanelToggle) {
    return;
  }
  const hidden = el.workspace.classList.toggle("is-side-hidden");
  el.sidePanelToggle.setAttribute("aria-pressed", String(hidden));
  el.sidePanelToggle.setAttribute(
    "aria-label",
    hidden ? "Mostrar panel de datos" : "Ocultar panel de datos"
  );
  el.sidePanelToggle.setAttribute(
    "title",
    hidden ? "Mostrar panel de datos" : "Ocultar panel de datos"
  );
  const refresh = () => {
    if (state.map) {
      state.map.invalidateSize();
    }
  };
  window.requestAnimationFrame(refresh);
  window.setTimeout(refresh, 280);
}

function resetFilters() {
  state.filters = {
    neighbourhood: "",
    roomType: "",
    priceMin: null,
    priceMax: null
  };
  el.neighbourhoodFilter.value = "";
  el.roomTypeFilter.value = "";
  el.priceMinSlider.value = "0";
  el.priceMaxSlider.value = "1000";
  updatePriceRangeUI();
  fitAllNeighbourhoods();
  scheduleRefresh(40);
}

function setStatus(mode, text) {
  if (el.statusPill) {
    el.statusPill.classList.remove(
      "is-connecting",
      "is-online",
      "is-updating",
      "is-error"
    );
    el.statusPill.classList.add(`is-${mode}`);
  }
  if (el.statusText) {
    el.statusText.textContent = text;
  }
}

function showLoading(title, detail) {
  el.loadingTitle.textContent = title;
  el.loadingDetail.textContent = detail;
  el.retryButton.hidden = true;
  el.loadingScreen.classList.remove("is-hidden");
}

function hideLoading() {
  el.loadingScreen.classList.add("is-hidden");
}

function showLoadError() {
  el.loadingTitle.textContent = "No se pudo conectar";
  el.loadingDetail.textContent = `Verifica que el backend esté activo en ${API_BASE_URL} y vuelve a intentarlo.`;
  el.retryButton.hidden = false;
  el.loadingScreen.classList.remove("is-hidden");
}

function stopLoadingHints() {
  state.loadingTimers.forEach((timer) => window.clearTimeout(timer));
  state.loadingTimers = [];
}

function showToast(message) {
  window.clearTimeout(state.toastTimer);
  el.toast.textContent = message;
  el.toast.classList.add("is-visible");
  state.toastTimer = window.setTimeout(() => {
    el.toast.classList.remove("is-visible");
  }, 4200);
}

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: "always"
  }).format(Number(value));
}

function formatDecimal(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: "always"
  }).format(Number(value));
}

function formatPercent(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }
  return `${formatDecimal(value, digits)} %`;
}

function formatDeltaPct(value) {
  let num = Number(value);
  if (num === 0 || Object.is(num, -0)) {
    num = 0;
  }
  const fixed = num.toFixed(1);
  const sign = num > 0 ? "+" : "";
  return `${sign}${fixed} % vs. media Málaga`;
}

function badgeClass(pct) {
  const num = Number(pct);
  if (num > 0) {
    return "is-up";
  }
  if (num < 0) {
    return "is-down";
  }
  return "is-flat";
}

function deltaBadgeHtml(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "";
  }
  return `<span class="delta-badge ${badgeClass(value)}">${escapeHtml(
    formatDeltaPct(Number(value))
  )}</span>`;
}

function formatMoney(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }
  return `${numberFormatter.format(Math.round(Number(value)))} $`;
}

function formatClusterCount(value) {
  if (value >= 1000) {
    return `${formatDecimal(value / 1000, value >= 10000 ? 0 : 1)}k`;
  }
  return String(value);
}

function formatPeriod(range) {
  if (!range || !range[0] || !range[1]) {
    return "periodo disponible";
  }
  return `${monthFormatter.format(new Date(`${range[0]}T00:00:00`))} — ${monthFormatter.format(
    new Date(`${range[1]}T00:00:00`)
  )}`;
}

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

document.addEventListener("DOMContentLoaded", () => {
  cacheElements();
  configureCharts();
  wireEvents();
  initMap();
  bootstrap();
});
