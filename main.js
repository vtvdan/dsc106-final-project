/* CMIP6 gridded warming explorer. All views share the processed model ensemble. */
"use strict";

const SCENARIOS = {
  ssp126: "SSP1-2.6 · Low emissions",
  ssp245: "SSP2-4.5 · Intermediate emissions",
  ssp585: "SSP5-8.5 · High emissions",
};
const FIRST_COLOR = "#286b80";
const SECOND_COLOR = "#ae472e";
const SCENARIO_COLORS = { ssp126: FIRST_COLOR, ssp245: "#b58327", ssp585: SECOND_COLOR };
const element = (id) => document.getElementById(id);
// Order two scenario keys from lower to higher emissions.
const orderedScenarios = (first, second) => {
  const order = Object.keys(SCENARIOS);
  return order.indexOf(first) <= order.indexOf(second) ? [first, second] : [second, first];
};
function setScenarioText(target, text) {
  const pattern = /SSP1-2\.6 · Low emissions|SSP2-4\.5 · Intermediate emissions|SSP5-8\.5 · High emissions|low emissions|high emissions/gi;
  const parts = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(document.createTextNode(text.slice(lastIndex, match.index)));
    const label = document.createElement("span");
    const value = match[0].toLowerCase();
    label.className = `scenario-mention ${value.includes("ssp2") ? "scenario-medium" : value.includes("high emissions") ? "scenario-high" : "scenario-low"}`;
    label.textContent = match[0];
    parts.push(label);
    lastIndex = match.index + match[0].length;
  }
  parts.push(document.createTextNode(text.slice(lastIndex)));
  target.replaceChildren(...parts);
}
const signed = (value) =>
  `${value > -0.05 ? "+" : "-"}${Math.abs(value).toFixed(1)} °C`;
const bandLabel = (latitude) =>
  `${Math.abs(latitude) - 2.5}-${Math.abs(latitude) + 2.5}°${latitude >= 0 ? "N" : "S"}`;
const bandFor = (latitude) =>
  Math.max(-87.5, Math.min(87.5, Math.floor((latitude + 90) / 5) * 5 - 87.5));

async function start() {
  try {
    if (!window.d3 || !window.topojson)
      throw new Error("The chart libraries could not load from the CDN.");
    const [rows, topology, metadata] = await Promise.all([
      d3.csv("data/cmip6_gridded_zonal.csv", d3.autoType),
      d3.json("data/land-110m.json"),
      d3.json("data/cmip6_grid_metadata.json"),
    ]);
    const grid = {};
    await Promise.all(
      Object.keys(SCENARIOS).map(async (scenario) => {
        const file = metadata.files[scenario];
        const buffer = await d3.buffer(`data/${file.name}`);
        if (buffer.byteLength !== file.bytes)
          throw new Error(`Incomplete grid data for ${scenario}`);
        const view = new DataView(buffer);
        const values = new Int16Array(buffer.byteLength / 2);
        for (let index = 0; index < values.length; index++)
          values[index] = view.getInt16(index * 2, true);
        grid[scenario] = values;
      }),
    );
    initialize(
      rows,
      topojson.feature(topology, topology.objects.land),
      metadata,
      grid,
    );
  } catch (error) {
    element("error").hidden = false;
    element("error").textContent =
      `The explorer could not load. Open this page through a local HTTP server or GitHub Pages and check that its data folder and the CDN links are available. ${error.message}`;
    element("window-label").textContent = "Projections unavailable";
  }
}

function initialize(rows, land, metadata, grid) {
  const contextProjection = d3.geoOrthographic()
    .translate([200, 200]).scale(145).rotate([95, -15]).clipAngle(90);
  const contextPath = d3.geoPath(contextProjection);
  const contextLand = d3.select("#context-globe-land").append("path")
    .datum(land)
    .attr("d", contextPath)
    .attr("fill", "#b86b50")
    .attr("stroke", "#965440")
    .attr("stroke-width", 0.6);
  const contextGrid = d3.select("#context-globe-graticule").append("path")
    .datum(d3.geoGraticule().step([30, 30])())
    .attr("d", contextPath);
  function rotateContextGlobe(dx, dy) {
    const rotation = contextProjection.rotate();
    contextProjection.rotate([
      rotation[0] + dx,
      Math.max(-90, Math.min(90, rotation[1] - dy)),
      0,
    ]);
    contextLand.attr("d", contextPath);
    contextGrid.attr("d", contextPath);
  }
  const contextMotionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let contextVisible = !("IntersectionObserver" in window);
  let contextDragging = false;
  let contextResumeAt = 0;
  let contextFrame = null;
  let contextLastFrame = null;
  function stopContextSpin() {
    if (contextFrame !== null) cancelAnimationFrame(contextFrame);
    contextFrame = null;
    contextLastFrame = null;
  }
  function startContextSpin() {
    if (contextFrame !== null || !contextVisible || document.hidden || contextMotionPreference.matches) return;
    contextFrame = requestAnimationFrame(function tick(time) {
      contextFrame = null;
      if (!contextVisible || document.hidden || contextMotionPreference.matches) {
        contextLastFrame = null;
        return;
      }
      if (!contextDragging && time >= contextResumeAt && contextLastFrame !== null)
        rotateContextGlobe(Math.min(time - contextLastFrame, 50) * 0.004, 0);
      contextLastFrame = time;
      contextFrame = requestAnimationFrame(tick);
    });
  }
  d3.select("#context-globe")
    .call(d3.drag()
      .on("start", () => { contextDragging = true; })
      .on("drag", (event) => rotateContextGlobe(event.dx * 0.6, event.dy * 0.6))
      .on("end", () => {
        contextDragging = false;
        contextResumeAt = performance.now() + 2500;
        contextLastFrame = null;
        startContextSpin();
      }));
  if ("IntersectionObserver" in window) {
    const contextObserver = new IntersectionObserver((entries) => {
      contextVisible = entries.some((entry) => entry.isIntersecting);
      if (contextVisible) startContextSpin();
      else stopContextSpin();
    });
    contextObserver.observe(element("context-globe"));
  } else {
    startContextSpin();
  }
  contextMotionPreference.addEventListener("change", () => {
    if (contextMotionPreference.matches) stopContextSpin();
    else startContextSpin();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopContextSpin();
    else startContextSpin();
  });
  window.addEventListener("pagehide", stopContextSpin);
  window.addEventListener("pageshow", startContextSpin);
  const displayResolution = 5;
  const sourceColumns = metadata.shape[2];
  const sourceCellCount = metadata.shape[1] * sourceColumns;
  const longitudeCount = sourceColumns / 2;
  const latitudeCount = metadata.shape[1] / 2;
  const cellCount = latitudeCount * longitudeCount;
  const cells = d3.range(cellCount).map((index) => {
    const row = Math.floor(index / longitudeCount),
      column = index % longitudeCount;
    const south = metadata.latEdges[row * 2],
      north = metadata.latEdges[row * 2 + 2];
    const west = metadata.lonEdges[column * 2],
      east = metadata.lonEdges[column * 2 + 2];
    return {
      south,
      north,
      west,
      east,
      lat: (south + north) / 2,
      lon: (west + east) / 2,
    };
  });
  const coordinateLabel = (value, positive, negative) =>
    `${Math.abs(value).toFixed(2)}°${value >= 0 ? positive : negative}`;
  const cellLabel = (index) =>
    `${coordinateLabel(cells[index].lat, "N", "S")}, ${coordinateLabel(cells[index].lon, "E", "W")}`;
  const cellAt = (latitude, longitude) => {
    const row = Math.max(
      0,
      Math.min(latitudeCount - 1, Math.floor((latitude + 90) / displayResolution)),
    );
    const column = Math.max(
      0,
      Math.min(
        longitudeCount - 1,
        Math.floor((longitude + 180) / displayResolution),
      ),
    );
    return row * longitudeCount + column;
  };
  const additionalCities = [
    { name: "Lagos, Nigeria", short: "Lagos", lat: 6.52, lon: 3.38 },
    { name: "Nairobi, Kenya", short: "Nairobi", lat: -1.29, lon: 36.82 },
    { name: "São Paulo, Brazil", short: "São Paulo", lat: -23.55, lon: -46.63 },
    { name: "Delhi, India", short: "Delhi", lat: 28.61, lon: 77.21 },
    { name: "Buenos Aires, Argentina", short: "Buenos Aires", lat: -34.60, lon: -58.38 },
    { name: "Johannesburg, South Africa", short: "Johannesburg", lat: -26.20, lon: 28.05 },
    { name: "Beijing, China", short: "Beijing", lat: 39.90, lon: 116.40 },
    { name: "Moscow, Russia", short: "Moscow", lat: 55.76, lon: 37.62 },
    { name: "Bogotá, Colombia", short: "Bogotá", lat: 4.71, lon: -74.07 },
    { name: "Caracas, Venezuela", short: "Caracas", lat: 10.48, lon: -66.90 },
    { name: "Mexico City, Mexico", short: "Mexico City", lat: 19.43, lon: -99.13 },
    { name: "Anchorage, USA", short: "Anchorage", lat: 61.22, lon: -149.90 },
    { name: "Seattle / Vancouver, USA / Canada", short: "Seattle / Vancouver", lat: 47.61, lon: -122.33, sharedCell: true, markerCity: "Seattle", sharedCities: "Seattle and Vancouver" },
    { name: "Dubai, United Arab Emirates", short: "Dubai", lat: 25.20, lon: 55.27 },
    { name: "Tokyo, Japan", short: "Tokyo", lat: 35.68, lon: 139.69 },
    { name: "Mumbai, India", short: "Mumbai", lat: 19.08, lon: 72.88 },
    { name: "Cairo, Egypt", short: "Cairo", lat: 30.04, lon: 31.24 },
    { name: "Paris, France", short: "Paris", lat: 48.86, lon: 2.35 },
    { name: "Rio de Janeiro, Brazil", short: "Rio de Janeiro", lat: -22.91, lon: -43.17 },
    { name: "Reykjavík, Iceland", short: "Reykjavík", lat: 64.15, lon: -21.94 },
    { name: "Jakarta, Indonesia", short: "Jakarta", lat: -6.21, lon: 106.85 },
    { name: "Miami, USA", short: "Miami", lat: 25.76, lon: -80.19 },
    { name: "Ho Chi Minh City, Vietnam", short: "Ho Chi Minh City", lat: 10.82, lon: 106.63 },
    { name: "Madrid, Spain", short: "Madrid", lat: 40.42, lon: -3.70 },
    { name: "Istanbul, Türkiye", short: "Istanbul", lat: 41.01, lon: 28.98 },
    { name: "Shanghai, China", short: "Shanghai", lat: 31.23, lon: 121.47 },
    { name: "Honolulu, USA", short: "Honolulu", lat: 21.31, lon: -157.86 },
    { name: "Seoul, South Korea", short: "Seoul", lat: 37.57, lon: 126.98 },
    { name: "Cape Town, South Africa", short: "Cape Town", lat: -33.92, lon: 18.42 },
    { name: "Perth, Australia", short: "Perth", lat: -31.95, lon: 115.86 },
    { name: "Melbourne, Australia", short: "Melbourne", lat: -37.81, lon: 144.96 },
    { name: "Manila, Philippines", short: "Manila", lat: 14.60, lon: 120.98 },
    { name: "Toronto, Canada", short: "Toronto", lat: 43.65, lon: -79.38 },
    { name: "Dakar, Senegal", short: "Dakar", lat: 14.72, lon: -17.47 },
    { name: "San Francisco / San Jose, USA", short: "San Francisco / San Jose", lat: 37.77, lon: -122.42, sharedCell: true, markerCity: "San Francisco", sharedCities: "San Francisco and San Jose" },
    { name: "Berlin, Germany", short: "Berlin", lat: 52.52, lon: 13.41 },
    { name: "Stockholm, Sweden", short: "Stockholm", lat: 59.33, lon: 18.07 },
    { name: "Vienna, Austria", short: "Vienna", lat: 48.21, lon: 16.37 },
    { name: "Rome, Italy", short: "Rome", lat: 41.90, lon: 12.50 },
    { name: "Chicago, USA", short: "Chicago", lat: 41.88, lon: -87.63 },
    { name: "Kyiv, Ukraine", short: "Kyiv", lat: 50.45, lon: 30.52 },
    { name: "Houston, USA", short: "Houston", lat: 29.76, lon: -95.37 },
    { name: "Salt Lake City, USA", short: "Salt Lake City", lat: 40.76, lon: -111.89 },
    { name: "Lima, Peru", short: "Lima", lat: -12.05, lon: -77.04 },
    { name: "Cusco, Peru", short: "Cusco", lat: -13.53, lon: -71.97 },
    { name: "La Paz, Bolivia", short: "La Paz", lat: -16.50, lon: -68.15 },
    { name: "Santiago, Chile", short: "Santiago", lat: -33.45, lon: -70.67 },
    { name: "Brasília, Brazil", short: "Brasília", lat: -15.79, lon: -47.88 },
    { name: "Casablanca, Morocco", short: "Casablanca", lat: 33.57, lon: -7.59 },
    { name: "Astana, Kazakhstan", short: "Astana", lat: 51.17, lon: 71.43 },
    { name: "Kabul, Afghanistan", short: "Kabul", lat: 34.53, lon: 69.17 },
    { name: "Tehran, Iran", short: "Tehran", lat: 35.69, lon: 51.39 },
    { name: "Baghdad, Iraq", short: "Baghdad", lat: 33.31, lon: 44.37 },
    { name: "Taipei, Taiwan", short: "Taipei", lat: 25.03, lon: 121.57 },
    { name: "Auckland, New Zealand", short: "Auckland", lat: -36.85, lon: 174.76 },
    { name: "Guangzhou, China", short: "Guangzhou", lat: 23.13, lon: 113.26 },
    { name: "Dhaka, Bangladesh", short: "Dhaka", lat: 23.81, lon: 90.41 },
    { name: "Riyadh, Saudi Arabia", short: "Riyadh", lat: 24.71, lon: 46.68 },
    { name: "Calgary, Canada", short: "Calgary", lat: 51.05, lon: -114.07 },
    { name: "Atlanta, USA", short: "Atlanta", lat: 33.75, lon: -84.39 },
    { name: "Washington, D.C., USA", short: "Washington, D.C.", lat: 38.91, lon: -77.04 },
    { name: "Minneapolis / St. Paul, USA", short: "Minneapolis / St. Paul", lat: 44.98, lon: -93.27, sharedCell: true, markerCity: "Minneapolis", sharedCities: "Minneapolis and St. Paul" },
    { name: "Oklahoma City, USA", short: "Oklahoma City", lat: 35.47, lon: -97.52 },
    { name: "Guadalajara, Mexico", short: "Guadalajara", lat: 20.67, lon: -103.35 },
    { name: "Monterrey, Mexico", short: "Monterrey", lat: 25.69, lon: -100.32 },
    { name: "Glasgow, UK", short: "Glasgow", lat: 55.86, lon: -4.25 },
    { name: "Oslo, Norway", short: "Oslo", lat: 59.91, lon: 10.75 },
    { name: "Helsinki, Finland", short: "Helsinki", lat: 60.17, lon: 24.94 },
    { name: "Algiers, Algeria", short: "Algiers", lat: 36.75, lon: 3.06 },
    { name: "Nuuk, Greenland", short: "Nuuk", lat: 64.18, lon: -51.72 },
    { name: "Havana, Cuba", short: "Havana", lat: 23.11, lon: -82.37 },
    { name: "Panama City, Panama", short: "Panama City", lat: 8.98, lon: -79.52 },
    { name: "Guatemala City, Guatemala", short: "Guatemala City", lat: 14.63, lon: -90.51 },
    { name: "Addis Ababa, Ethiopia", short: "Addis Ababa", lat: 9.03, lon: 38.75 },
  ];
  const cities = [...metadata.cities, ...additionalCities].map((city) => ({
    ...city,
    ...(city.name === "San Diego, USA" ? {name: "Los Angeles / San Diego, USA", short: "Los Angeles / San Diego", sharedCell: true, markerCity: "San Diego", sharedCities: "Los Angeles and San Diego"} : {}),
    ...(city.name === "New York, USA" ? {name: "New York City, USA", short: "New York City"} : {}),
    cell: cellAt(city.lat, city.lon),
  }));
  const smoothed = {};
  for (const scenario of Object.keys(SCENARIOS)) {
    const values = new Float32Array(metadata.years.length * cellCount);
    for (let yearIndex = 0; yearIndex < metadata.years.length; yearIndex++) {
      const first = Math.max(0, yearIndex - 2),
        last = Math.min(85, yearIndex + 2);
      for (let cell = 0; cell < cellCount; cell++) {
        const row = Math.floor(cell / longitudeCount), column = cell % longitudeCount;
        let sum = 0, totalWeight = 0;
        for (let subRow = 0; subRow < 2; subRow++) {
          const sourceRow = row * 2 + subRow;
          const radians = Math.PI / 180;
          const weight = Math.sin(metadata.latEdges[sourceRow + 1] * radians) - Math.sin(metadata.latEdges[sourceRow] * radians);
          for (let subColumn = 0; subColumn < 2; subColumn++) {
            const sourceCell = sourceRow * sourceColumns + column * 2 + subColumn;
            for (let windowYear = first; windowYear <= last; windowYear++)
              sum += grid[scenario][windowYear * sourceCellCount + sourceCell] * weight;
            totalWeight += weight * (last - first + 1);
          }
        }
        values[yearIndex * cellCount + cell] =
          sum * metadata.scale / totalWeight;
      }
    }
    smoothed[scenario] = values;
  }
  const gridAverage = (scenario, cell, year) =>
    smoothed[scenario][(year - 2015) * cellCount + cell];

  // Individual models (5° grids, loaded after the page is interactive) let the
  // page show how far apart the three models are.
  const modelNames = Object.keys(metadata.models ?? {});
  const yearCount = metadata.years.length;
  const smoothTime = (values, perYear) => {
    const output = new Float32Array(values.length);
    for (let yearIndex = 0; yearIndex < yearCount; yearIndex++) {
      const first = Math.max(0, yearIndex - 2), last = Math.min(yearCount - 1, yearIndex + 2);
      for (let index = 0; index < perYear; index++) {
        let sum = 0;
        for (let windowYear = first; windowYear <= last; windowYear++)
          sum += values[windowYear * perYear + index];
        output[yearIndex * perYear + index] = sum / (last - first + 1);
      }
    }
    return output;
  };
  const modelSmoothed = {};
  const modelSpread = {};
  let modelStatus = metadata.modelFiles ? "loading" : "unavailable";
  async function loadModelData() {
    if (modelStatus !== "loading") return;
    try {
      const [, rows, columns] = metadata.modelShape;
      if (rows * columns !== cellCount) throw new Error("Unexpected model grid shape");
      await Promise.all(Object.entries(metadata.modelFiles).flatMap(([scenario, files]) =>
        Object.entries(files).map(async ([model, file]) => {
          const buffer = await d3.buffer(`data/${file.name}`);
          if (buffer.byteLength !== file.bytes)
            throw new Error(`Incomplete model data for ${model} ${scenario}`);
          const view = new DataView(buffer);
          const values = new Float32Array(buffer.byteLength / 2);
          for (let index = 0; index < values.length; index++)
            values[index] = view.getInt16(index * 2, true) * metadata.scale;
          (modelSmoothed[scenario] ??= {})[model] = smoothTime(values, cellCount);
        })));
      for (const scenario of Object.keys(SCENARIOS)) {
        const grids = modelNames.map((model) => modelSmoothed[scenario][model]);
        const spread = new Float32Array(grids[0].length);
        for (let index = 0; index < spread.length; index++) {
          let low = Infinity, high = -Infinity;
          for (const values of grids) {
            if (values[index] < low) low = values[index];
            if (values[index] > high) high = values[index];
          }
          spread[index] = high - low;
        }
        modelSpread[scenario] = spread;
      }
      modelStatus = "ready";
    } catch (error) {
      console.error(error);
      modelStatus = "error";
    }
    draw();
  }
  // Each model's value for one scenario and year at a cell, or averaged over a latitude band.
  const modelValuesAt = (scenario, year, cell = selectedCell, latitude = selectedLatitude) => {
    if (modelStatus !== "ready") return null;
    const offset = (year - 2015) * cellCount;
    return modelNames.map((model) => {
      const values = modelSmoothed[scenario][model];
      if (cell !== null) return values[offset + cell];
      const row = Math.round((latitude + 87.5) / displayResolution);
      let sum = 0;
      for (let column = 0; column < longitudeCount; column++)
        sum += values[offset + row * longitudeCount + column];
      return sum / longitudeCount;
    });
  };
  const rowAreaWeights = d3.range(latitudeCount).map((row) =>
    Math.sin(metadata.latEdges[row * 2 + 2] * Math.PI / 180) - Math.sin(metadata.latEdges[row * 2] * Math.PI / 180));
  const selectedValue = (scenario, year) =>
    selectedCell === null
      ? average(scenario, selectedLatitude, year)
      : gridAverage(scenario, selectedCell, year);

  const latitudes = Array.from(new Set(rows.map((row) => row.lat))).sort(
    d3.ascending,
  );
  const years = d3.range(2015, 2101);
  const data = d3.rollup(
    rows,
    (values) => values[0].warming,
    (row) => row.scenario,
    (row) => row.lat,
    (row) => row.year,
  );
  if (
    rows.length !==
      Object.keys(SCENARIOS).length * years.length * latitudes.length ||
    rows.some((row) => !Number.isFinite(row.warming))
  ) {
    throw new Error(
      "The projection table is incomplete or contains invalid values.",
    );
  }
  // Shorten the centered window at the record's boundaries instead of repeating years
  const average = (scenario, latitude, year) =>
    d3.mean(
      d3.range(Math.max(2015, year - 2), Math.min(2100, year + 2) + 1),
      (currentYear) => data.get(scenario).get(latitude).get(currentYear),
    );
  const areaWeights = latitudes.map((latitude) =>
    Math.cos((latitude * Math.PI) / 180),
  );
  const globalAverage = (scenario, year) =>
    d3.sum(
      latitudes,
      (latitude, index) =>
        average(scenario, latitude, year) * areaWeights[index],
    ) / d3.sum(areaWeights);
  const lateAverage = (scenario, latitude) =>
    d3.mean(d3.range(2081, 2101), (year) =>
      data.get(scenario).get(latitude).get(year),
    );
  const extrema = Object.fromEntries(
    Object.keys(SCENARIOS).map((scenario) => {
      const ranked = [...latitudes].sort(
        (a, b) => lateAverage(scenario, a) - lateAverage(scenario, b),
      );
      return [scenario, { slow: ranked[0], fast: ranked[ranked.length - 1] }];
    }),
  );

  const lateGlobal = (scenario) =>
    d3.sum(
      latitudes,
      (latitude, index) => lateAverage(scenario, latitude) * areaWeights[index],
    ) / d3.sum(areaWeights);
  const { fast: topBand, slow: bottomBand } = extrema.ssp585;
  const topLate = lateAverage("ssp585", topBand);
  setScenarioText(element("takeaway-text"),
    `In 2081-2100 under ${SCENARIOS.ssp585}, ${bandLabel(topBand)} warms ${signed(topLate)}, about ${(topLate / lateGlobal("ssp585")).toFixed(1)} times the global average of ${signed(lateGlobal("ssp585"))}. The ${bandLabel(bottomBand)} band warms ${signed(lateAverage("ssp585", bottomBand))}. Under ${SCENARIOS.ssp126}, ${bandLabel(topBand)} warms ${signed(lateAverage("ssp126", topBand))} and ${bandLabel(bottomBand)} warms ${signed(lateAverage("ssp126", bottomBand))}. The shared color scale makes the contrast between regions and futures easier to see. The emissions path we choose determines how large that gap becomes.`);

  const colorMinimum = Math.min(-1, Math.floor(metadata.range[0]));
  const colorMaximum = Math.max(18, Math.ceil(metadata.range[1]));
  const color = d3
    .scaleLinear()
    .domain([colorMinimum, 0, 2, 5, 10, colorMaximum])
    .range(["#709bb7", "#f1f2f0", "#f3ce65", "#ed923b", "#c84b34", "#702c35"])
    .clamp(true);
  let year = 2090;
  let selectedLatitude = bandFor(cities[3].lat);
  let selectedCity = cities[3];
  let selectedCell = selectedCity.cell;
  let timer = null;
  let trendRevealed = false;

  for (const id of ["scenario-left", "scenario-right", "globe-scenario-left", "globe-scenario-right"]) {
    for (const [value, label] of Object.entries(SCENARIOS)) {
      const option = new Option(label, value);
      option.style.color = SCENARIO_COLORS[value];
      option.style.backgroundColor = "#fff";
      element(id).add(option);
    }
  }
  element("scenario-left").value = "ssp126";
  element("scenario-right").value = "ssp585";
  const countryFlags = {
    "Afghanistan": "af", "Algeria": "dz", "Argentina": "ar", "Australia": "au", "Austria": "at", "Bangladesh": "bd", "Bolivia": "bo", "Brazil": "br", "Canada": "ca",
    "Chile": "cl", "China": "cn", "Colombia": "co", "Cuba": "cu", "Egypt": "eg", "Ethiopia": "et", "Finland": "fi", "France": "fr", "Germany": "de", "Greenland": "gl", "Guatemala": "gt",
    "Iceland": "is", "India": "in", "Indonesia": "id", "Iran": "ir", "Iraq": "iq", "Italy": "it", "Japan": "jp",
    "Kazakhstan": "kz", "Kenya": "ke", "Mexico": "mx", "Morocco": "ma", "New Zealand": "nz", "Nigeria": "ng", "Norway": "no", "Panama": "pa", "Peru": "pe", "Philippines": "ph",
    "Russia": "ru", "Saudi Arabia": "sa", "Senegal": "sn", "Singapore": "sg", "South Africa": "za",
    "South Korea": "kr", "Spain": "es", "Sweden": "se", "Taiwan": "tw", "Türkiye": "tr", "UK": "gb", "Ukraine": "ua",
    "United Arab Emirates": "ae", "USA": "us", "Venezuela": "ve", "Vietnam": "vn",
  };
  function fillCityLabel(target, city) {
    target.replaceChildren();
    if (!city) {
      target.textContent = "Choose a city…";
      return;
    }
    const countries = city.name.includes(", ") ? city.name.split(", ").at(-1).split(" / ") : [city.name];
    for (const country of countries) {
      if (!countryFlags[country]) continue;
      const flag = document.createElement("img");
      flag.className = "city-flag";
      flag.src = `https://flagcdn.com/w40/${countryFlags[country]}.png`;
      flag.alt = "";
      flag.referrerPolicy = "no-referrer";
      target.append(flag);
    }
    const name = document.createElement("span");
    name.textContent = city.name;
    target.append(name);
  }
  const cityOptions = cities.map((city, index) => ({city, index}))
    .sort((a, b) => a.city.name.localeCompare(b.city.name));
  for (const {city, index} of cityOptions) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "city-option";
    option.dataset.cityIndex = index;
    fillCityLabel(option, city);
    option.addEventListener("click", () => {
      showHover(null);
      selectCell(city.cell, city, true, true);
      element("city-menu").open = false;
      element("city-current").focus();
    });
    element("city-options").append(option);
  }
  function filterCities() {
    const query = element("city-search").value.trim().toLocaleLowerCase();
    let matches = 0;
    element("city-options").querySelectorAll("button").forEach((option) => {
      const visible = cities[Number(option.dataset.cityIndex)].name.toLocaleLowerCase().includes(query);
      option.hidden = !visible;
      if (visible) matches++;
    });
    element("city-no-results").hidden = matches > 0;
  }
  element("city-sort").addEventListener("change", (event) => {
    const byCountry = event.target.value === "country";
    const options = [...element("city-options").querySelectorAll("button")];
    const countryOf = (city) => city.name.includes(", ") ? city.name.split(", ").at(-1) : city.name;
    options.sort((a, b) => {
      const first = cities[Number(a.dataset.cityIndex)], second = cities[Number(b.dataset.cityIndex)];
      return (byCountry ? countryOf(first).localeCompare(countryOf(second)) : 0) || first.name.localeCompare(second.name);
    });
    element("city-options").append(...options);
  });
  element("city-search").addEventListener("input", filterCities);
  element("city-search").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const firstMatch = [...element("city-options").querySelectorAll("button")].find((option) => !option.hidden);
    if (firstMatch) {
      event.preventDefault();
      firstMatch.click();
    }
  });
  element("city-menu").addEventListener("toggle", () => {
    if (element("city-menu").open) {
      element("city-search").value = "";
      filterCities();
      element("city-search").focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!element("city-menu").contains(event.target)) element("city-menu").open = false;
  });
  element("city-menu").addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      element("city-menu").open = false;
      element("city-current").focus();
    }
  });
  fillCityLabel(element("city-current"), selectedCity);
  element("latitude").add(new Option("Choose a whole-band average…", ""));
  [...latitudes]
    .reverse()
    .forEach((latitude) =>
      element("latitude").add(
        new Option(bandLabel(latitude), String(latitude)),
      ),
    );

  function selectLocation(latitude, city = null) {
    cancelGlobeFlight();
    showHover(null);
    selectedLatitude = latitude;
    selectedCell = null;
    selectedCity = city;
    element("point-lat").value = "";
    element("point-lon").value = "";
    globeRotation = [globeRotation[0], -latitude, 0];
    globeZoom = 1;
    if (globeMode) updateGlobePixels();
    globeOverlayDirty = true;
    fillCityLabel(element("city-current"), city);
    draw();
  }

  function clearLocation() {
    cancelGlobeFlight();
    showHover(null);
    selectedLatitude = null;
    selectedCell = null;
    selectedCity = null;
    element("point-lat").value = "";
    element("point-lon").value = "";
    fillCityLabel(element("city-current"), null);
    globeOverlayDirty = true;
    draw();
  }

  function selectCell(cell, city = null, centerGlobe = false, animateGlobe = false) {
    cancelGlobeFlight();
    selectedCell = cell;
    selectedLatitude = bandFor(cells[cell].lat);
    selectedCity = city;
    const shouldAnimate = centerGlobe && animateGlobe && globeMode && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (centerGlobe && !shouldAnimate) {
      globeRotation = [-(city ? city.lon : cells[cell].lon), -(city ? city.lat : cells[cell].lat), 0];
      globeZoom = 1;
      if (globeMode) updateGlobePixels();
    }
    globeOverlayDirty = true;
    fillCityLabel(element("city-current"), city);
    draw();
    if (shouldAnimate) flyGlobeTo(city ? city.lon : cells[cell].lon, city ? city.lat : cells[cell].lat);
  }

  const globalSeries = Object.keys(SCENARIOS).map((scenario, index) => ({
    scenario,
    label: ["Low emissions", "Intermediate", "High emissions"][index],
    color: SCENARIO_COLORS[scenario],
    points: years.map((currentYear) => ({
      year: currentYear,
      value: globalAverage(scenario, currentYear),
    })),
  }));
  for (const entry of globalSeries) {
    const perModel = metadata.modelGlobal?.[entry.scenario];
    if (!perModel) continue;
    const modelSeries = Object.values(perModel).map((values) => smoothTime(Float32Array.from(values), 1));
    entry.range = years.map((currentYear, index) => ({
      year: currentYear,
      low: d3.min(modelSeries, (values) => values[index]),
      high: d3.max(modelSeries, (values) => values[index]),
    }));
  }
  const highRangeEnd = globalSeries[2].range?.[85];
  setScenarioText(element("global-story-insight"),
    `At the end of the century (2098-2100), the three-model global average reaches ${signed(globalSeries[0].points[85].value)} under low emissions and ${signed(globalSeries[2].points[85].value)} under high emissions.${highRangeEnd ? ` Under high emissions, the individual models range from ${signed(highRangeEnd.low)} to ${signed(highRangeEnd.high)}.` : ""}`);

  let globalRevealState = "waiting";
  function drawGlobalChart() {
    const svg = d3.select("#global-trend");
    const width = Math.max(300, Math.min(690, svg.node().clientWidth));
    const height = 370;
    const x = d3
      .scaleLinear()
      .domain([2015, 2100])
      .range([42, width - 100]);
    const highest = d3.max(globalSeries, (entry) =>
      d3.max(entry.range ?? entry.points, (point) => point.high ?? point.value));
    const yMaximum = Math.max(6, Math.ceil(highest / 2) * 2);
    const y = d3
      .scaleLinear()
      .domain([0, yMaximum])
      .range([height - 40, 30]);
    svg.attr("viewBox", `0 0 ${width} ${height}`);
    svg.selectAll("*").remove();
    svg
      .append("text")
      .attr("class", "chart-title")
      .attr("x", 42)
      .attr("y", 15)
      .text("Global warming (°C)");
    svg
      .append("g")
      .attr("class", "chart-grid")
      .attr("transform", "translate(42,0)")
      .call(
        d3
          .axisLeft(y)
          .tickValues(d3.range(0, yMaximum + 1, 2))
          .tickSize(-(width - 142))
          .tickPadding(10),
      );
    svg
      .append("g")
      .attr("class", "axis")
      .attr("transform", `translate(0,${height - 40})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues(
            width < 450 ? [2015, 2050, 2100] : [2015, 2040, 2070, 2100],
          )
          .tickFormat(d3.format("d")),
      );
    const clip = svg.append("defs").append("clipPath")
      .attr("id", "global-reveal-clip")
      .append("rect")
      .attr("id", "global-reveal-clip-rect")
      .attr("x", 42).attr("y", 0).attr("height", height)
      .attr("data-final-width", width - 142)
      .attr("width", globalRevealState === "complete" ? width - 142 : 0);
    const plottedLines = svg.append("g").attr("clip-path", "url(#global-reveal-clip)");
    const endLabels = svg.append("g")
      .attr("class", "global-end-labels")
      .attr("opacity", globalRevealState === "complete" ? 1 : 0);
    const modelRange = d3
      .area()
      .x((point) => x(point.year))
      .y0((point) => y(point.low))
      .y1((point) => y(point.high));
    for (const series of globalSeries) {
      if (!series.range) continue;
      plottedLines
        .append("path")
        .datum(series.range)
        .attr("class", "model-range")
        .attr("d", modelRange)
        .attr("fill", series.color)
        .attr("fill-opacity", 0.13);
    }
    const line = d3
      .line()
      .x((point) => x(point.year))
      .y((point) => y(point.value));
    for (const series of globalSeries) {
      plottedLines
        .append("path")
        .datum(series.points)
        .attr("d", line)
        .attr("fill", "none")
        .attr("stroke", series.color)
        .attr("stroke-width", 2.5);
      const last = series.points[series.points.length - 1];
      endLabels
        .append("circle")
        .attr("cx", x(last.year))
        .attr("cy", y(last.value))
        .attr("r", 3)
        .attr("fill", series.color);
      const label = endLabels
        .append("text")
        .attr("class", "global-label")
        .attr("x", x(2100) + 9)
        .attr("y", y(last.value) - 4)
        .attr("fill", series.color);
      label.append("tspan").text(series.label);
      label
        .append("tspan")
        .attr("x", x(2100) + 9)
        .attr("dy", 17)
        .text(signed(last.value));
    }
    svg.attr(
      "aria-label",
      `Global average warming from 2015 to 2100. Endpoint averages for 2098-2100 are ${globalSeries.map((series) => series.label + " " + signed(series.points[85].value)).join(", ")}.`,
    );
  }
  function revealGlobalChart(animate = true) {
    if (globalRevealState !== "waiting") return;
    const svg = d3.select("#global-trend");
    const clip = svg.select("#global-reveal-clip-rect");
    const labels = svg.select(".global-end-labels");
    const finalWidth = Number(clip.attr("data-final-width"));
    if (!animate) {
      globalRevealState = "complete";
      clip.attr("width", finalWidth);
      labels.attr("opacity", 1);
      return;
    }
    globalRevealState = "playing";
    clip.transition().delay(350).duration(2000).ease(d3.easeLinear)
      .attr("width", finalWidth)
      .on("end", () => {
        globalRevealState = "complete";
        labels.transition().duration(180).attr("opacity", 1);
      });
  }

  const mapProjection = d3.geoEqualEarth().fitExtent(
    [
      [42, 24],
      [548, 250],
    ],
    { type: "Sphere" },
  );
  const rasterWidth = 1120,
    rasterHeight = 600;
  const pixelCells = new Int32Array(rasterWidth * rasterHeight).fill(-1);
  for (let row = 0; row < rasterHeight; row++) {
    for (let column = 0; column < rasterWidth; column++) {
      const point = mapProjection.invert([(column + 0.5) / 2, (row + 0.5) / 2]);
      if (
        point &&
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]) &&
        Math.abs(point[0]) <= 180 &&
        Math.abs(point[1]) <= 90
      ) {
        const projected = mapProjection(point);
        if (
          Math.abs(projected[0] - (column + 0.5) / 2) < 0.01 &&
          Math.abs(projected[1] - (row + 0.5) / 2) < 0.01
        )
          pixelCells[row * rasterWidth + column] = cellAt(point[1], point[0]);
      }
    }
  }
  const palette = new Uint8ClampedArray(
    (Math.round((colorMaximum - colorMinimum) * 100) + 1) * 4,
  );
  for (let index = 0; index < palette.length / 4; index++) {
    const rgb = d3.rgb(color(colorMinimum + index / 100));
    palette[index * 4] = rgb.r;
    palette[index * 4 + 1] = rgb.g;
    palette[index * 4 + 2] = rgb.b;
    palette[index * 4 + 3] = 255;
  }

  let hoveredCell = null;
  let hoveredCity = null;
  let hoverSource = null;
  let diffMode = "avoided";
  let showCities = true;
  let globeMode = false;
  let globeRotation = [0, -15, 0];
  const hoverRenderers = [];
  let mapView = {x: 0, y: 0, scale: 1};
  let coordinatePulseFrame = null;
  let coordinatePulseStrength = 0;
  function pulseCoordinateSelection(cell, startedAt, latitude = null) {
    if (coordinatePulseFrame !== null) cancelAnimationFrame(coordinatePulseFrame);
    coordinatePulseStrength = 0;
    document.querySelectorAll(".coordinate-selection-halo").forEach((path) => path.setAttribute("stroke-width", String(3 / Math.sqrt(mapView.scale))));
    document.querySelectorAll(".map-band-selection").forEach((band) => band.setAttribute("fill-opacity", "0.1"));
    const stillSelected = () => selectedCell === cell && (cell !== null || (latitude !== null && selectedLatitude === latitude));
    let lastScroll = window.scrollY;
    let stillSince = performance.now();
    function waitForScroll(now) {
      if (!stillSelected()) { coordinatePulseFrame = null; return; }
      if (Math.abs(window.scrollY - lastScroll) > 1) { lastScroll = window.scrollY; stillSince = now; }
      const target = globeMode ? element("globe-maps") : document.querySelector("#explorer > .maps");
      const rect = target.getBoundingClientRect();
      const visible = rect.top < window.innerHeight && rect.bottom > 0;
      if (visible && now - stillSince >= 150 && now - startedAt >= 250) {
        const pulseStart = now;
        let lastGlobeDraw = 0;
        function animatePulse(time) {
          const progress = Math.min((time - pulseStart) / 1000, 1);
          coordinatePulseStrength = stillSelected() ? Math.sin(Math.PI * progress) : 0;
          document.querySelectorAll(".coordinate-selection-halo").forEach((path) => {
            path.setAttribute("stroke-width", String((3 + 7 * coordinatePulseStrength) / Math.sqrt(mapView.scale)));
          });
          document.querySelectorAll(".map-band-selection").forEach((band) => band.setAttribute("fill-opacity", String(0.1 + 0.45 * coordinatePulseStrength)));
          if (globeMode && (time - lastGlobeDraw >= 50 || progress === 1 || !stillSelected())) {
            drawGlobes();
            lastGlobeDraw = time;
          }
          if (progress < 1 && stillSelected()) coordinatePulseFrame = requestAnimationFrame(animatePulse);
          else { coordinatePulseStrength = 0; coordinatePulseFrame = null; }
        }
        coordinatePulseFrame = requestAnimationFrame(animatePulse);
      } else if (now - startedAt < 2500) coordinatePulseFrame = requestAnimationFrame(waitForScroll);
      else coordinatePulseFrame = null;
    }
    coordinatePulseFrame = requestAnimationFrame(waitForScroll);
  }
  function applyMapView() {
    const transform = `translate(${mapView.x * 100}%, ${mapView.y * 100}%) scale(${mapView.scale})`;
    document.querySelectorAll(".map-frame canvas, .map-frame svg").forEach((node) => { node.style.transform = transform; });
    d3.selectAll(".flat-city-marker").attr("transform", (city) =>
      `translate(${mapProjection([city.lon, city.lat]).join(",")}) scale(${1 / mapView.scale})`);
    d3.selectAll(".map-selection-pointer").attr("transform", function () {
      return `translate(${this.dataset.x || 0},${this.dataset.y || 0}) scale(${1 / mapView.scale})`;
    });
    d3.selectAll(".coordinate-selection-halo").attr("stroke-width", (3 + 7 * coordinatePulseStrength) / Math.sqrt(mapView.scale));
    d3.selectAll(".map-selected-outline").attr("stroke-width", 1.4 / Math.sqrt(mapView.scale));
    d3.selectAll(".cell-hover-halo").attr("stroke-width", 4 / Math.sqrt(mapView.scale));
    d3.selectAll(".cell-hover-outline").attr("stroke-width", 1.8 / Math.sqrt(mapView.scale));
    document.querySelectorAll(".reset-map-zoom").forEach((button) => { button.disabled = mapView.scale === 1; });
  }
  function constrainMapView(x, y, scale) {
    return {x: Math.max(1 - scale, Math.min(0, x)), y: Math.max(1 - scale, Math.min(0, y)), scale};
  }
  document.querySelectorAll(".reset-map-zoom").forEach((button) => button.addEventListener("click", () => {
    mapView = {x: 0, y: 0, scale: 1};
    showHover(null);
    applyMapView();
  }));
  function cellOutline(index) {
    const cell = cells[index];
    const points = [];
    for (let step = 0; step <= 5; step++)
      points.push([cell.west + step * displayResolution / 5, cell.north]);
    for (let step = 1; step <= 5; step++)
      points.push([cell.east, cell.north - step * displayResolution / 5]);
    for (let step = 1; step <= 5; step++)
      points.push([cell.east - step * displayResolution / 5, cell.south]);
    for (let step = 1; step <= 5; step++)
      points.push([cell.west, cell.south + step * displayResolution / 5]);
    return d3.line()(points.map((point) => mapProjection(point))) + "Z";
  }
  function showHover(index, event, city = null) {
    hoveredCell = index;
    if (hoveredCity !== city) globeOverlayDirty = true;
    hoveredCity = city;
    hoverRenderers.forEach((render) => render());
    const tooltip = element("map-tooltip");
    tooltip.hidden = index === null;
    if (index === null) {
      element("hover-readout").textContent = "Hover over a location to compare its warming across both futures.";
      return;
    }
    const left = element("scenario-left").value,
      right = element("scenario-right").value;
    const difference = gridAverage(right, index, year) - globalAverage(right, year);
    element("hover-readout").textContent = `${city ? city.name + " · " : ""}${cellLabel(index)} · ${SCENARIOS[left]}: ${signed(gridAverage(left, index, year))} · ${SCENARIOS[right]}: ${signed(gridAverage(right, index, year))}`;
    const globalComparison = Math.abs(difference) < 0.05
      ? "Within 0.1 °C of the second future's global average"
      : `${Math.abs(difference).toFixed(1)} °C ${difference >= 0 ? "above" : "below"} the second future's global average`;
    const makeTooltipText = (tag, className, value) => {
      const node = document.createElement(tag);
      node.className = className;
      node.textContent = value;
      return node;
    };
    const title = makeTooltipText("div", "tooltip-title", city ? city.name : cellLabel(index));
    const subtitle = city ? makeTooltipText("div", "tooltip-coordinate", cellLabel(index)) : null;
    const scenarioRow = (scenario, className) => {
      const row = makeTooltipText("div", `tooltip-row ${className}`, "");
      row.style.setProperty("--scenario-color", SCENARIO_COLORS[scenario]);
      row.append(makeTooltipText("span", "tooltip-scenario", SCENARIOS[scenario]), makeTooltipText("strong", "tooltip-value", signed(gridAverage(scenario, index, year))));
      return row;
    };
    const extraRows = [];
    if (hoverSource === "map-diff") {
      const [low, high] = orderedScenarios(left, right);
      if (diffMode === "avoided") {
        extraRows.push(makeTooltipText("div", "tooltip-comparison tooltip-emphasis",
          low === high
            ? "Both futures are the same scenario"
            : `Warming avoided: ${signed(gridAverage(high, index, year) - gridAverage(low, index, year))}`));
      } else {
        const values = modelValuesAt(right, year, index);
        extraRows.push(makeTooltipText("div", "tooltip-comparison tooltip-emphasis",
          values
            ? `Models differ by ${(d3.max(values) - d3.min(values)).toFixed(1)} °C (second future)`
            : "Loading individual model data…"));
        if (values)
          extraRows.push(makeTooltipText("div", "tooltip-coordinate",
            modelNames.map((model, modelIndex) => `${model} ${signed(values[modelIndex])}`).join(" · ")));
      }
    }
    tooltip.replaceChildren(title, ...(subtitle ? [subtitle] : []), scenarioRow(left, "tooltip-first"), scenarioRow(right, "tooltip-second"), ...(extraRows.length ? extraRows : [makeTooltipText("div", "tooltip-comparison", globalComparison)]), makeTooltipText("div", "tooltip-action", "Click to select this 5° cell"));
    if (event) {
      tooltip.style.left =
        Math.max(8, Math.min(event.clientX + 14, window.innerWidth - tooltip.offsetWidth - 8)) +
        "px";
      tooltip.style.top =
        Math.max(8, Math.min(event.clientY + 14, window.innerHeight - tooltip.offsetHeight - 8)) +
        "px";
    }
  }

  function makeMap(id) {
    const svg = d3.select(`#${id}`);
    const canvas = element(`${id}-raster`);
    const context = canvas.getContext("2d");
    canvas.width = 1120;
    canvas.height = 600;
    context.scale(2, 2);
    const projection = mapProjection;
    const path = d3.geoPath(projection);
    const clipId = `${id}-clip`;
    svg
      .append("defs")
      .append("clipPath")
      .attr("id", clipId)
      .append("path")
      .datum({ type: "Sphere" })
      .attr("d", path);
    const globe = svg.append("g").attr("clip-path", `url(#${clipId})`);
    const image = context.createImageData(rasterWidth, rasterHeight);
    const frameColors = new Uint16Array(cellCount);
    globe
      .append("path")
      .datum(d3.geoGraticule().step([5, 5]).precision(2.5)())
      .attr("d", path)
      .attr("fill", "none")
      .attr("stroke", "#34251e")
      .attr("stroke-opacity", 0.13)
      .attr("stroke-width", 0.35)
      .attr("pointer-events", "none");
    globe
      .append("path")
      .datum(d3.geoGraticule().step([90, 30])())
      .attr("d", path)
      .attr("fill", "none")
      .attr("stroke", "#fff")
      .attr("stroke-opacity", 0.24)
      .attr("stroke-width", 0.5);
    globe
      .append("path")
      .datum(land)
      .attr("d", path)
      .attr("fill", "none")
      .attr("stroke", "#3e443e")
      .attr("stroke-width", 0.65)
      .attr("stroke-opacity", 0.75);
    const bandSelection = globe
      .append("rect")
      .attr("class", "map-band-selection")
      .attr("x", 0)
      .attr("width", 560)
      .attr("fill", "#fff")
      .attr("fill-opacity", 0.1)
      .attr("stroke", "#302724")
      .attr("stroke-width", 1.4)
      .attr("vector-effect", "non-scaling-stroke");
    const hitArea = globe
      .append("rect")
      .attr("class", "map-hit")
      .attr("width", 560)
      .attr("height", 300)
      .attr("fill", "transparent")
      .on("click", (event) => {
        const point = projection.invert(d3.pointer(event, svg.node()));
        if (point && Number.isFinite(point[0]) && Number.isFinite(point[1]))
          selectCell(cellAt(point[1], point[0]), null, true);
      });
    hitArea.on("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      const point = projection.invert(d3.pointer(event, svg.node()));
      hoverSource = id;
      if (point && Number.isFinite(point[0]) && Number.isFinite(point[1]))
        showHover(cellAt(point[1], point[0]), event);
    });
    const selectionHalo = globe.append("path")
      .attr("class", "coordinate-selection-halo")
      .attr("fill", "none").attr("stroke", "#fff").attr("stroke-width", 3)
      .attr("vector-effect", "non-scaling-stroke").attr("pointer-events", "none");
    const selectionOutline = globe.append("path")
      .attr("class", "map-selected-outline")
      .attr("fill", "none").attr("stroke", "#302724").attr("stroke-width", 1.4)
      .attr("vector-effect", "non-scaling-stroke").attr("pointer-events", "none");
    const hoverHalo = globe
      .append("path")
      .attr("class", "cell-hover-halo")
      .attr("fill", "none")
      .attr("stroke", "#fff")
      .attr("stroke-width", 4)
      .attr("vector-effect", "non-scaling-stroke")
      .attr("pointer-events", "none");
    const hoverOutline = globe
      .append("path")
      .attr("class", "cell-hover-outline")
      .attr("fill", "#fff")
      .attr("fill-opacity", 0.25)
      .attr("stroke", "#612e20")
      .attr("stroke-width", 1.8)
      .attr("vector-effect", "non-scaling-stroke")
      .attr("pointer-events", "none");
    hoverRenderers.push(() => {
      const outline = hoveredCell === null ? null : cellOutline(hoveredCell);
      hoverHalo.attr("d", outline);
      hoverOutline.attr("d", outline);
    });
    svg
      .on("click", (event) => { if (event.target === svg.node()) clearLocation(); })
      .on("pointerleave", () => showHover(null))
      .on("pointermove", (event) => {
        if (event.target === svg.node()) showHover(null);
      });
    const cityMarks = svg
      .append("g")
      .selectAll("g")
      .data(cities)
      .join("g")
      .attr("class", "flat-city-marker")
      .attr(
        "transform",
        (city) => `translate(${projection([city.lon, city.lat]).join(",")})`,
      )
      .style("cursor", "pointer")
      .on("click", (event, city) => {
        event.stopPropagation();
        selectCell(city.cell, city, true);
      })
      .on("pointermove", (event, city) => {
        hoverSource = id;
        if (event.pointerType !== "touch") showHover(city.cell, event, city);
      });
    cityMarks.append("circle").attr("r", 9).attr("fill", "transparent");
    const dots = cityMarks
      .append("circle")
      .attr("r", 3)
      .attr("stroke-width", 1.2);
    const cityLabels = cityMarks
      .append("text")
      .attr("class", "city-label")
      .attr("display", "none")
      .attr("pointer-events", "none")
      .attr("x", (city) => (city.lon > 140 ? -7 : 7))
      .attr("y", -6)
      .attr("text-anchor", (city) => (city.lon > 140 ? "end" : "start"))
      .text((city) => city.short);
    hoverRenderers.push(() => cityLabels.attr("display", (city) => city === hoveredCity ? null : "none"));
    cityMarks
      .append("title")
      .text(
        (city) =>
          city.sharedCell
            ? `${city.name}. Marker located at ${city.markerCity}; both cities share this 5° cell.`
            : `${city.name}. Select the 5° grid cell containing this city.`,
      );
    svg
      .append("path")
      .datum({ type: "Sphere" })
      .attr("d", path)
      .attr("fill", "none")
      .attr("stroke", "#b6ab9d")
      .attr("pointer-events", "none");
    const guides = svg
      .append("g")
      .attr("class", "map-coordinate-guides")
      .attr("pointer-events", "none");
    const latitudeLabel = (value) =>
      value === 0 ? "0°" : `${Math.abs(value)}°${value > 0 ? "N" : "S"}`;
    const longitudeLabel = (value) =>
      value === 0 ? "0°" : `${Math.abs(value)}°${value > 0 ? "E" : "W"}`;
    for (const latitude of [-90, -60, -30, 0, 30, 60, 90]) {
      const [x, y] = projection([-180, latitude]);
      guides
        .append("line")
        .attr("x1", x - 4)
        .attr("x2", x)
        .attr("y1", y)
        .attr("y2", y);
      guides
        .append("text")
        .attr("x", x - 7)
        .attr("y", y + 3)
        .attr("text-anchor", "end")
        .text(latitudeLabel(latitude));
    }
    for (const longitude of [-180, -90, 0, 90, 180]) {
      const [x, y] = projection([longitude, -90]);
      guides
        .append("line")
        .attr("x1", x)
        .attr("x2", x)
        .attr("y1", y + 2)
        .attr("y2", y + 7);
      guides
        .append("text")
        .attr("x", x)
        .attr("y", y + 20)
        .attr("text-anchor", "middle")
        .text(longitudeLabel(longitude));
    }
    guides
      .append("text")
      .attr("x", 12)
      .attr("y", 13)
      .attr("class", "coordinate-axis-title")
      .text("Latitude");
    guides
      .append("text")
      .attr("x", 280)
      .attr("y", 295)
      .attr("text-anchor", "middle")
      .attr("class", "coordinate-axis-title")
      .text("Longitude");
    const selectionPointer = svg.append("g")
      .attr("class", "map-selection-pointer")
      .attr("pointer-events", "none");
    const selectionPointerBox = selectionPointer.append("rect").attr("x", -95).attr("y", -9).attr("width", 86).attr("height", 18).attr("rx", 3);
    const selectionPointerArrow = selectionPointer.append("path").attr("d", "M 0 0 L -7 -4 L -7 4 Z");
    const selectionPointerText = selectionPointer.append("text").attr("x", -90).attr("y", 3.5);
    // `layer` lets a map show something other than warming: {frame, palette, minimum, label}.
    // A layer with no frame (data still loading) is painted a neutral gray.
    return (scenario, layer = null) => {
      const frame = layer
        ? layer.frame
        : smoothed[scenario].subarray((year - 2015) * cellCount, (year - 2014) * cellCount);
      const colors = layer ? layer.palette : palette;
      const minimum = layer ? layer.minimum : colorMinimum;
      for (let cell = 0; cell < cellCount; cell++)
        frameColors[cell] = frame ? Math.max(
          0,
          Math.min(
            colors.length / 4 - 1,
            Math.round((frame[cell] - minimum) * 100),
          ),
        ) : 0;
      for (let pixel = 0; pixel < pixelCells.length; pixel++) {
        const cell = pixelCells[pixel];
        if (cell < 0) continue;
        const paletteIndex = frameColors[cell] * 4;
        const imageIndex = pixel * 4;
        image.data[imageIndex] = frame ? colors[paletteIndex] : 232;
        image.data[imageIndex + 1] = frame ? colors[paletteIndex + 1] : 228;
        image.data[imageIndex + 2] = frame ? colors[paletteIndex + 2] : 221;
        image.data[imageIndex + 3] = 255;
      }
      context.putImageData(image, 0, 0);
      const selectedShape = selectedCell === null ? null : cellOutline(selectedCell);
      selectionHalo.attr("d", selectedShape);
      selectionOutline.attr("d", selectedShape);
      const hasSelection = selectedCell !== null || selectedLatitude !== null;
      bandSelection.attr("display", selectedCell === null && hasSelection ? null : "none");
      const top = projection([0, (selectedLatitude ?? 0) + 2.5])[1];
      bandSelection
        .attr("y", top)
        .attr("height", projection([0, (selectedLatitude ?? 0) - 2.5])[1] - top);
      const selectedLat = selectedCell === null ? (selectedLatitude ?? 0) : cells[selectedCell].lat;
      const [pointX, pointY] = projection([selectedCell === null ? -180 : cells[selectedCell].lon, selectedLat]);
      const labelOnRight = selectedCell === null || pointX <= 460;
      selectionPointerBox.attr("x", labelOnRight ? 9 : -95);
      selectionPointerArrow.attr("d", labelOnRight ? "M 0 0 L 7 -4 L 7 4 Z" : "M 0 0 L -7 -4 L -7 4 Z");
      selectionPointerText.attr("x", labelOnRight ? 14 : -90);
      const pointerX = pointX + (labelOnRight ? 4 : -4);
      const pointerY = Math.max(18, Math.min(260, pointY));
      selectionPointer.attr("data-x", pointerX).attr("data-y", pointerY)
        .attr("transform", `translate(${pointerX},${pointerY}) scale(${1 / mapView.scale})`);
      selectionPointer.attr("display", hasSelection ? null : "none");
      selectionPointerText.text(selectedCell === null ? `${bandLabel(selectedLatitude)} band` : `${coordinateLabel(selectedLat, "N", "S")} cell`);
      dots
        .attr("fill", (city) => (city === selectedCity ? "#302724" : "#fff"))
        .attr("stroke", (city) => (city === selectedCity ? "#fff" : "#302724"))
        .attr("r", (city) => (city === selectedCity ? 4.5 : 3));
      if (layer) svg.attr("aria-label", layer.label);
      else svg.attr(
        "aria-label",
        `${SCENARIOS[scenario]}, ${year}. ${hasSelection ? (selectedCell === null ? bandLabel(selectedLatitude) + " band" : cellLabel(selectedCell)) + " warming " + signed(selectedValue(scenario, year)) : "No location selected"}. Use city, latitude, and longitude controls to select a location.`,
      );
    };
  }

  const drawLeftMap = makeMap("map-left");
  const drawRightMap = makeMap("map-right");
  const drawDiffMap = makeMap("map-diff");
  for (const id of ["map-left", "map-right", "map-diff"]) {
    const svg = element(id);
    const frame = svg.parentElement;
    let drag = null;
    let suppressClick = false;
    svg.addEventListener("wheel", (event) => {
      const [x, y] = d3.pointer(event, svg);
      const pixelX = Math.floor(x * 2), pixelY = Math.floor(y * 2);
      if (pixelX < 0 || pixelX >= rasterWidth || pixelY < 0 || pixelY >= rasterHeight || pixelCells[pixelY * rasterWidth + pixelX] < 0) return;
      event.preventDefault();
      const rect = frame.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width;
      const py = (event.clientY - rect.top) / rect.height;
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 300 : event.deltaY;
      const scale = Math.max(1, Math.min(4, mapView.scale * Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.002)));
      const ratio = scale / mapView.scale;
      mapView = constrainMapView(px - (px - mapView.x) * ratio, py - (py - mapView.y) * ratio, scale);
      showHover(null);
      applyMapView();
    }, {passive: false});
    svg.addEventListener("pointerdown", (event) => {
      suppressClick = false;
      if (event.button !== 0 || mapView.scale === 1) return;
      drag = {x: event.clientX, y: event.clientY, view: {...mapView}, moved: false};
    });
    svg.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) <= 4) return;
      if (!drag.moved) { drag.moved = true; svg.setPointerCapture(event.pointerId); showHover(null); }
      const rect = frame.getBoundingClientRect();
      mapView = constrainMapView(drag.view.x + dx / rect.width, drag.view.y + dy / rect.height, drag.view.scale);
      applyMapView();
    });
    svg.addEventListener("pointerup", () => { if (drag?.moved) suppressClick = true; drag = null; });
    svg.addEventListener("pointercancel", () => { drag = null; });
    svg.addEventListener("click", (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
  applyMapView();
  const globeProjection = d3.geoOrthographic().scale(137).translate([280, 150]).clipAngle(90);
  let globeZoom = 1;
  let globeInteracting = false;
  let globeSettleTimer = null;
  // Render the data at half resolution, while keeping coastlines sharp.
  const globeWidth = 280, globeHeight = 150;
  const globePixels = new Int32Array(globeWidth * globeHeight);
  const globeRaster = document.createElement("canvas");
  globeRaster.width = globeWidth;
  globeRaster.height = globeHeight;
  const globeRasterContext = globeRaster.getContext("2d");
  const globeImage = globeRasterContext.createImageData(globeWidth, globeHeight);
  const globeOverlay = document.createElement("canvas");
  globeOverlay.width = 560; globeOverlay.height = 300;
  const globeOverlayContext = globeOverlay.getContext("2d");
  const cellGraticule = d3.geoGraticule().step([5, 5]).precision(2.5)();
  let globeOverlayDirty = true;
  let globeFrameRequest = null;
  let globeFlightFrame = null;
  function cancelGlobeFlight() {
    if (globeFlightFrame !== null) cancelAnimationFrame(globeFlightFrame);
    globeFlightFrame = null;
    globeInteracting = false;
  }
  function flyGlobeTo(longitude, latitude) {
    const startRotation = [...globeRotation];
    const startZoom = globeZoom;
    const targetLongitude = -longitude;
    const longitudeDelta = ((targetLongitude - startRotation[0] + 540) % 360 + 360) % 360 - 180;
    let startTime = null;
    clearTimeout(globeSettleTimer);
    globeInteracting = true;
    function frame(time) {
      if (startTime === null) startTime = time;
      const progress = Math.min((time - startTime) / 900, 1);
      const eased = progress * progress * (3 - 2 * progress);
      globeRotation = [startRotation[0] + longitudeDelta * eased, startRotation[1] + (-latitude - startRotation[1]) * eased, 0];
      globeZoom = startZoom + (1 - startZoom) * eased;
      updateGlobePixels();
      drawGlobes();
      if (progress < 1) globeFlightFrame = requestAnimationFrame(frame);
      else {
        globeFlightFrame = null;
        globeInteracting = false;
        globeOverlayDirty = true;
        drawGlobes();
      }
    }
    globeFlightFrame = requestAnimationFrame(frame);
  }
  function updateGlobePixels() {
    globeProjection.rotate(globeRotation).scale(137 * globeZoom);
    globeOverlayDirty = true;
    for (let y = 0; y < globeHeight; y++) for (let x = 0; x < globeWidth; x++) {
      const screenX = 2 * x + 1, screenY = 2 * y + 1;
      let cell = -1;
      if ((screenX - 280) ** 2 + (screenY - 150) ** 2 <= (137 * globeZoom) ** 2) {
        const point = globeProjection.invert([screenX, screenY]);
        if (point) cell = cellAt(point[1], point[0]);
      }
      globePixels[y * globeWidth + x] = cell;
    }
  }
  function renderGlobe(side, scenario) {
    const canvas = element(`globe-${side}`), ctx = canvas.getContext("2d");
    const image = globeImage;
    image.data.fill(0);
    const frame = smoothed[scenario].subarray((year - 2015) * cellCount, (year - 2014) * cellCount);
    for (let i = 0; i < globePixels.length; i++) {
      const cell = globePixels[i];
      if (cell < 0) continue;
      const p = Math.max(0, Math.min(palette.length / 4 - 1, Math.round((frame[cell] - colorMinimum) * 100))) * 4;
      const offset = i * 4;
      const inBand = selectedCell === null && selectedLatitude !== null && Math.abs(cells[cell].lat - selectedLatitude) < 0.01;
      const bandHighlight = 0.30 + 0.35 * coordinatePulseStrength;
      image.data[offset] = inBand ? Math.round(palette[p] * (1 - bandHighlight) + 255 * bandHighlight) : palette[p];
      image.data[offset + 1] = inBand ? Math.round(palette[p + 1] * (1 - bandHighlight) + 255 * bandHighlight) : palette[p + 1];
      image.data[offset + 2] = inBand ? Math.round(palette[p + 2] * (1 - bandHighlight) + 255 * bandHighlight) : palette[p + 2];
      image.data[offset + 3] = 255;
    }
    globeRasterContext.putImageData(image, 0, 0);
    ctx.clearRect(0, 0, 560, 300);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(globeRaster, 0, 0, 560, 300);
    if (globeOverlayDirty) {
    const ctx = globeOverlayContext;
    ctx.clearRect(0, 0, 560, 300);
    globeProjection.precision(globeInteracting ? 2 : 0.7);
    const path = d3.geoPath(globeProjection, ctx);
    ctx.beginPath(); path(cellGraticule); ctx.strokeStyle = "rgba(52,37,30,0.16)"; ctx.lineWidth = 0.45; ctx.stroke();
    ctx.beginPath(); path(land); ctx.strokeStyle = "#3e443e"; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.beginPath(); path({type: "Sphere"}); ctx.strokeStyle = "#8e7465"; ctx.lineWidth = 1.2; ctx.stroke();
    const center = [-globeRotation[0], -globeRotation[1]];
    const visible = (point) => d3.geoDistance(point, center) < Math.PI / 2 - 0.02;
    const addLabel = (point, text, selected, showName) => {
      if (!text || !visible(point)) return;
      const [x, y] = globeProjection(point);
      if (x < 5 || x > 555 || y < 10 || y > 295) return;
      ctx.font = "bold 11px system-ui";
      ctx.beginPath(); ctx.arc(x, y, selected ? 4.5 : 3, 0, 2 * Math.PI);
      ctx.fillStyle = selected ? "#302724" : "#fff"; ctx.fill();
      ctx.strokeStyle = selected ? "#fff" : "#302724"; ctx.lineWidth = 1.2; ctx.stroke();
      if (showName) {
        const labelX = text === "São Paulo" ? x - ctx.measureText(text).width - 6 : x + 6;
        ctx.lineWidth = 3; ctx.strokeStyle = "#fffaf4"; ctx.strokeText(text, labelX, y - 5);
        ctx.fillStyle = "#302724"; ctx.fillText(text, labelX, y - 5);
      }
    };
    if (showCities) for (const city of cities) addLabel([city.lon, city.lat], city.short, city === selectedCity, globeZoom >= 1.5 || city === hoveredCity);
    globeOverlayDirty = false;
    }
    ctx.drawImage(globeOverlay, 0, 0);
    if (selectedCell === null && selectedLatitude !== null) {
      const path = d3.geoPath(globeProjection, ctx);
      for (const latitude of [selectedLatitude - 2.5, selectedLatitude + 2.5]) {
        const line = {type: "LineString", coordinates: d3.range(-180, 181, 2).map((longitude) => [longitude, latitude])};
        ctx.beginPath(); path(line);
        ctx.strokeStyle = "white"; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = "#302724"; ctx.lineWidth = 1.4; ctx.stroke();
      }
    }
    const highlight = hoveredCell === null ? selectedCell : hoveredCell;
    if (highlight !== null) {
      const c = cells[highlight];
      if (d3.geoDistance([c.lon, c.lat], [-globeRotation[0], -globeRotation[1]]) < Math.PI / 2) {
        const boundary = {type: "LineString", coordinates: [[c.west,c.south],[c.east,c.south],[c.east,c.north],[c.west,c.north],[c.west,c.south]]};
        ctx.beginPath(); d3.geoPath(globeProjection, ctx)(boundary);
        ctx.strokeStyle = "white"; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = "#612e20"; ctx.lineWidth = 1.4; ctx.stroke();
      }
    }
    if (coordinatePulseStrength > 0 && selectedCell !== null) {
      const c = cells[selectedCell];
      if (d3.geoDistance([c.lon, c.lat], [-globeRotation[0], -globeRotation[1]]) < Math.PI / 2) {
        const boundary = {type: "LineString", coordinates: [[c.west,c.south],[c.east,c.south],[c.east,c.north],[c.west,c.north],[c.west,c.south]]};
        ctx.beginPath(); d3.geoPath(globeProjection, ctx)(boundary);
        ctx.strokeStyle = `rgba(255,255,255,${0.65 * coordinatePulseStrength})`;
        ctx.lineWidth = 3 + 7 * coordinatePulseStrength; ctx.stroke();
      }
    }
    if (selectedCell !== null || selectedLatitude !== null) {
      const point = selectedCell === null ? [-globeRotation[0], selectedLatitude] : [cells[selectedCell].lon, cells[selectedCell].lat];
      if (d3.geoDistance(point, [-globeRotation[0], -globeRotation[1]]) < Math.PI / 2) {
        const [x, y] = globeProjection(point);
        if (x >= 8 && x <= 552 && y >= 8 && y <= 292) {
          const label = selectedCell === null ? `${bandLabel(selectedLatitude)} band` : `${coordinateLabel(cells[selectedCell].lat, "N", "S")} cell`;
          ctx.font = "600 11px system-ui";
          const width = ctx.measureText(label).width + 12;
          const labelX = Math.max(4, Math.min(556 - width, x + 12));
          const labelY = Math.max(4, Math.min(276, y - 24));
          ctx.fillStyle = "#fffaf6"; ctx.fillRect(labelX, labelY, width, 19);
          ctx.strokeStyle = "#a67f6e"; ctx.lineWidth = 0.8; ctx.strokeRect(labelX, labelY, width, 19);
          ctx.fillStyle = "#302724"; ctx.fillText(label, labelX + 6, labelY + 13);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 7, y - 2); ctx.lineTo(x + 2, y - 7); ctx.closePath(); ctx.fillStyle = "#793c2c"; ctx.fill();
        }
      }
    }
  }
  function drawGlobes() {
    updateGlobeResetButtons();
    if (!globeMode) return;
    renderGlobe("left", element("scenario-left").value);
    renderGlobe("right", element("scenario-right").value);
  }
  function updateGlobeResetButtons() {
    const longitude = ((globeRotation[0] % 360) + 360) % 360;
    const atDefault = globeZoom === 1 && Math.min(longitude, 360 - longitude) < 0.01 && Math.abs(globeRotation[1] + 15) < 0.01;
    document.querySelectorAll(".reset-globe").forEach((button) => { button.disabled = atDefault; });
  }
  document.querySelectorAll(".reset-globe").forEach((button) => button.addEventListener("click", () => {
    cancelGlobeFlight();
    clearTimeout(globeSettleTimer);
    globeRotation = [0, -15, 0];
    globeZoom = 1;
    showHover(null);
    updateGlobePixels();
    drawGlobes();
  }));
  function scheduleGlobeRotation() {
    if (globeFrameRequest !== null) return;
    globeFrameRequest = requestAnimationFrame(() => {
      globeFrameRequest = null;
      if (!globeMode) return;
      updateGlobePixels();
      drawGlobes();
    });
  }
  function markGlobeInteraction() {
    globeInteracting = true;
    clearTimeout(globeSettleTimer);
    globeSettleTimer = setTimeout(() => {
      globeInteracting = false;
      globeOverlayDirty = true;
      drawGlobes();
    }, 180);
  }
  function globePoint(event, canvas) {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * 560 / rect.width;
    const y = (event.clientY - rect.top) * 300 / rect.height;
    if ((x - 280) ** 2 + (y - 150) ** 2 > (137 * globeZoom) ** 2) return null;
    return globeProjection.invert([x, y]);
  }
  function cityAtGlobePointer(event, canvas) {
    if (!showCities) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * 560 / rect.width;
    const y = (event.clientY - rect.top) * 300 / rect.height;
    return cities.find((candidate) => {
      if (d3.geoDistance([candidate.lon, candidate.lat], [-globeRotation[0], -globeRotation[1]]) >= Math.PI / 2) return false;
      const position = globeProjection([candidate.lon, candidate.lat]);
      return Math.hypot(position[0] - x, position[1] - y) < 9;
    });
  }
  for (const side of ["left", "right"]) {
    const canvas = element(`globe-${side}`);
    let start = null, moved = false;
    canvas.addEventListener("pointerdown", (event) => {
      if (!globePoint(event, canvas)) { clearLocation(); return; }
      cancelGlobeFlight();
      start = [event.clientX, event.clientY, ...globeRotation]; moved = false;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (start) {
        const dx = event.clientX - start[0], dy = event.clientY - start[1];
        if (Math.hypot(dx, dy) > 3) moved = true;
        if (moved) {
          markGlobeInteraction();
          globeRotation = [start[2] + dx * 0.5 / globeZoom, Math.max(-90, Math.min(90, start[3] - dy * 0.5 / globeZoom)), 0];
          scheduleGlobeRotation();
        }
      } else {
        const point = globePoint(event, canvas);
        const city = point ? cityAtGlobePointer(event, canvas) || null : null;
        const nextCell = city ? city.cell : point ? cellAt(point[1], point[0]) : null;
        const changed = nextCell !== hoveredCell || city !== hoveredCity;
        hoverSource = null;
        showHover(nextCell, event, city);
        if (changed) drawGlobes();
      }
    });
    canvas.addEventListener("pointerup", (event) => {
      if (start && !moved) {
        const point = globePoint(event, canvas);
        if (point) {
          const city = cityAtGlobePointer(event, canvas);
          if (city) selectCell(city.cell, city);
          else selectCell(cellAt(point[1], point[0]));
        }
      }
      start = null;
    });
    canvas.addEventListener("pointercancel", () => { start = null; });
    canvas.addEventListener("pointerleave", () => { if (!start) { showHover(null); drawGlobes(); } });
    canvas.addEventListener("wheel", (event) => {
      if (!globePoint(event, canvas)) return;
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 300 : event.deltaY;
      changeGlobeZoom(globeZoom * Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.002));
    }, {passive: false});
    canvas.addEventListener("keydown", (event) => {
      if (event.key === "+" || event.key === "=") { event.preventDefault(); changeGlobeZoom(globeZoom * 1.25); }
      else if (event.key === "-") { event.preventDefault(); changeGlobeZoom(globeZoom / 1.25); }
      else if (event.key === "0") { event.preventDefault(); changeGlobeZoom(1); }
    });
  }
  function setGlobeView(enabled) {
    cancelGlobeFlight();
    globeMode = enabled;
    document.querySelector("#explorer > .maps").hidden = enabled;
    element("globe-maps").hidden = !enabled;
    element("flat-view").setAttribute("aria-pressed", String(!enabled));
    element("globe-view").setAttribute("aria-pressed", String(enabled));
    element("view-help").textContent = enabled ? "Drag to rotate; scroll over a globe to zoom. Click to select a cell. Keyboard: +, −, 0 to reset." : "Scroll over a map to zoom; drag to pan. Click a cell to select it.";
    showHover(null);
    if (enabled) { updateGlobePixels(); drawGlobes(); }
  }
  element("flat-view").addEventListener("click", () => setGlobeView(false));
  element("globe-view").addEventListener("click", () => setGlobeView(true));
  document.querySelectorAll(".show-cities").forEach((toggle) => toggle.addEventListener("change", (event) => {
    showCities = event.target.checked;
    document.querySelectorAll(".show-cities").forEach((control) => { control.checked = showCities; });
    showHover(null);
    d3.selectAll(".flat-city-marker").attr("display", showCities ? null : "none");
    globeOverlayDirty = true;
    drawGlobes();
  }));
  function changeGlobeZoom(nextZoom) {
    cancelGlobeFlight();
    globeZoom = Math.max(1, Math.min(4, nextZoom));
    markGlobeInteraction();
    scheduleGlobeRotation();
  }
  const legend = d3
    .select("#legend")
    .attr(
      "aria-label",
      `Shared color scale from ${colorMinimum} to ${colorMaximum} degrees Celsius of warming`,
    );
  const gradient = legend
    .append("defs")
    .append("linearGradient")
    .attr("id", "warming-gradient");
  d3.range(0, 1.001, 0.02).forEach((position) =>
    gradient
      .append("stop")
      .attr("offset", `${position * 100}%`)
      .attr(
        "stop-color",
        color(colorMinimum + position * (colorMaximum - colorMinimum)),
      ),
  );
  legend
    .append("rect")
    .attr("x", 10)
    .attr("width", 400)
    .attr("height", 10)
    .attr("fill", "url(#warming-gradient)");
  legend
    .append("g")
    .attr("class", "axis")
    .attr("transform", "translate(0,10)")
    .call(
      d3
        .axisBottom(
          d3
            .scaleLinear()
            .domain([colorMinimum, colorMaximum])
            .range([10, 410]),
        )
        .tickValues([colorMinimum, 0, 5, 10, colorMaximum])
        .tickSize(4),
    );

  let gapRevealState = "waiting";
  function makeChart(id, height) {
    const svg = d3.select(`#${id}`);
    const margin = { left: 64, right: id === "trend" ? 128 : 30, top: 35, bottom: 45 };
    const x = d3
      .scaleLinear()
      .domain([2015, 2100])
      .range([margin.left, 1100 - margin.right]);
    const y = d3.scaleLinear().range([height - margin.bottom, margin.top]);
    svg
      .append("text")
      .attr("class", "chart-title")
      .attr("x", margin.left)
      .attr("y", 17)
      .text("Warming relative to 1995-2014 (°C)");
    const axis = svg
      .append("g")
      .attr("class", "axis")
      .attr("transform", `translate(0,${height - margin.bottom})`);
    const grid = svg
      .append("g")
      .attr("class", "chart-grid")
      .attr("transform", `translate(${margin.left},0)`);
    const firstBand = svg.append("path").attr("class", "model-range")
      .attr("fill", FIRST_COLOR).attr("fill-opacity", 0.14);
    const secondBand = svg.append("path").attr("class", "model-range")
      .attr("fill", SECOND_COLOR).attr("fill-opacity", 0.14);
    if (id === "trend")
      [firstBand, secondBand].forEach((band) => band.attr("clip-path", `url(#${id}-played-clip)`));
    const referencePath = svg
      .append("path")
      .attr("fill", "none")
      .attr("stroke", "#8f8580")
      .attr("stroke-width", 1.8)
      .attr("stroke-dasharray", "2 3");
    const firstPath = svg
      .append("path")
      .attr("fill", "none")
      .attr("stroke", FIRST_COLOR)
      .attr("stroke-width", 2.7);
    const secondPath = svg
      .append("path")
      .attr("fill", "none")
      .attr("stroke", SECOND_COLOR)
      .attr("stroke-width", 2.7)
      .attr("stroke-dasharray", "7 3");
    let playedClip = null, playedPaths = null, gapClip = null;
    if (id === "trend") {
      playedClip = svg.append("defs").append("clipPath")
        .attr("id", `${id}-played-clip`).append("rect")
        .attr("x", margin.left).attr("y", 0).attr("height", height);
      referencePath.attr("opacity", 0);
      firstPath.attr("opacity", 0);
      secondPath.attr("opacity", 0);
      playedPaths = [referencePath, firstPath, secondPath].map((path) =>
        path.clone(true).attr("opacity", 1).attr("clip-path", `url(#${id}-played-clip)`),
      );
    }
    if (id === "gap") {
      gapClip = svg.append("defs").append("clipPath")
        .attr("id", "gap-reveal-clip").append("rect")
        .attr("id", "gap-reveal-clip-rect")
        .attr("x", margin.left).attr("y", 0).attr("height", height)
        .attr("width", 0);
      firstPath.attr("clip-path", "url(#gap-reveal-clip)");
      secondPath.attr("clip-path", "url(#gap-reveal-clip)");
    }
    const marker = svg
      .append("line")
      .attr("y1", margin.top)
      .attr("y2", height - margin.bottom)
      .attr("stroke", "#637574")
      .attr("stroke-dasharray", "3 4");
    const firstDot = svg
      .append("circle")
      .attr("r", 4)
      .attr("fill", FIRST_COLOR)
      .attr("stroke", "#faf7f2")
      .attr("stroke-width", 1.5);
    const secondDot = svg
      .append("circle")
      .attr("r", 4)
      .attr("fill", SECOND_COLOR)
      .attr("stroke", "#faf7f2")
      .attr("stroke-width", 1.5);
    if (id === "gap") {
      [marker, firstDot, secondDot].forEach((item) => item.attr("class", "gap-reveal-marker"));
    }
    // Trend chart only: print where each path ends in 2100, once playback reaches it.
    const endLabels = id === "trend"
      ? [0, 1].map(() => {
        const group = svg.append("g").attr("class", "end-label").attr("display", "none");
        group.append("text").attr("class", "end-label-value").attr("x", 10);
        group.append("text").attr("class", "end-label-range").attr("x", 10).attr("dy", "1.25em");
        return group;
      })
      : null;
    const line = d3
      .line()
      .x((point) => x(point.year))
      .y((point) => y(point.value));
    const rangeArea = d3
      .area()
      .x((point) => x(point.year))
      .y0((point) => y(point.low))
      .y1((point) => y(point.high));
    // `ranges`, when given, is {first, second}: per-year {year, low, high} across the models.
    return (first, second, reference = [], ranges = null) => {
      if (id === "trend") {
        const firstColor = SCENARIO_COLORS[element("scenario-left").value];
        const secondColor = SCENARIO_COLORS[element("scenario-right").value];
        firstPath.attr("stroke", firstColor);
        secondPath.attr("stroke", secondColor);
        if (playedPaths) {
          playedPaths[1].attr("stroke", firstColor);
          playedPaths[2].attr("stroke", secondColor);
        }
        firstDot.attr("fill", firstColor);
        secondDot.attr("fill", secondColor);
        firstBand.attr("fill", firstColor);
        secondBand.attr("fill", secondColor);
      }
      const width = Math.max(320, Math.min(1100, svg.node().clientWidth));
      svg.attr("viewBox", `0 0 ${width} ${height}`);
      x.range([margin.left, width - margin.right]);
      axis.call(
        d3
          .axisBottom(x)
          .tickValues(
            width < 600
              ? [2015, 2050, 2100]
              : [2015, 2030, 2050, 2070, 2090, 2100],
          )
          .tickFormat(d3.format("d")),
      );
      const allPoints = [...first, ...second, ...reference];
      const rangePoints = ranges ? [...ranges.first, ...ranges.second] : [];
      const minimum = Math.min(0, d3.min(allPoints, (point) => point.value), d3.min(rangePoints, (point) => point.low) ?? 0);
      const maximum = Math.max(2, d3.max(allPoints, (point) => point.value), d3.max(rangePoints, (point) => point.high) ?? 0);
      y.domain([
        minimum < 0 ? Math.floor(minimum) : 0,
        Math.ceil(maximum * 1.12),
      ]).nice();
      grid.call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(-(width - margin.left - margin.right))
          .tickPadding(10),
      );
      referencePath
        .datum(reference)
        .attr("d", reference.length ? line : null);
      firstPath.datum(first).attr("d", line);
      secondPath.datum(second).attr("d", line);
      firstBand.datum(ranges?.first ?? []).attr("d", ranges ? rangeArea : null);
      secondBand.datum(ranges?.second ?? []).attr("d", ranges ? rangeArea : null);
      if (playedPaths) {
        playedClip.attr("width", trendRevealed ? Math.max(0, x(year) - margin.left) : 0);
        playedPaths[0].datum(reference).attr("d", reference.length ? line : null);
        playedPaths[1].datum(first).attr("d", line);
        playedPaths[2].datum(second).attr("d", line);
      }
      if (gapClip) {
        const finalWidth = width - margin.left - margin.right;
        gapClip.attr("data-final-width", finalWidth);
        if (gapRevealState !== "playing")
          gapClip.attr("width", gapRevealState === "complete" ? finalWidth : 0);
        svg.selectAll(".gap-reveal-marker").attr("display", gapRevealState === "complete" ? null : "none");
      }
      marker.attr("x1", x(year)).attr("x2", x(year));
      firstDot.attr("cx", x(year)).attr("cy", y(first[year - 2015].value));
      secondDot.attr("cx", x(year)).attr("cy", y(second[year - 2015].value));
      if (id === "trend") {
        marker.attr("display", trendRevealed ? null : "none");
        firstDot.attr("display", trendRevealed ? null : "none");
        secondDot.attr("display", trendRevealed ? null : "none");
        const showEnds = trendRevealed && year === 2100;
        const ends = [first, second].map((points, index) => {
          const range = ranges?.[index ? "second" : "first"]?.[85];
          return {value: points[85].value, range, y: y(points[85].value), height: range ? 30 : 16};
        });
        // Keep the two labels from overlapping when the paths end close together.
        const [lower, upper] = ends[0].y >= ends[1].y ? [ends[0], ends[1]] : [ends[1], ends[0]];
        lower.labelY = lower.y; upper.labelY = upper.y;
        const overlap = upper.labelY + upper.height + 2 - lower.labelY;
        if (overlap > 0) { upper.labelY -= overlap / 2; lower.labelY += overlap / 2; }
        endLabels.forEach((group, index) => {
          const end = ends[index];
          const color = index ? secondPath.attr("stroke") : firstPath.attr("stroke");
          group.attr("display", showEnds ? null : "none")
            .attr("transform", `translate(${x(2100)},${end.labelY})`);
          group.select(".end-label-value").attr("fill", color).attr("dy", "0.35em")
            .text(`${signed(end.value)}`);
          group.select(".end-label-range").attr("dy", "1.6em")
            .text(end.range ? `models ${signed(end.range.low).replace(" °C", "")} to ${signed(end.range.high).replace(" °C", "")}` : "");
        });
      }
    };
  }

  const drawTrend = makeChart("trend", 350);
  const drawGap = makeChart("gap", 320);
  function revealGapChart(animate = true) {
    if (gapRevealState !== "waiting") return;
    const clip = d3.select("#gap-reveal-clip-rect");
    const finalWidth = Number(clip.attr("data-final-width"));
    const showMarkers = () => d3.select("#gap").selectAll(".gap-reveal-marker").attr("display", null);
    if (!animate) {
      gapRevealState = "complete";
      clip.attr("width", finalWidth);
      showMarkers();
      return;
    }
    gapRevealState = "playing";
    clip.transition().delay(350).duration(2000).ease(d3.easeLinear)
      .attr("width", finalWidth)
      .on("end", () => {
        gapRevealState = "complete";
        showMarkers();
      });
  }
  const series = (scenario, latitude) =>
    years.map((currentYear) => ({
      year: currentYear,
      value: average(scenario, latitude, currentYear),
    }));

  // Section 04: warming avoided between the two chosen futures, or disagreement among models.
  const buildPalette = (scale, minimum, maximum) => {
    const colors = new Uint8ClampedArray((Math.round((maximum - minimum) * 100) + 1) * 4);
    for (let index = 0; index < colors.length / 4; index++) {
      const rgb = d3.rgb(scale(minimum + index / 100));
      colors.set([rgb.r, rgb.g, rgb.b, 255], index * 4);
    }
    return colors;
  };
  const diffLayers = {
    avoided: {
      title: "Warming avoided by the lower-emissions future (°C)",
      minimum: -2, maximum: 14, ticks: [-2, 0, 2, 4, 7, 10, 14],
      scale: d3.scaleLinear().domain([-2, 0, 1, 2, 4, 7, 14])
        .range(["#9c88b5", "#f4f2ec", "#d3e6df", "#93c4b7", "#4f978b", "#22665f", "#0f3d3b"]).clamp(true),
    },
    spread: {
      title: "Gap between the warmest and coolest model (°C)",
      minimum: 0, maximum: 10, ticks: [0, 1, 2, 4, 7, 10],
      scale: d3.scaleLinear().domain([0, 1, 2, 4, 7, 10])
        .range(["#f4f2ec", "#e4dbe9", "#c5aed6", "#9477b6", "#62448d", "#371f5c"]).clamp(true),
    },
  };
  for (const layer of Object.values(diffLayers))
    layer.palette = buildPalette(layer.scale, layer.minimum, layer.maximum);
  const diffFrame = new Float32Array(cellCount);
  let drawnDiffLegend = null;
  function drawDiffLegend(layer) {
    if (drawnDiffLegend === layer) return;
    drawnDiffLegend = layer;
    const svg = d3.select("#diff-legend");
    svg.selectAll("*").remove();
    const position = d3.scaleLinear().domain([layer.minimum, layer.maximum]).range([10, 410]);
    const gradient = svg.append("defs").append("linearGradient").attr("id", "diff-gradient");
    d3.range(0, 1.001, 0.02).forEach((offset) => gradient.append("stop")
      .attr("offset", `${offset * 100}%`)
      .attr("stop-color", layer.scale(layer.minimum + offset * (layer.maximum - layer.minimum))));
    svg.append("rect").attr("x", 10).attr("width", 400).attr("height", 10).attr("fill", "url(#diff-gradient)");
    svg.append("g").attr("class", "axis").attr("transform", "translate(0,10)")
      .call(d3.axisBottom(position).tickValues(layer.ticks).tickSize(4));
    svg.attr("aria-label", `${layer.title}, from ${layer.minimum} to ${layer.maximum}`);
    element("diff-legend-title").textContent = layer.title;
  }
  const locationName = () =>
    selectedCity ? selectedCity.short
      : selectedCell === null ? `the ${bandLabel(selectedLatitude)} band`
        : `the cell at ${cellLabel(selectedCell)}`;
  function drawDiff(left, right, hasSelection) {
    const timeWindow = `${Math.max(2015, year - 2)}-${Math.min(2100, year + 2)}`;
    const offset = (year - 2015) * cellCount;
    element("diff-year-label").value = year;
    element("diff-year-slider").value = year;
    element("diff-window-label").textContent = `${timeWindow} average`;
    element("diff-mode-avoided").setAttribute("aria-pressed", String(diffMode === "avoided"));
    element("diff-mode-spread").setAttribute("aria-pressed", String(diffMode === "spread"));
    const layer = diffLayers[diffMode];
    drawDiffLegend(layer);
    let frame = null;
    if (diffMode === "avoided") {
      const [low, high] = orderedScenarios(left, right);
      if (low === high) {
        setScenarioText(element("diff-comparing"), `${SCENARIOS[low]} with itself`);
        element("diff-summary").textContent =
          "Both futures in the map explorer above are set to the same scenario. Choose two different futures there to see how much warming the lower path avoids.";
        frame = diffFrame.fill(0);
      } else {
        setScenarioText(element("diff-comparing"), `${SCENARIOS[high]} minus ${SCENARIOS[low]}`);
        let maxCell = 0, minCell = 0;
        for (let cell = 0; cell < cellCount; cell++) {
          diffFrame[cell] = smoothed[high][offset + cell] - smoothed[low][offset + cell];
          if (diffFrame[cell] > diffFrame[maxCell]) maxCell = cell;
          if (diffFrame[cell] < diffFrame[minCell]) minCell = cell;
        }
        frame = diffFrame;
        const globalDifference = globalAverage(high, year) - globalAverage(low, year);
        const local = hasSelection
          ? ` For ${locationName()}, the difference is ${signed(selectedValue(high, year) - selectedValue(low, year))}.`
          : "";
        setScenarioText(element("diff-summary"),
          `In ${timeWindow}, following ${SCENARIOS[low]} instead of ${SCENARIOS[high]} avoids ${globalDifference.toFixed(1)} °C of warming on global average. Across 5° cells the benefit ranges from ${signed(diffFrame[minCell])} to ${signed(diffFrame[maxCell])}, and it is largest near ${cellLabel(maxCell)}.${local}`);
      }
    } else {
      setScenarioText(element("diff-comparing"), `${SCENARIOS[right]} (the second future) across three models`);
      if (modelStatus !== "ready") {
        element("diff-summary").textContent = modelStatus === "loading"
          ? "Loading individual model data…"
          : "Individual model data could not load, so model disagreement is unavailable.";
      } else {
        frame = modelSpread[right].subarray(offset, offset + cellCount);
        let maxCell = 0, weighted = 0, totalWeight = 0;
        for (let cell = 0; cell < cellCount; cell++) {
          if (frame[cell] > frame[maxCell]) maxCell = cell;
          const weight = rowAreaWeights[Math.floor(cell / longitudeCount)];
          weighted += frame[cell] * weight;
          totalWeight += weight;
        }
        const globalRange = globalSeries.find((entry) => entry.scenario === right).range?.[year - 2015];
        const values = hasSelection ? modelValuesAt(right, year) : null;
        const local = values
          ? ` For ${locationName()}: ${modelNames.map((model, index) => `${model} ${signed(values[index])}`).join(", ")}.`
          : "";
        setScenarioText(element("diff-summary"),
          `Under ${SCENARIOS[right]} in ${timeWindow}, ${globalRange ? `the three models’ global averages span ${signed(globalRange.low)} to ${signed(globalRange.high)}. ` : ""}In a typical place, the warmest and coolest model are ${(weighted / totalWeight).toFixed(1)} °C apart, and the gap reaches ${frame[maxCell].toFixed(1)} °C near ${cellLabel(maxCell)}.${local}`);
      }
    }
    drawDiffMap(right, {
      frame,
      palette: layer.palette,
      minimum: layer.minimum,
      label: `${layer.title}, ${timeWindow}. ${element("diff-summary").textContent}`,
    });
  }

  function draw() {
    const scenarios = [
      element("scenario-left").value,
      element("scenario-right").value,
    ];
    const hasSelection = selectedCell !== null || selectedLatitude !== null;
    const values = hasSelection ? scenarios.map((scenario) => selectedValue(scenario, year)) : [0, 0];
    const northWarming = average(scenarios[1], 87.5, year);
    const northGlobal = globalAverage(scenarios[1], year);
    const northDifference = northWarming - northGlobal;
    const northComparison = Math.abs(northDifference) < 0.05
      ? "within 0.1 °C of the global average"
      : `${Math.abs(northDifference).toFixed(1)} °C ${northDifference > 0 ? "above" : "below"} the global average`;
    setScenarioText(element("north-insight"),
      `Under ${SCENARIOS[scenarios[1]]}, the 85-90°N band warms by ${signed(northWarming)} in ${Math.max(2015, year - 2)}-${Math.min(2100, year + 2)}, compared with ${signed(northGlobal)} globally. That's ${northComparison}.`);
    element("south-insight").textContent =
      `In the same scenario and time window, the 55-60°S band warms by ${signed(average(scenarios[1], -57.5, year))}. The global average combines these different experiences.`;
    element("year-label").value = year;
    element("year-slider").value = year;
    element("window-label").textContent =
      `${Math.max(2015, year - 2)}-${Math.min(2100, year + 2)} average`;
    element("trend-year-label").value = year;
    element("trend-year-slider").value = year;
    element("trend-window-label").textContent = element("window-label").textContent;
    element("trend-prompt").textContent = trendRevealed
      ? `Showing the selected location’s warming through ${year}.`
      : "Press Play to see this location’s future unfold from 2015, or show the full timeline.";
    if (!hasSelection) element("trend-prompt").textContent = "Select a city, grid cell, or latitude band to see its warming over time.";
    element("trend").style.visibility = hasSelection ? "" : "hidden";
    element("trend-key").style.visibility = hasSelection ? "" : "hidden";
    element("trend-play").disabled = !hasSelection;
    element("trend-show-full").disabled = !hasSelection;
    updatePlaybackButtons();
    element("latitude").value =
      selectedCell === null && hasSelection ? String(selectedLatitude) : "";
    if (selectedCell !== null && ![element("point-lat"), element("point-lon")].includes(document.activeElement)) {
      element("point-lat").value = cells[selectedCell].lat;
      element("point-lon").value = cells[selectedCell].lon;
    }
    element("location-name").textContent = !hasSelection ? "No location selected" : selectedCity
      ? `Grid cell: ${selectedCity.name}`
      : selectedCell === null
        ? `Latitude-band average: ${bandLabel(selectedLatitude)}`
        : `Grid cell ${cellLabel(selectedCell)}`;
    element("selection-type-note").textContent = !hasSelection ? "Choose a city, grid cell, or latitude band." : selectedCell === null
      ? "This average spans all longitudes within the selected band."
      : "This value represents one 5° grid cell, not an entire latitude band.";
    scenarios.forEach((scenario, index) => {
      const side = index === 0 ? "left" : "right";
      const scenarioColor = SCENARIO_COLORS[scenario];
      for (const id of [`scenario-${side}`, `globe-scenario-${side}`])
        element(id).style.setProperty("--scenario-color", scenarioColor);
      element(`selected-label-${side}`).parentElement.style.setProperty("--scenario-color", scenarioColor);
      const global = globalAverage(scenario, year);
      const difference = values[index] - global;
      element(`global-${side}`).textContent = signed(global);
      element(`globe-global-${side}`).textContent = signed(global);
      element(`globe-scenario-${side}`).value = scenario;
      element(`globe-${side}`).setAttribute("aria-label", `${SCENARIOS[scenario]}, ${year}. ${hasSelection ? (selectedCell === null ? bandLabel(selectedLatitude) + " band" : cellLabel(selectedCell) + " grid cell") + ", warming " + signed(values[index]) : "No location selected"}. Use city or coordinate controls to select a location; use plus and minus to zoom.`);
      element(`selected-label-${side}`).textContent = SCENARIOS[scenario];
      element(`selected-${side}`).textContent = hasSelection ? signed(values[index]) : "-";
      element(`relative-${side}`).textContent =
        !hasSelection ? "Select a location" : Math.abs(difference) < 0.05
          ? "Within 0.1 °C of the global average"
          : `${Math.abs(difference).toFixed(1)} °C ${difference >= 0 ? "above" : "below"} the global average`;
    });
    const comparison =
      !hasSelection ? "" : Math.abs(values[1] - values[0]) < 0.05
        ? "The two futures are within 0.1 °C of each other in this time window."
        : `The second future projects ${Math.abs(values[1] - values[0]).toFixed(1)} °C ${values[1] >= values[0] ? "more" : "less"} warming than the first in this time window.`;
    const locationDescription =
      !hasSelection ? "Select a location to compare the two futures." : selectedCell === null
        ? `Area-weighted mean across all longitudes in the ${bandLabel(selectedLatitude)} band.`
        : selectedCity
          ? selectedCity.sharedCell
            ? `${selectedCity.sharedCities} share the 5° grid cell centered at ${cellLabel(selectedCell)}. The marker is at ${selectedCity.markerCity}; the cell may include land and ocean.`
            : `${selectedCity.name} lies in the 5° grid cell centered at ${cellLabel(selectedCell)}. The cell may include land and ocean.`
          : `Selected 5° cell spans ${cells[selectedCell].south} to ${cells[selectedCell].north}° latitude and ${cells[selectedCell].west} to ${cells[selectedCell].east}° longitude.`;
    const modelValues = hasSelection ? modelValuesAt(scenarios[1], year) : null;
    const modelComparison = modelValues
      ? ` For the second future, the three models range from ${signed(d3.min(modelValues))} to ${signed(d3.max(modelValues))} here.`
      : "";
    element("selection-summary").textContent =
      `${locationDescription} ${comparison}${modelComparison}`;
    element("trend-heading").textContent =
      !hasSelection ? "Follow a location through the century" : selectedCell === null
        ? `Follow the ${bandLabel(selectedLatitude)} band through the century`
        : selectedCity
          ? `Follow ${selectedCity.short}'s sampled grid cell through the century`
          : "Follow this grid cell through the century";
    d3.select("#trend-key")
      .selectAll("span")
      .data([...scenarios, "reference"])
      .join("span")
      .attr("class", (scenario, index) =>
        index === 2
          ? "line-swatch reference-line"
          : `line-swatch ${index === 0 ? "first-line" : "second-line"}`,
      )
      .style("color", (scenario, index) => index === 2 ? null : SCENARIO_COLORS[scenario])
      .text((scenario, index) =>
        index === 2
          ? `Global average · ${SCENARIOS[scenarios[1]].split(" · ")[0]}`
          : SCENARIOS[scenario],
      );
    drawLeftMap(scenarios[0]);
    drawRightMap(scenarios[1]);
    drawGlobes();
    if (hoveredCell !== null) showHover(hoveredCell, undefined, hoveredCity);
    if (hasSelection) drawTrend(
      years.map((currentYear) => ({
        year: currentYear,
        value: selectedValue(scenarios[0], currentYear),
      })),
      years.map((currentYear) => ({
        year: currentYear,
        value: selectedValue(scenarios[1], currentYear),
      })),
      globalSeries.find((entry) => entry.scenario === scenarios[1]).points,
      modelStatus === "ready" && element("show-model-range").checked
        ? Object.fromEntries(["first", "second"].map((key, index) => [key, years.map((currentYear) => {
          const values = modelValuesAt(scenarios[index], currentYear);
          return {year: currentYear, low: d3.min(values), high: d3.max(values)};
        })]))
        : null,
    );
    drawDiff(scenarios[0], scenarios[1], hasSelection);
    const { fast, slow } = extrema[scenarios[1]];
    setScenarioText(element("gap-explanation"),
      `Under ${SCENARIOS[scenarios[1]]}, the ${bandLabel(fast)} band has the most warming and the ${bandLabel(slow)} band has the least, ranked by their 2081-2100 averages. These two bands remain fixed as you move through time. Their difference in the current window is ${(average(scenarios[1], fast, year) - average(scenarios[1], slow, year)).toFixed(1)} °C.`);
    drawGap(series(scenarios[1], fast), series(scenarios[1], slow));
    d3.select("#trend").attr(
      "aria-label",
      !hasSelection ? "No location selected. Choose a city, grid cell, or latitude band." : trendRevealed
        ? `${selectedCell === null ? bandLabel(selectedLatitude) + " band" : cellLabel(selectedCell) + " grid cell"} warming from 2015 to ${year}. In the current window, ${SCENARIOS[scenarios[0]]}: ${signed(values[0])}; ${SCENARIOS[scenarios[1]]}: ${signed(values[1])}.`
        : "Trend chart ready. Press Play to reveal the selected location’s warming from 2015, or choose Show full timeline.",
    );
  }

  function stopPlayback() {
    clearInterval(timer);
    timer = null;
    updatePlaybackButtons();
  }
  function updatePlaybackButtons() {
    const playing = timer !== null;
    for (const id of ["play", "trend-play"]) {
      const revealed = id === "trend-play" ? trendRevealed : true;
      element(id).textContent = playing ? "Pause" : year === 2100 && revealed ? "Replay" : "Play";
      element(id).setAttribute("aria-pressed", String(playing));
    }
  }
  function togglePlayback(fromTrend = false) {
    if (timer !== null) {
      stopPlayback();
      return;
    }
    if ((fromTrend && !trendRevealed) || year === 2100) {
      year = 2015;
    }
    trendRevealed = true;
    timer = setInterval(() => {
      year += 1;
      draw();
      if (year >= 2100) stopPlayback();
    }, 250);
    draw();
  }
  element("play").addEventListener("click", () => togglePlayback());
  for (const mode of ["avoided", "spread"])
    element(`diff-mode-${mode}`).addEventListener("click", () => {
      diffMode = mode;
      draw();
    });
  element("show-model-range").addEventListener("change", () => draw());
  element("trend-play").addEventListener("click", () => togglePlayback(true));
  element("trend-show-full").addEventListener("click", () => {
      stopPlayback();
      year = 2100;
      trendRevealed = true;
      draw();
  });
  for (const id of ["year-slider", "trend-year-slider", "diff-year-slider"]) {
    element(id).addEventListener("input", (event) => {
      stopPlayback();
      year = Number(event.target.value);
      trendRevealed = true;
      draw();
    });
  }
  ["scenario-left", "scenario-right"].forEach((id) =>
    element(id).addEventListener("change", () => {
      draw();
    }),
  );
  ["left", "right"].forEach((side) =>
    element(`globe-scenario-${side}`).addEventListener("change", (event) => {
      element(`scenario-${side}`).value = event.target.value;
      draw();
    }),
  );
  element("latitude").addEventListener(
    "change",
    (event) =>
      event.target.value !== "" && selectLocation(Number(event.target.value)),
  );
  element("north-focus").addEventListener("click", () => selectLocation(87.5));
  element("south-focus").addEventListener("click", () => selectLocation(-57.5));
  function showSelectionOnMaps() {
    if (mapView.scale > 1) {
      if (selectedCell === null) mapView = {x: 0, y: 0, scale: 1};
      else {
        const [x, y] = mapProjection([cells[selectedCell].lon, cells[selectedCell].lat]);
        mapView = constrainMapView(0.5 - mapView.scale * x / 560, 0.5 - mapView.scale * y / 300, mapView.scale);
      }
      applyMapView();
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector("#explorer > .time-controls").scrollIntoView({behavior: reducedMotion ? "instant" : "smooth", block: "start"});
    if (!reducedMotion) pulseCoordinateSelection(selectedCell, performance.now(), selectedLatitude);
  }
  element("fastest").addEventListener("click", () => {
    selectLocation(extrema[element("scenario-right").value].fast);
    showSelectionOnMaps();
  });
  element("slowest").addEventListener("click", () => {
    selectLocation(extrema[element("scenario-right").value].slow);
    showSelectionOnMaps();
  });
  element("tropics").addEventListener("click", () => {
    selectCell(cities[4].cell, cities[4], true);
    showSelectionOnMaps();
  });
  element("coordinate-form").addEventListener("submit", (event) => {
    event.preventDefault();
    showHover(null);
    const latitude = Number(element("point-lat").value),
      longitude = Number(element("point-lon").value);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180
    ) {
      const cell = cellAt(latitude, longitude);
      selectCell(cell, null, true);
      showSelectionOnMaps();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPlayback();
  });
  window.addEventListener("pagehide", stopPlayback);
  window.addEventListener("resize", () => {
    showHover(null);
    if (globalRevealState === "playing") globalRevealState = "complete";
    if (gapRevealState === "playing") {
      d3.select("#gap-reveal-clip-rect").interrupt();
      gapRevealState = "complete";
    }
    drawGlobalChart();
    draw();
  });
  element("gap-details").addEventListener("toggle", () => {
    draw();
    if (element("gap-details").open && !("IntersectionObserver" in window)) revealGapChart(false);
  });
  drawGlobalChart();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reducedMotion.matches || !("IntersectionObserver" in window)) {
    revealGlobalChart(false);
  } else {
    const globalObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        revealGlobalChart();
        globalObserver.disconnect();
      }
    }, {threshold: 0.2});
    globalObserver.observe(element("global-trend"));
  }
  if (reducedMotion.matches) {
    gapRevealState = "complete";
  } else if ("IntersectionObserver" in window) {
    const gapObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        draw();
        revealGapChart();
        gapObserver.disconnect();
      }
    }, {threshold: 0.2});
    gapObserver.observe(element("gap"));
  }
  reducedMotion.addEventListener("change", (event) => {
    if (!event.matches) return;
    d3.select("#global-reveal-clip-rect").interrupt();
    d3.select("#global-trend .global-end-labels").interrupt();
    globalRevealState = "complete";
    drawGlobalChart();
    d3.select("#gap-reveal-clip-rect").interrupt();
    gapRevealState = "complete";
    draw();
  });
  draw();
  document
    .querySelectorAll("button:disabled, select:disabled, input:disabled")
    .forEach((control) => {
      control.disabled = false;
    });
  applyMapView();
  updateGlobeResetButtons();
  loadModelData();
}

function setupScrollReveals() {
  if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const targets = document.querySelectorAll([
    ".story-context-copy",
    ".story-context-art",
    ".story-copy",
    ".global-figure",
    "#explorer > .eyebrow",
    "#explorer .section-heading",
    "#explorer > .data-note",
    "#explorer > .story-cue",
    "#explorer > .time-controls",
    ".explorer-controls",
    "#hover-readout",
    ".map-panel",
    ".map-insights article",
    ".selection-panel",
    "#trend-section > .eyebrow",
    "#trend-heading",
    "#trend-section > p:not(.eyebrow)",
    ".trend-time-controls",
    "#trend-key",
    "#trend",
    "#gap-details > summary",
    "#gap-details > p",
    "#gap-details > .line-key",
    "#gap",
    ".model-range-toggle",
    "#choices-section > .eyebrow",
    "#choices-heading",
    "#choices-section > p:not(.eyebrow)",
    "#choices-section > .time-controls",
    "#choices-section > .color-key",
    "#choices-section > .small-note",
    ".takeaway .eyebrow",
    ".takeaway h2",
    ".takeaway p:not(.eyebrow)",
    ".methods h2",
    ".methods p"
  ].join(", "));

  const observer = new IntersectionObserver((entries) => {
    // Items that enter together appear one after another, top to bottom.
    entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      .forEach((entry, index) => {
        const target = entry.target;
        if (target.classList.contains("scroll-reveal")) {
          const baseDelay = parseFloat(getComputedStyle(target).transitionDelay) * 1000 || 0;
          target.style.transitionDelay = `${baseDelay + Math.min(index * 90, 450)}ms`;
          target.addEventListener("transitionend", () => { target.style.transitionDelay = ""; }, {once: true});
        }
        target.classList.remove("is-reveal-pending");
        target.classList.remove("background-reveal-pending");
        observer.unobserve(target);
      });
  }, {threshold: 0.05});

  targets.forEach((target) => {
    const bounds = target.getBoundingClientRect();
    if (bounds.height > 0 && bounds.width > 0 && bounds.top < window.innerHeight && bounds.bottom > 0) return;
    target.classList.add("scroll-reveal", "is-reveal-pending");
    observer.observe(target);
  });

  const takeaway = document.querySelector(".takeaway");
  if (takeaway) {
    const bounds = takeaway.getBoundingClientRect();
    if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) {
      takeaway.classList.add("background-reveal-pending");
      observer.observe(takeaway);
    }
  }

  document.addEventListener("focusin", (event) => {
    const target = event.target.closest(".scroll-reveal.is-reveal-pending");
    if (!target) return;
    target.classList.remove("is-reveal-pending");
    observer.unobserve(target);
  });
}

function setupProjectVideo() {
  const container = element("project-video");
  const source = container.dataset.youtubeUrl.trim();
  if (!source) return;
  let url;
  try { url = new URL(source); } catch { return; }
  let videoId = null;
  if (url.protocol === "https:" && (url.hostname === "youtube.com" || url.hostname === "www.youtube.com" || url.hostname === "m.youtube.com")) {
    videoId = url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/embed\/([\w-]{11})\/?$/)?.[1];
  } else if (url.protocol === "https:" && url.hostname === "youtu.be") {
    videoId = url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1];
  }
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return;
  const iframe = document.createElement("iframe");
  iframe.src = `https://www.youtube.com/embed/${videoId}`;
  iframe.title = "Project video: What the Global Average Hides";
  iframe.loading = "lazy";
  iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
  iframe.allowFullscreen = true;
  const link = document.createElement("a");
  link.href = `https://www.youtube.com/watch?v=${videoId}`;
  link.textContent = "Watch the project video on YouTube";
  container.replaceChildren(iframe, link);
}

// A thin bar at the top that fills (and warms in color) as the reader scrolls.
function setupScrollProgress() {
  const bar = document.querySelector(".scroll-progress span");
  if (!bar) return;
  let pending = false;
  const update = () => {
    pending = false;
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    bar.style.setProperty("--progress", progress.toFixed(4));
  };
  const schedule = () => {
    if (!pending) {
      pending = true;
      requestAnimationFrame(update);
    }
  };
  window.addEventListener("scroll", schedule, {passive: true});
  window.addEventListener("resize", schedule);
  new ResizeObserver(schedule).observe(document.body);
  update();
}

// Side dots that show which chapter is on screen and jump between chapters.
function setupChapterNav() {
  const nav = document.querySelector(".chapter-nav");
  if (!nav || !("IntersectionObserver" in window)) return;
  const links = [...nav.querySelectorAll("a")];
  const sections = links.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
  const visible = new Set();
  const intro = document.getElementById("intro");
  let current = null;
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    });
    // The active chapter is the last one (in page order) crossing the middle of the screen.
    // Between sections (nothing in the middle band), keep the previous chapter highlighted.
    current = sections.filter((section) => visible.has(section)).at(-1) ?? current;
    links.forEach((link) => {
      if (current && link.getAttribute("href") === `#${current.id}`) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
    nav.classList.toggle("is-visible", Boolean(current) && current !== intro);
  }, {rootMargin: "-45% 0px -50% 0px"});
  sections.forEach((section) => observer.observe(section));
}

function setupTakeawayLines() {
  const lines = document.querySelector(".takeaway-lines");
  if (!lines || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  lines.classList.add("takeaway-lines-waiting");
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    lines.classList.remove("takeaway-lines-waiting");
    lines.classList.add("takeaway-lines-playing");
    observer.disconnect();
  }, {threshold: 0.15});
  observer.observe(lines);
}

setupScrollReveals();
setupScrollProgress();
setupChapterNav();
setupTakeawayLines();
setupProjectVideo();
start();
