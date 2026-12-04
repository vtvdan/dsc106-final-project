/* CMIP6 gridded warming explorer. All views share the processed model ensemble. */
"use strict";

const SCENARIOS = {
  ssp126: "SSP1-2.6 · Low emissions",
  ssp245: "SSP2-4.5 · Intermediate emissions",
  ssp585: "SSP5-8.5 · High emissions",
};
const FIRST_COLOR = "#286b80";
const SECOND_COLOR = "#ae472e";
const element = (id) => document.getElementById(id);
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
  d3.select("#context-globe")
    .call(d3.drag().on("drag", (event) => rotateContextGlobe(event.dx * 0.6, event.dy * 0.6)));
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
  ];
  const cities = [...metadata.cities, ...additionalCities].map((city) => ({
    ...city,
    ...(city.name === "San Diego, USA" ? {name: "Los Angeles / San Diego, USA", short: "Los Angeles / San Diego", sharedCell: true, markerCity: "San Diego", sharedCities: "Los Angeles and San Diego"} : {}),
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
  element("takeaway-text").textContent =
    `By 2081-2100 under ${SCENARIOS.ssp585}, the ${bandLabel(topBand)} band warms ${signed(topLate)}, about ${(topLate / lateGlobal("ssp585")).toFixed(1)} times the global average of ${signed(lateGlobal("ssp585"))}, while the ${bandLabel(bottomBand)} band warms ${signed(lateAverage("ssp585", bottomBand))}. Under ${SCENARIOS.ssp126}, those same bands warm ${signed(lateAverage("ssp126", topBand))} and ${signed(lateAverage("ssp126", bottomBand))}. The emissions path we choose decides how large that gap becomes.`;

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
    for (const [value, label] of Object.entries(SCENARIOS))
      element(id).add(new Option(label, value));
  }
  element("scenario-left").value = "ssp126";
  element("scenario-right").value = "ssp585";
  const countryFlags = {
    "Afghanistan": "af", "Argentina": "ar", "Australia": "au", "Austria": "at", "Bangladesh": "bd", "Bolivia": "bo", "Brazil": "br", "Canada": "ca",
    "Chile": "cl", "China": "cn", "Colombia": "co", "Egypt": "eg", "France": "fr", "Germany": "de",
    "Iceland": "is", "India": "in", "Indonesia": "id", "Iran": "ir", "Iraq": "iq", "Italy": "it", "Japan": "jp",
    "Kazakhstan": "kz", "Kenya": "ke", "Mexico": "mx", "Morocco": "ma", "New Zealand": "nz", "Nigeria": "ng", "Peru": "pe", "Philippines": "ph",
    "Russia": "ru", "Saudi Arabia": "sa", "Senegal": "sn", "Singapore": "sg", "South Africa": "za",
    "South Korea": "kr", "Spain": "es", "Sweden": "se", "Taiwan": "tw", "Türkiye": "tr", "UK": "gb", "Ukraine": "ua",
    "United Arab Emirates": "ae", "USA": "us", "Vietnam": "vn",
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
      selectCell(city.cell, city);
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

  function selectCell(cell, city = null) {
    selectedCell = cell;
    selectedLatitude = bandFor(cells[cell].lat);
    selectedCity = city;
    globeOverlayDirty = true;
    fillCityLabel(element("city-current"), city);
    draw();
  }

  const globalSeries = Object.keys(SCENARIOS).map((scenario, index) => ({
    scenario,
    label: ["Low emissions", "Intermediate", "High emissions"][index],
    color: [FIRST_COLOR, "#b58327", SECOND_COLOR][index],
    points: years.map((currentYear) => ({
      year: currentYear,
      value: globalAverage(scenario, currentYear),
    })),
  }));
  element("global-story-insight").textContent =
    `At the end of the century (2098–2100), the three-model global average reaches ${signed(globalSeries[0].points[85].value)} under low emissions and ${signed(globalSeries[2].points[85].value)} under high emissions.`;

  let globalRevealState = "waiting";
  function drawGlobalChart() {
    const svg = d3.select("#global-trend");
    const width = Math.max(300, Math.min(690, svg.node().clientWidth));
    const height = 370;
    const x = d3
      .scaleLinear()
      .domain([2015, 2100])
      .range([42, width - 100]);
    const y = d3
      .scaleLinear()
      .domain([0, 6])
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
          .tickValues([0, 2, 4, 6])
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
    const envelope = d3
      .area()
      .x((point) => x(point.year))
      .y0((point, index) => y(globalSeries[0].points[index].value))
      .y1((point) => y(point.value));
    plottedLines
      .append("path")
      .datum(globalSeries[2].points)
      .attr("d", envelope)
      .attr("fill", "#c4947a")
      .attr("fill-opacity", 0.1);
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
  let globeMode = false;
  let globeRotation = [0, -15, 0];
  const hoverRenderers = [];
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
    tooltip.textContent = `${city ? city.name + "\n" : ""}${cellLabel(index)}\n${SCENARIOS[left]}: ${signed(gridAverage(left, index, year))}\n${SCENARIOS[right]}: ${signed(gridAverage(right, index, year))}\n${globalComparison}\nClick to select this 5° cell`;
    if (event) {
      tooltip.style.left =
        Math.max(8, Math.min(event.clientX + 14, window.innerWidth - 264)) +
        "px";
      tooltip.style.top =
        Math.max(8, Math.min(event.clientY + 14, window.innerHeight - 145)) +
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
      .attr("x", 0)
      .attr("width", 560)
      .attr("fill", "#fff")
      .attr("fill-opacity", 0.1)
      .attr("stroke", "#302724")
      .attr("stroke-width", 1.4);
    const hitArea = globe
      .append("rect")
      .attr("class", "map-hit")
      .attr("width", 560)
      .attr("height", 300)
      .attr("fill", "transparent")
      .on("click", (event) => {
        const point = projection.invert(d3.pointer(event, svg.node()));
        if (point && Number.isFinite(point[0]) && Number.isFinite(point[1]))
          selectCell(cellAt(point[1], point[0]));
      });
    hitArea.on("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      const point = projection.invert(d3.pointer(event, svg.node()));
      if (point && Number.isFinite(point[0]) && Number.isFinite(point[1]))
        showHover(cellAt(point[1], point[0]), event);
    });
    const hoverHalo = globe
      .append("path")
      .attr("class", "cell-hover-halo")
      .attr("fill", "none")
      .attr("stroke", "#fff")
      .attr("stroke-width", 4)
      .attr("pointer-events", "none");
    const hoverOutline = globe
      .append("path")
      .attr("class", "cell-hover-outline")
      .attr("fill", "#fff")
      .attr("fill-opacity", 0.25)
      .attr("stroke", "#612e20")
      .attr("stroke-width", 1.8)
      .attr("pointer-events", "none");
    hoverRenderers.push(() => {
      const outline = hoveredCell === null ? null : cellOutline(hoveredCell);
      hoverHalo.attr("d", outline);
      hoverOutline.attr("d", outline);
    });
    svg
      .on("pointerleave", () => showHover(null))
      .on("pointermove", (event) => {
        if (event.target === svg.node()) showHover(null);
      });
    const cityMarks = svg
      .append("g")
      .selectAll("g")
      .data(cities)
      .join("g")
      .attr(
        "transform",
        (city) => `translate(${projection([city.lon, city.lat]).join(",")})`,
      )
      .style("cursor", "pointer")
      .on("click", (event, city) => {
        event.stopPropagation();
        selectCell(city.cell, city);
      })
      .on("pointermove", (event, city) => {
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
    return (scenario) => {
      const frame = smoothed[scenario].subarray(
        (year - 2015) * cellCount,
        (year - 2014) * cellCount,
      );
      for (let cell = 0; cell < cellCount; cell++)
        frameColors[cell] = Math.max(
          0,
          Math.min(
            palette.length / 4 - 1,
            Math.round((frame[cell] - colorMinimum) * 100),
          ),
        );
      for (let pixel = 0; pixel < pixelCells.length; pixel++) {
        const cell = pixelCells[pixel];
        if (cell < 0) continue;
        const paletteIndex = frameColors[cell] * 4;
        const imageIndex = pixel * 4;
        image.data[imageIndex] = palette[paletteIndex];
        image.data[imageIndex + 1] = palette[paletteIndex + 1];
        image.data[imageIndex + 2] = palette[paletteIndex + 2];
        image.data[imageIndex + 3] = 255;
      }
      context.putImageData(image, 0, 0);
      if (selectedCell !== null) {
        const shape = new Path2D(cellOutline(selectedCell));
        context.strokeStyle = "#fff";
        context.lineWidth = 3;
        context.stroke(shape);
        context.strokeStyle = "#302724";
        context.lineWidth = 1.4;
        context.stroke(shape);
      }
      bandSelection.attr("display", selectedCell === null ? null : "none");
      const top = projection([0, selectedLatitude + 2.5])[1];
      bandSelection
        .attr("y", top)
        .attr("height", projection([0, selectedLatitude - 2.5])[1] - top);
      dots
        .attr("fill", (city) => (city === selectedCity ? "#302724" : "#fff"))
        .attr("stroke", (city) => (city === selectedCity ? "#fff" : "#302724"))
        .attr("r", (city) => (city === selectedCity ? 4.5 : 3));
      svg.attr(
        "aria-label",
        `${SCENARIOS[scenario]}, ${year}. ${selectedCell === null ? bandLabel(selectedLatitude) + " band" : cellLabel(selectedCell)} warming ${signed(selectedValue(scenario, year))}. Use city, latitude, and longitude controls to select a location.`,
      );
    };
  }

  const drawLeftMap = makeMap("map-left");
  const drawRightMap = makeMap("map-right");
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
      const inBand = selectedCell === null && Math.abs(cells[cell].lat - selectedLatitude) < 0.01;
      image.data[offset] = inBand ? Math.round(palette[p] * 0.70 + 255 * 0.30) : palette[p];
      image.data[offset + 1] = inBand ? Math.round(palette[p + 1] * 0.70 + 255 * 0.30) : palette[p + 1];
      image.data[offset + 2] = inBand ? Math.round(palette[p + 2] * 0.70 + 255 * 0.30) : palette[p + 2];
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
    for (const city of cities) addLabel([city.lon, city.lat], city.short, city === selectedCity, globeZoom >= 1.5 || city === hoveredCity);
    globeOverlayDirty = false;
    }
    ctx.drawImage(globeOverlay, 0, 0);
    if (selectedCell === null) {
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
  }
  function drawGlobes() {
    if (!globeMode) return;
    renderGlobe("left", element("scenario-left").value);
    renderGlobe("right", element("scenario-right").value);
  }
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
      if (!globePoint(event, canvas)) return;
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
    globeMode = enabled;
    document.querySelector("#explorer > .maps").hidden = enabled;
    element("globe-maps").hidden = !enabled;
    element("flat-view").setAttribute("aria-pressed", String(!enabled));
    element("globe-view").setAttribute("aria-pressed", String(enabled));
    element("view-help").textContent = enabled ? "Drag to rotate; scroll over a globe to zoom. Click to select a cell. Keyboard: +, −, 0 to reset." : "Hover to compare a cell; click to select it.";
    showHover(null);
    if (enabled) { updateGlobePixels(); drawGlobes(); }
  }
  element("flat-view").addEventListener("click", () => setGlobeView(false));
  element("globe-view").addEventListener("click", () => setGlobeView(true));
  function changeGlobeZoom(nextZoom) {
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
    const margin = { left: 64, right: 30, top: 35, bottom: 45 };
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
    const line = d3
      .line()
      .x((point) => x(point.year))
      .y((point) => y(point.value));
    return (first, second, reference = []) => {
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
      const minimum = Math.min(0, d3.min(allPoints, (point) => point.value));
      const maximum = Math.max(2, d3.max(allPoints, (point) => point.value));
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

  function draw() {
    const scenarios = [
      element("scenario-left").value,
      element("scenario-right").value,
    ];
    const values = scenarios.map((scenario) => selectedValue(scenario, year));
    element("north-insight").textContent =
      `Under ${SCENARIOS[scenarios[1]]}, the 85-90°N band warms by ${signed(average(scenarios[1], 87.5, year))} in ${Math.max(2015, year - 2)}-${Math.min(2100, year + 2)}. The gridded map also shows variation within this band.`;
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
    updatePlaybackButtons();
    element("latitude").value =
      selectedCell === null ? String(selectedLatitude) : "";
    if (selectedCell !== null && ![element("point-lat"), element("point-lon")].includes(document.activeElement)) {
      element("point-lat").value = cells[selectedCell].lat;
      element("point-lon").value = cells[selectedCell].lon;
    }
    element("location-name").textContent = selectedCity
      ? `Grid cell: ${selectedCity.name}`
      : selectedCell === null
        ? `Latitude-band average: ${bandLabel(selectedLatitude)}`
        : `Grid cell ${cellLabel(selectedCell)}`;
    element("selection-type-note").textContent = selectedCell === null
      ? "This average spans all longitudes within the selected band."
      : "This value represents one 5° grid cell, not an entire latitude band.";
    scenarios.forEach((scenario, index) => {
      const side = index === 0 ? "left" : "right";
      const global = globalAverage(scenario, year);
      const difference = values[index] - global;
      element(`global-${side}`).textContent = signed(global);
      element(`globe-global-${side}`).textContent = signed(global);
      element(`globe-scenario-${side}`).value = scenario;
      element(`globe-${side}`).setAttribute("aria-label", `${SCENARIOS[scenario]}, ${year}. ${selectedCell === null ? bandLabel(selectedLatitude) + " band" : cellLabel(selectedCell) + " grid cell"}, warming ${signed(values[index])}. Use city or coordinate controls to select a location; use plus and minus to zoom.`);
      element(`selected-label-${side}`).textContent = SCENARIOS[scenario];
      element(`selected-${side}`).textContent = signed(values[index]);
      element(`relative-${side}`).textContent =
        Math.abs(difference) < 0.05
          ? "Within 0.1 °C of the global average"
          : `${Math.abs(difference).toFixed(1)} °C ${difference >= 0 ? "above" : "below"} the global average`;
    });
    const comparison =
      Math.abs(values[1] - values[0]) < 0.05
        ? "The two futures are within 0.1 °C of each other in this time window."
        : `The second future projects ${Math.abs(values[1] - values[0]).toFixed(1)} °C ${values[1] >= values[0] ? "more" : "less"} warming than the first in this time window.`;
    const locationDescription =
      selectedCell === null
        ? `Area-weighted mean across all longitudes in the ${bandLabel(selectedLatitude)} band.`
        : selectedCity
          ? selectedCity.sharedCell
            ? `${selectedCity.sharedCities} share the 5° grid cell centered at ${cellLabel(selectedCell)}. The marker is at ${selectedCity.markerCity}; the cell may include land and ocean.`
            : `${selectedCity.name} lies in the 5° grid cell centered at ${cellLabel(selectedCell)}. The cell may include land and ocean.`
          : `Selected 5° cell spans ${cells[selectedCell].south} to ${cells[selectedCell].north}° latitude and ${cells[selectedCell].west} to ${cells[selectedCell].east}° longitude.`;
    element("selection-summary").textContent =
      `${locationDescription} ${comparison}`;
    element("trend-heading").textContent =
      selectedCell === null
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
      .text((scenario, index) =>
        index === 2
          ? `Global average · ${SCENARIOS[scenarios[1]].split(" · ")[0]}`
          : SCENARIOS[scenario],
      );
    drawLeftMap(scenarios[0]);
    drawRightMap(scenarios[1]);
    drawGlobes();
    if (hoveredCell !== null) showHover(hoveredCell, undefined, hoveredCity);
    drawTrend(
      years.map((currentYear) => ({
        year: currentYear,
        value: selectedValue(scenarios[0], currentYear),
      })),
      years.map((currentYear) => ({
        year: currentYear,
        value: selectedValue(scenarios[1], currentYear),
      })),
      globalSeries.find((entry) => entry.scenario === scenarios[1]).points,
    );
    const { fast, slow } = extrema[scenarios[1]];
    element("gap-explanation").textContent =
      `Under ${SCENARIOS[scenarios[1]]}, the ${bandLabel(fast)} band has the most warming and the ${bandLabel(slow)} band has the least, ranked by their 2081-2100 averages. These two bands remain fixed as you move through time. Their difference in the current window is ${(average(scenarios[1], fast, year) - average(scenarios[1], slow, year)).toFixed(1)} °C.`;
    drawGap(series(scenarios[1], fast), series(scenarios[1], slow));
    d3.select("#trend").attr(
      "aria-label",
      trendRevealed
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
  element("trend-play").addEventListener("click", () => togglePlayback(true));
  element("trend-show-full").addEventListener("click", () => {
      stopPlayback();
      year = 2100;
      trendRevealed = true;
      draw();
  });
  for (const id of ["year-slider", "trend-year-slider"]) {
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
  element("fastest").addEventListener("click", () =>
    selectLocation(extrema[element("scenario-right").value].fast),
  );
  element("slowest").addEventListener("click", () =>
    selectLocation(extrema[element("scenario-right").value].slow),
  );
  element("tropics").addEventListener("click", () =>
    selectCell(cities[4].cell, cities[4]),
  );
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
    )
      selectCell(cellAt(latitude, longitude));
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
}

start();
