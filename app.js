/* =========================================================
   Saurashtra Trails — district tourist circuits
   Data: window.CIRCUITS        (data/circuits.js, built from the QGIS circuit pack)
         window.DISTRICT_AREAS  (data/districts.js, approximate district areas)
   No road-network layer: basemap + circuit routes only.
   ========================================================= */
(() => {
  "use strict";

  const DATA = window.CIRCUITS || { places: [], circuits: {}, districts: [] };
  const PLACES = DATA.places, CIRC = DATA.circuits, DISTRICTS = DATA.districts;
  const AREAS = window.DISTRICT_AREAS || { features: [] };

  /* ---------------- configuration ---------------- */
  const SPEED_KMH = 45;
  const TYPES = {
    Religious: { label: "Religious", icon: "temple" },
    Heritage: { label: "Heritage", icon: "column" },
    Eco: { label: "Nature", icon: "leaf" },
    HQ: { label: "District HQ", icon: "flag" },
  };
  const DISTRICT_COLORS = {
    "Jamnagar": "#3a6ff7", "Devbhumi Dwarka": "#00a6c8", "Porbandar": "#14b8a6", "Junagadh": "#6aa318",
    "Gir Somnath": "#e9a400", "Amreli": "#f0731a", "Bhavnagar": "#e5383b", "Botad": "#e8559b",
    "Rajkot": "#8b46e8", "Morbi": "#c2338a", "Surendranagar": "#7a8b2e",
  };
  const DAY_COLORS = ["#4f5df5", "#e98a0c", "#d6336c", "#16956a"];
  const dColor = (d) => DISTRICT_COLORS[d] || "#888";
  const dayColor = (i) => DAY_COLORS[i % DAY_COLORS.length];

  const ICONS = {
    temple: '<path d="M12 2.5 9.5 6h5L12 2.5zM8 6h8l1 4H7l1-4zM5 10h14v2H5zM6.5 12v8M17.5 12v8M10 20v-4.5a2 2 0 0 1 4 0V20M4 20.5h16"/>',
    column: '<path d="M3 8.5 12 4l9 4.5M4.5 8.5h15M6 11v7M10 11v7M14 11v7M18 11v7M3.5 20.5h17M4.5 18h15"/>',
    leaf: '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19c3-4 6-7 10-9"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    moon: '<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7z"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  const typeColor = (t) => `var(--t-${t.toLowerCase()})`;

  /* ---------------- helpers ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isPhone = () => matchMedia("(max-width: 760px)").matches;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const fmtKm = (km) => (km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString("en-IN")) + " km";
  const driveMin = (km) => (km < 0.05 ? 0 : Math.max(5, Math.round((km / SPEED_KMH) * 60)));
  const fmtDur = (m) => { m = Math.round(m); const h = Math.floor(m / 60), mm = m % 60; return h ? `${h} h${mm ? " " + mm + " min" : ""}` : `${mm} min`; };
  const dur = (s) => (reduceMotion ? 0 : s);
  const label = (p) => p.label || TYPES[p.type].label;
  const seqOf = (d) => [d.legs[0].a, ...d.legs.map((l) => l.b)];
  const totalKm = (c) => c.days.reduce((a, d) => a + d.km, 0);

  function decode(str, precision = 5) {
    const f = Math.pow(10, precision), out = [];
    let i = 0, lat = 0, lng = 0;
    while (i < str.length) {
      for (const k of [0, 1]) {
        let shift = 0, result = 0, b;
        do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        const d = result & 1 ? ~(result >> 1) : result >> 1;
        if (k === 0) lat += d; else lng += d;
      }
      out.push([lat / f, lng / f]);
    }
    return out;
  }

  /* ---------------- map ---------------- */
  let map, tiles, areaLayer, labelLayer, placeLayer, allLayer, routeLayer, pinLayer;
  const placeDots = new Map(), pinMarkers = new Map(), areaShapes = new Map(), areaLabels = new Map();
  let legLines = [];
  let cur = null;                       // district whose circuit is open
  const ui = { mode: "plan", view: "wizard", day: -1, open: null };

  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  const BASEMAPS = {
    map: { url: (t) => ESRI + (t === "dark" ? "Canvas/World_Dark_Gray_Base" : "Canvas/World_Light_Gray_Base") + "/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 16, attribution: "Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" },
    satellite: { url: () => ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 18, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" },
  };
  let basemap = BASEMAPS[store.get("st-basemap")] ? store.get("st-basemap") : "map";
  const theme = () => document.documentElement.getAttribute("data-theme");
  const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  function setBasemap(name) {
    basemap = name; store.set("st-basemap", name);
    const b = BASEMAPS[name];
    if (tiles) map.removeLayer(tiles);
    tiles = L.tileLayer(b.url(theme()), { maxZoom: 19, maxNativeZoom: b.maxNativeZoom, attribution: b.attribution }).addTo(map);
    tiles.bringToBack();
    document.documentElement.setAttribute("data-basemap", name);
    $$("#basemaps button").forEach((x) => x.setAttribute("aria-checked", String(x.dataset.bm === name)));
  }
  function viewPadding() {
    const sheet = $("#sheet"), open = !sheet.classList.contains("collapsed");
    if (isPhone()) return { paddingTopLeft: [24, 84], paddingBottomRight: [72, open ? sheet.offsetHeight + 20 : 110] };
    return { paddingTopLeft: [open ? sheet.offsetWidth + 56 : 40, 100], paddingBottomRight: [90, 50] };
  }
  function flyBounds(b, maxZoom = 13) { if (b.isValid()) map.flyToBounds(b, { ...viewPadding(), maxZoom, duration: dur(0.9) }); }
  function flyToPlace(p, zoom = 14) {
    const pad = viewPadding(), size = map.getSize();
    const cx = (pad.paddingTopLeft[0] + size.x - pad.paddingBottomRight[0]) / 2;
    const cy = (pad.paddingTopLeft[1] + size.y - pad.paddingBottomRight[1]) / 2;
    const target = map.project([p.lat, p.lon], zoom).subtract([cx - size.x / 2, cy - size.y / 2]);
    map.flyTo(map.unproject(target, zoom), zoom, { duration: dur(0.9) });
  }
  const toggleLayer = (l, on) => (on ? map.addLayer(l) : map.removeLayer(l));
  function syncLayers() {
    const plan = ui.mode === "plan", trip = plan && ui.view === "trip";
    toggleLayer(allLayer, plan && !trip);
    toggleLayer(routeLayer, trip); toggleLayer(pinLayer, trip);
    toggleLayer(placeLayer, ui.mode === "explore");
  }

  function initMap() {
    map = L.map("map", { zoomControl: false, attributionControl: true, zoomSnap: 0.25 }).setView([21.9, 70.6], 8);
    map.attributionControl.setPosition("bottomright");
    setBasemap(basemap);

    areaLayer = L.layerGroup().addTo(map);
    AREAS.features.forEach((f) => {
      const name = f.properties.name;
      const shape = L.geoJSON(f, { style: () => areaStyle(name), className: "district-area" });
      shape.on("click", () => onAreaClick(name));
      shape.on("mouseover", () => { if (ui.mode === "plan") shape.setStyle({ fillOpacity: areaStyle(name).fillOpacity + 0.12 }); });
      shape.on("mouseout", () => shape.setStyle(areaStyle(name)));
      shape.addTo(areaLayer); areaShapes.set(name, shape);
    });
    labelLayer = L.layerGroup().addTo(map);
    AREAS.features.forEach((f) => {
      const name = f.properties.name;
      const icon = L.divIcon({ className: "d-label", html: `<span style="--c:${dColor(name)}"><i></i>${esc(name)}</span>`, iconSize: [0, 0] });
      const m = L.marker(f.properties.label, { icon, keyboard: false, zIndexOffset: -500 });
      m.on("click", () => onAreaClick(name));
      m.addTo(labelLayer); areaLabels.set(name, m);
    });

    // overview: every district circuit as a thin line + its HQ
    allLayer = L.layerGroup();
    DISTRICTS.forEach((d) => {
      const c = CIRC[d];
      c.days.forEach((day) => day.legs.forEach((l) => {
        const ln = L.polyline(decode(l.g), { color: dColor(d), weight: 3.5, opacity: 0.9 });
        ln.bindTooltip(`${d} · Day ${day.day}`, { sticky: true });
        ln.on("click", (e) => { L.DomEvent.stop(e); openCircuit(d); });
        ln.addTo(allLayer);
      }));
      const hq = PLACES.find((p) => p.district === d && p.kind === "hq");
      if (hq) L.circleMarker([hq.lat, hq.lon], { radius: 6, weight: 2.5, color: "#fff", fillColor: dColor(d), fillOpacity: 1 })
        .bindTooltip(esc(hq.name), { direction: "top" }).on("click", (e) => { L.DomEvent.stop(e); openCircuit(d); }).addTo(allLayer);
    });

    placeLayer = L.layerGroup(); routeLayer = L.layerGroup(); pinLayer = L.layerGroup();
    PLACES.forEach((p) => {
      const m = L.circleMarker([p.lat, p.lon], { radius: 6, weight: 2, color: "#fff", fillColor: cssVar(`--t-${p.type.toLowerCase()}`), fillOpacity: 1, className: "place-dot" });
      m.bindTooltip(esc(p.name), { direction: "top", offset: [0, -6] });
      m.on("click", (e) => { L.DomEvent.stop(e); openPlaceCard(p.id); });
      m.addTo(placeLayer); placeDots.set(p.id, m);
    });

    map.on("click", () => closePlaceCard());
    const compact = () => document.body.classList.toggle("labels-compact", map.getZoom() < (isPhone() ? 8.25 : 7.5));
    map.on("zoomend", compact); map.whenReady(compact);
    map.fitBounds(L.geoJSON(AREAS).getBounds(), viewPadding());
    syncLayers();
  }

  function areaStyle(name) {
    const c = dColor(name);
    if (ui.mode === "plan" && ui.view === "trip") return name === cur
      ? { color: c, weight: 2.5, opacity: 0.9, fillColor: c, fillOpacity: 0.1 }
      : { color: c, weight: 0.8, opacity: 0.25, fillColor: c, fillOpacity: 0.03 };
    if (ui.mode === "explore") return { color: c, weight: 1, opacity: 0.5, fillColor: c, fillOpacity: 0.1 };
    return { color: c, weight: 1.2, opacity: 0.6, fillColor: c, fillOpacity: 0.2 };
  }
  function refreshAreas() {
    areaShapes.forEach((s, name) => s.setStyle(areaStyle(name)));
    document.body.classList.toggle("map-trip", ui.mode === "plan" && ui.view === "trip");
  }
  function onAreaClick(name) { if (ui.mode === "plan" && CIRC[name]) openCircuit(name); }

  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t); store.set("st-theme", t);
    if (!map) return;
    tiles.setUrl(BASEMAPS[basemap].url(t));
    placeDots.forEach((m, id) => m.setStyle({ fillColor: cssVar(`--t-${PLACES[id].type.toLowerCase()}`) }));
    if (cur && ui.view === "trip") drawRoute(cur, false);
  }

  /* ---------------- route drawing ---------------- */
  function drawRoute(d, animate = true) {
    clearRoute();
    const c = CIRC[d], casing = theme() === "dark" ? "#0a0c1a" : "#ffffff";
    const legs = [];
    c.days.forEach((day, di) => day.legs.forEach((l) => legs.push({ ...l, day: di })));

    legs.forEach((leg, i) => {
      const g = decode(leg.g);
      L.polyline(g, { color: casing, weight: 9, opacity: 0.85, interactive: false }).addTo(routeLayer);
      const line = L.polyline(g, { color: dayColor(leg.day), weight: 5, opacity: 1, className: "route-line" }).addTo(routeLayer);
      line.bindTooltip(`${fmtKm(leg.km)} · ${fmtDur(driveMin(leg.km))}`, { sticky: true });
      line._leg = leg; legLines.push(line);
      L.polyline(g, { color: "#fff", weight: 2, opacity: 0.7, interactive: false, className: "route-flow" }).addTo(routeLayer);
      if (animate && !reduceMotion) {
        const el = line.getElement();
        if (el && el.getTotalLength) {
          const len = el.getTotalLength();
          el.style.strokeDasharray = `${len} ${len}`; el.style.strokeDashoffset = len;
          setTimeout(() => {
            el.style.transition = `stroke-dashoffset ${Math.min(900, 300 + len / 3)}ms cubic-bezier(.4,0,.2,1)`;
            el.style.strokeDashoffset = 0;
            setTimeout(() => { el.style.strokeDasharray = ""; el.style.transition = ""; }, 1300);
          }, 350 + (i * 1000) / Math.max(1, legs.length));
        }
      }
    });

    // optional nature extensions: dashed green
    c.eco.forEach((e) => {
      const g = decode(e.g), col = cssVar("--t-eco");
      L.polyline(g, { color: casing, weight: 7, opacity: 0.8, interactive: false }).addTo(routeLayer);
      const ln = L.polyline(g, { color: col, weight: 4, opacity: 1, dashArray: "3 9", lineCap: "round", className: "route-line" }).addTo(routeLayer);
      ln.bindTooltip(`${esc(e.name)} · ${fmtKm(e.one)} one way`, { sticky: true });
      ln._leg = { day: -1, b: e.site, eco: true }; legLines.push(ln);
    });

    // pins: numbered in order of first visit; HQ gets the flag
    let n = 0;
    const put = (id, di, html, z) => {
      const p = PLACES[id];
      const icon = L.divIcon({ className: "pin-wrap", html, iconSize: [32, 32], iconAnchor: [16, 36] });
      const m = L.marker([p.lat, p.lon], { icon, zIndexOffset: z, title: p.name });
      m.on("mouseover", () => highlight(id, true)); m.on("mouseout", () => highlight(id, false));
      m.on("click", (ev) => { L.DomEvent.stop(ev); openStop(id, true); });
      m.addTo(pinLayer); m._day = di; pinMarkers.set(id, m);
    };
    c.days.forEach((day, di) => seqOf(day).forEach((id) => {
      if (pinMarkers.has(id)) return;
      const hq = PLACES[id].kind === "hq"; if (!hq) n++;
      put(id, di, `<div class="stop-pin" style="--c:${hq ? "var(--t-hq)" : dayColor(di)};--d:${animate ? 250 + n * 45 : 0}ms">${hq ? svg("flag") : `<span>${n}</span>`}</div>`, 1000 - n);
    }));
    c.eco.forEach((e) => { if (e.site !== null) put(e.site, -1, `<div class="stop-pin" style="--c:var(--t-eco)">${svg("leaf")}</div>`, 500); });
    applyDim();
  }
  function clearRoute() { routeLayer.clearLayers(); pinLayer.clearLayers(); pinMarkers.clear(); legLines = []; }
  function applyDim() {
    const di = ui.day;
    legLines.forEach((l) => { const e = l.getElement(); if (e) e.classList.toggle("dim", di >= 0 && l._leg.day >= 0 && l._leg.day !== di); });
    pinMarkers.forEach((m) => { const e = m.getElement() && m.getElement().querySelector(".stop-pin"); if (e) e.classList.toggle("is-dim", di >= 0 && m._day >= 0 && m._day !== di); });
  }
  function routeBounds(di = -1) {
    const pts = [];
    CIRC[cur].days.forEach((d, i) => { if (di < 0 || i === di) d.legs.forEach((l) => pts.push(...decode(l.g))); });
    return L.latLngBounds(pts);
  }
  function highlight(id, on) {
    const pin = pinMarkers.get(id), el = pin && pin.getElement() && pin.getElement().querySelector(".stop-pin");
    if (el) el.classList.toggle("is-hl", on);
    $$(`.stop[data-id="${id}"]`).forEach((r) => r.classList.toggle("is-hl", on));
    legLines.forEach((l) => {
      const e = l.getElement(); if (!e) return;
      const hit = l._leg.b === id;
      e.classList.toggle("hl", on && hit);
      e.classList.toggle("dim", (on && !hit) || (!on && ui.day >= 0 && l._leg.day >= 0 && l._leg.day !== ui.day));
    });
  }

  /* ---------------- district list & circuit view ---------------- */
  function renderDistrictGrid() {
    $("#districtGrid").innerHTML = DISTRICTS.map((d) => {
      const c = CIRC[d], n = c.days.length;
      return `<button type="button" class="d-btn" data-d="${esc(d)}" style="--c:${dColor(d)}"><span class="sw"></span><span class="nm">${esc(d)}</span><span class="ct">${n}d · ${Math.round(totalKm(c))} km</span></button>`;
    }).join("");
  }
  function showView(name) {
    ui.view = name;
    const id = ui.mode === "explore" ? "view-explore" : name === "trip" ? "view-trip" : "view-wizard";
    $$(".view").forEach((v) => v.classList.toggle("is-active", v.id === id));
    refreshAreas(); renderLegend(); syncLayers();
  }
  function openCircuit(d, instant = false) {
    cur = d; ui.day = -1; ui.open = null; closePlaceCard();
    setMode("plan", true);
    showView("trip"); renderTrip(); drawRoute(d, !instant);
    history.replaceState(null, "", "#d=" + encodeURIComponent(d));
    if (instant) map.fitBounds(routeBounds(), { ...viewPadding(), maxZoom: 13 }); else flyBounds(routeBounds(), 13);
    openSheet(true);
  }
  function backToList() {
    clearRoute(); cur = null; ui.day = -1;
    history.replaceState(null, "", location.pathname + location.search);
    showView("wizard");
    flyBounds(L.geoJSON(AREAS).getBounds(), 9);
  }
  function countUp(el, to, fmt) {
    if (reduceMotion) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / 900)), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function renderTrip() {
    const c = CIRC[cur], km = totalKm(c);
    const stopCount = new Set(c.days.flatMap((d) => seqOf(d)).filter((id) => PLACES[id].kind === "stop")).size;
    $("#tripTitle").textContent = `${cur} circuit`;
    $("#tripType").textContent = `${c.type} · ${c.days.length} day${c.days.length > 1 ? "s" : ""}`;
    const stats = [["stops", stopCount, (v) => Math.round(v)], ["km by road", km, (v) => Math.round(v).toLocaleString("en-IN")], ["hrs driving", km / SPEED_KMH, (v) => (v < 10 ? v.toFixed(1) : Math.round(v))]];
    $("#summary").innerHTML = stats.map((s, i) => `<div class="sum" style="animation-delay:${i * 80}ms"><b data-i="${i}">0</b><span>${s[0]}</span></div>`).join("");
    stats.forEach((s, i) => countUp($(`#summary b[data-i="${i}"]`), s[1], s[2]));
    $("#dayTabs").innerHTML = c.days.length > 1
      ? `<button class="day-tab" role="tab" data-day="-1" aria-selected="${ui.day < 0}" style="--c:var(--primary)">All days</button>` +
        c.days.map((d, i) => `<button class="day-tab" role="tab" data-day="${i}" aria-selected="${ui.day === i}" style="--c:${dayColor(i)}"><i></i>Day ${d.day}</button>`).join("")
      : "";
    renderStops(); renderLegend();
  }
  function stopRow(p, num, c, k, sub, more, open) {
    return `<li class="stop${open ? " open" : ""}" data-id="${p.id}" style="--c:${c};--delay:${Math.min(k * 40, 700)}ms">
      <button class="stop-row" type="button" aria-expanded="${open}">
        <span class="num">${num}</span>
        <span class="stop-main"><span class="stop-name">${esc(p.name)}</span>
          <span class="stop-sub"><span class="tdot" style="--tc:${typeColor(p.type)}"></span>${sub}</span></span>
        <span class="chev">${svg("chev")}</span>
      </button>
      <div class="stop-more"><div>${more}</div></div></li>`;
  }
  const dirLink = (p) => `<span class="tag"><a href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}" target="_blank" rel="noopener">Directions ↗</a></span>`;
  function renderStops() {
    const c = CIRC[cur]; let n = 0, k = 0, html = "";
    const seen = new Set();
    c.days.forEach((day, di) => {
      const col = dayColor(di), show = ui.day < 0 || ui.day === di, seq = seqOf(day);
      const fresh = seq.filter((id, i) => PLACES[id].kind === "stop" && !(di > 0 && i === 0)).length;
      if (show && c.days.length > 1) html += `<li class="day-label" style="--c:${col}">Day ${day.day}<span>${fresh} stops · ${fmtKm(day.km)}</span></li>`;
      seq.forEach((id, i) => {
        if (di > 0 && i === 0) return;                    // overnight stop is already listed on the previous day
        const p = PLACES[id], back = seen.has(id);
        if (!back) { seen.add(id); if (p.kind !== "hq") n++; }
        if (!show) return;
        if (i > 0) { const l = day.legs[i - 1]; html += `<li class="drive" style="--c:${col}">${i === 1 && di > 0 ? "Morning drive · " : ""}${fmtKm(l.km)} · ${fmtDur(driveMin(l.km))}</li>`; }
        const num = p.kind === "hq" ? svg("flag") : n;
        const sub = `${label(p)}${p.members ? ` · ${p.members.length} sites` : ""}${back ? " · end of circuit" : ""}`;
        const more = (p.details ? `<p>${esc(p.details)}</p>` : "") +
          (p.members ? `<p class="fine" style="text-align:left;margin:6px 0">Includes: ${p.members.map(esc).join("; ")}</p>` : "") +
          `<div class="meta"><span class="tag">${esc(p.district)}</span>${dirLink(p)}</div>`;
        html += stopRow(p, num, col, k++, sub, more, ui.open === id);
        if (i === seq.length - 1 && di < c.days.length - 1) html += `<li class="night">${svg("moon")}Stay overnight near ${esc(p.name)}</li>`;
      });
    });
    if (c.eco.length && ui.day < 0) {
      html += `<li class="day-label" style="--c:var(--t-eco)">Nature extensions<span>optional</span></li>`;
      c.eco.forEach((e) => {
        if (e.site === null) return;
        const p = PLACES[e.site], near = e.near !== null ? PLACES[e.near].name : "the circuit";
        const more = (p.details ? `<p>${esc(p.details)}</p>` : "") +
          `<div class="meta"><span class="tag">${fmtKm(e.one)} one way from ${esc(near)}</span><span class="tag">${esc(e.flag)}</span>${dirLink(p)}</div>`;
        html += stopRow(p, svg("leaf"), "var(--t-eco)", k++, `+${fmtKm(e.round)} round trip`, more, ui.open === e.site);
      });
    }
    $("#stops").innerHTML = html;
  }
  function openStop(id, fromMap = false) {
    ui.open = ui.open === id && !fromMap ? null : id;
    $$(".stop").forEach((li) => { const on = +li.dataset.id === ui.open; li.classList.toggle("open", on); $(".stop-row", li).setAttribute("aria-expanded", String(on)); });
    if (ui.open === null) return;
    if (isPhone() && fromMap) openSheet(true);
    flyToPlace(PLACES[id], 14);
    const li = $(`.stop[data-id="${id}"]`);
    if (li) setTimeout(() => li.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" }), 120);
  }
  function focusDay(di) {
    ui.day = di; ui.open = null;
    $$(".day-tab").forEach((b) => b.setAttribute("aria-selected", String(+b.dataset.day === di)));
    renderStops(); applyDim();
    flyBounds(routeBounds(di), 14);
  }
  function bindTrip() {
    const list = $("#stops");
    const idOf = (e) => { const s = e.target.closest(".stop"); return s ? +s.dataset.id : null; };
    list.addEventListener("mouseover", (e) => { const id = idOf(e); if (id !== null) highlight(id, true); });
    list.addEventListener("mouseout", (e) => { const id = idOf(e); if (id !== null) highlight(id, false); });
    list.addEventListener("click", (e) => { if (e.target.closest(".stop-row")) openStop(idOf(e)); });
    $("#dayTabs").addEventListener("click", (e) => { const b = e.target.closest(".day-tab"); if (b) focusDay(+b.dataset.day); });
    $("#editBtn").addEventListener("click", backToList);
    $("#shareBtn").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(location.href); toast("Link copied"); } catch (err) { toast("Copy the address bar to share"); }
    });
    $("#printBtn").addEventListener("click", () => window.print());
    $("#districtGrid").addEventListener("click", (e) => { const b = e.target.closest(".d-btn"); if (b) openCircuit(b.dataset.d); });
  }

  /* ---------------- place card ---------------- */
  let cardPlace = null;
  function openPlaceCard(id) {
    const p = PLACES[id]; cardPlace = id;
    const card = $("#placeCard");
    card.style.setProperty("--tc", typeColor(p.type)); card.style.setProperty("--c", dColor(p.district));
    $("#pcType").textContent = label(p); $("#pcName").textContent = p.name;
    $("#pcDistrict").innerHTML = `<i></i>${esc(p.district)}`; $("#pcDetails").textContent = p.details || "";
    $("#pcDirections").href = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
    card.hidden = false; card.style.animation = "none"; card.offsetHeight; card.style.animation = "";
  }
  function closePlaceCard() { $("#placeCard").hidden = true; cardPlace = null; }

  /* ---------------- explore ---------------- */
  const explore = { q: "", types: new Set() };
  function renderExplore() {
    $("#exploreTypes").innerHTML = Object.entries(TYPES).map(([k, t]) =>
      `<button type="button" class="f-chip" data-type="${k}" aria-pressed="${explore.types.has(k)}" style="--c:${typeColor(k)}"><i></i>${t.label}</button>`).join("");
    const q = explore.q.trim().toLowerCase();
    const list = PLACES.filter((p) => (!explore.types.size || explore.types.has(p.type)) && (!q || `${p.name} ${p.district} ${p.details}`.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
    $("#results").innerHTML = `<li class="res-count">${list.length} place${list.length === 1 ? "" : "s"}</li>` + (list.length
      ? list.map((p, i) => `<li><button class="res" type="button" data-id="${p.id}" style="--tc:${typeColor(p.type)};--delay:${Math.min(i * 20, 300)}ms">
          <span class="ic">${svg(TYPES[p.type].icon)}</span><span><strong>${esc(p.name)}</strong><small>${esc(p.district)} · ${label(p)}</small></span></button></li>`).join("")
      : `<li class="empty"><strong>Nothing found</strong>Try another word.</li>`);
  }
  function bindExplore() {
    let t;
    $("#search").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { explore.q = e.target.value; renderExplore(); }, 120); });
    $("#exploreTypes").addEventListener("click", (e) => {
      const b = e.target.closest(".f-chip"); if (!b) return;
      const k = b.dataset.type; explore.types.has(k) ? explore.types.delete(k) : explore.types.add(k);
      renderExplore();
    });
    $("#results").addEventListener("click", (e) => {
      const b = e.target.closest(".res"); if (!b) return;
      const p = PLACES[+b.dataset.id];
      if (isPhone()) openSheet(false);
      flyToPlace(p, 14); openPlaceCard(p.id);
    });
  }

  /* ---------------- shell ---------------- */
  function moveInk() {
    const a = $(".mode-btn.is-active"), ink = $(".mode-ink");
    ink.style.width = a.offsetWidth + "px"; ink.style.transform = `translateX(${a.offsetLeft}px)`;
  }
  function setMode(m, silent = false) {
    ui.mode = m;
    $$(".mode-btn").forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", String(on)); });
    moveInk();
    if (silent) return;
    showView(ui.view); openSheet(true);
  }
  function openSheet(open) {
    const s = $("#sheet");
    s.classList.toggle("collapsed", !open); document.body.classList.toggle("sheet-closed", !open);
    $("#sheetGrip").setAttribute("aria-expanded", String(open));
    $("#sheetGrip").setAttribute("aria-label", open ? "Collapse panel" : "Expand panel");
  }
  function renderLegend() {
    const lg = $("#legend");
    lg.style.display = "";
    if (ui.mode === "plan" && ui.view === "trip" && cur) {
      const c = CIRC[cur];
      lg.innerHTML = (c.days.length > 1 ? c.days.map((d, i) => `<span><i style="--c:${dayColor(i)}"></i>Day ${d.day}</span>`).join("") : `<span><i style="--c:${dayColor(0)}"></i>Circuit route</span>`) +
        (c.eco.length ? `<span><i style="--c:var(--t-eco)"></i>Nature extension</span>` : "");
    } else if (ui.mode === "explore") {
      lg.innerHTML = Object.entries(TYPES).map(([k, t]) => `<span><i style="--c:${typeColor(k)}"></i>${t.label}</span>`).join("");
    } else lg.style.display = "none";
  }
  let toastTimer;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  /* ---------------- boot ---------------- */
  function boot() {
    if (!PLACES.length || !window.L) {
      $("#loader p").textContent = "Couldn't load the map data. Keep the data folder next to index.html.";
      return;
    }
    initMap(); renderDistrictGrid(); renderExplore(); bindTrip(); bindExplore(); renderLegend(); refreshAreas();
    $$(".mode-btn").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    $("#themeToggle").addEventListener("click", () => applyTheme(theme() === "dark" ? "light" : "dark"));
    $("#basemaps").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setBasemap(b.dataset.bm); });
    $("#fitBtn").addEventListener("click", () => flyBounds(cur && ui.view === "trip" && ui.mode === "plan" ? routeBounds(ui.day) : L.geoJSON(AREAS).getBounds(), 13));
    $("#zoomIn").addEventListener("click", () => map.zoomIn());
    $("#zoomOut").addEventListener("click", () => map.zoomOut());
    $("#sheetGrip").addEventListener("click", () => openSheet($("#sheet").classList.contains("collapsed")));
    $("#pcClose").addEventListener("click", closePlaceCard);
    $("#pcStart").addEventListener("click", () => cardPlace !== null && openCircuit(PLACES[cardPlace].district));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePlaceCard(); });
    window.addEventListener("resize", () => { moveInk(); map.invalidateSize(); });
    requestAnimationFrame(moveInk);
    if (document.fonts) document.fonts.ready.then(moveInk);
    setTimeout(() => $("#loader").classList.add("done"), 300);
    const m = /d=([^&]+)/.exec(location.hash), d = m && decodeURIComponent(m[1]);
    if (d && CIRC[d]) setTimeout(() => openCircuit(d, true), 300);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
