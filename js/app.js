// Page: loads the data, prices the lodges with pricing.js and draws the map
// and the table. Leaflet is loaded as the global L in index.html.
import { DETECTION_WINDOW_H, inWindow, isSensitive, priceLodges, toMs } from './pricing.js';

const COMMON_NAMES = {
  'Aepyceros melampus': 'Impala',
  'Eudorcas thomsonii': "Thomson's gazelle",
  'Connochaetes taurinus': 'Blue wildebeest',
  'Equus quagga': 'Plains zebra',
  'Phacochoerus africanus': 'Common warthog',
  'Giraffa tippelskirchi': 'Masai giraffe',
  'Syncerus caffer': 'African buffalo',
  'Crocuta crocuta': 'Spotted hyena',
  'Loxodonta africana': 'African elephant',
  'Panthera leo': 'Lion',
  'Panthera pardus': 'Leopard',
  'Acinonyx jubatus': 'Cheetah',
};

// Marker colour per collared species. Picked to stand out on satellite imagery.
const COLLAR_COLOURS = {
  'Loxodonta africana': '#4fc3f7',
  'Panthera leo': '#ffb300',
  'Acinonyx jubatus': '#e040fb',
};
const TRAP_COLOUR = '#ffffff';

const commonName = (scientificName) => COMMON_NAMES[scientificName] ?? scientificName;
const usd = (amount) => `$${amount.toLocaleString('en-US')}`;
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const daysLabel = (days) => (days === 1 ? '1 day' : `${days} days`);
const formatTime = (time) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(toMs(time))) + ' EAT';

async function loadJson(name) {
  const response = await fetch(`data/${name}.json`);
  if (!response.ok) throw new Error(`Could not load data/${name}.json (${response.status})`);
  return response.json();
}

async function loadData() {
  const [lodges, deployments, observations, fixes, meta] = await Promise.all(
    ['lodges', 'deployments', 'observations', 'collars', 'meta'].map(loadJson),
  );
  // Sensitive species are dropped here, before anything is priced or drawn.
  return {
    lodges,
    deployments,
    observations: observations.filter((o) => !isSensitive(o.scientificName)),
    fixes: fixes.filter((f) => !isSensitive(f['individual-taxon-canonical-name'])),
    now: meta.generatedAt,
  };
}

function lodgeMarkers(rows) {
  return rows.map((row) =>
    L.marker([row.latitude, row.longitude], {
        icon: L.divIcon({
          className: '',
          iconSize: [0, 0],
          html: `<div class="lodge-label"><span>${escapeHtml(row.name)}</span><strong>${usd(row.price)}</strong></div>`,
        }),
      }).bindPopup(
        `<strong>${escapeHtml(row.name)}</strong><ul>
          <li>Base rate: ${usd(row.baseRate)}</li>
          <li>Floor and ceiling: ${usd(row.floor)} to ${usd(row.ceiling)}</li>
          <li>Score from detections: ${row.detectionScore.toFixed(1)}</li>
          <li>Score from collared animals: ${row.collarScore.toFixed(1)}</li>
          <li>Today's price: ${usd(row.price)}</li>
        </ul>`,
    ),
  );
}

function trapPopup(deployment, observations, now, windowDays) {
  const perSpecies = new Map();
  for (const obs of observations) {
    if (obs.deploymentID !== deployment.deploymentID) continue;
    if (!inWindow(obs.eventStart, now, windowDays * 24)) continue;
    const tally = perSpecies.get(obs.scientificName) ?? { events: 0, animals: 0 };
    tally.events += 1;
    tally.animals += obs.count;
    perSpecies.set(obs.scientificName, tally);
  }
  const lines = [...perSpecies]
    .sort((a, b) => b[1].events - a[1].events)
    .map(
      ([name, tally]) =>
        `<li>${escapeHtml(commonName(name))}: detections ${tally.events}, animals ${tally.animals}</li>`,
    );
  const body = lines.length ? `<ul>${lines.join('')}</ul>` : '<br>No detections.';
  return `<strong>Camera trap ${escapeHtml(deployment.deploymentID)}</strong><br>Last ${daysLabel(windowDays)}:${body}`;
}

// getWindowDays is a function, so a popup always uses the current slider value.
function trapLayer(deployments, observations, now, getWindowDays) {
  return L.layerGroup(
    deployments.map((deployment) =>
      L.circleMarker([deployment.latitude, deployment.longitude], {
        radius: 5,
        color: '#222',
        weight: 2,
        fillColor: TRAP_COLOUR,
        fillOpacity: 1,
      }).bindPopup(() => trapPopup(deployment, observations, now, getWindowDays())),
    ),
  );
}

function lastFixes(fixes) {
  const last = new Map();
  for (const fix of fixes) {
    const id = fix['individual-local-identifier'];
    if (!last.has(id) || toMs(fix.timestamp) > toMs(last.get(id).timestamp)) last.set(id, fix);
  }
  return [...last.values()];
}

function collarLayer(fixes) {
  return L.layerGroup(
    lastFixes(fixes).map((fix) => {
      const taxon = fix['individual-taxon-canonical-name'];
      const title = `${commonName(taxon)} ${fix['individual-local-identifier']}`;
      return L.circleMarker([fix['location-lat'], fix['location-long']], {
        radius: 8,
        color: '#222',
        weight: 2,
        fillColor: COLLAR_COLOURS[taxon] ?? '#9e9e9e',
        fillOpacity: 1,
      })
        .bindTooltip(escapeHtml(title))
        .bindPopup(
          `<strong>${escapeHtml(title)}</strong><br>
           Tag ${escapeHtml(fix['tag-local-identifier'])}<br>
           Last position: ${formatTime(fix.timestamp)}`,
        );
    }),
  );
}

// Draws everything that does not depend on the prices. Returns the map and
// the empty lodge layer, which is filled on every price update.
function drawMap(data, getWindowDays) {
  const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 18,
      attribution:
        'Tiles &copy; Esri. Source: Esri, Maxar, Earthstar Geographics and the GIS User Community',
    },
  );
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
  const overlays = {
    'Camera traps': trapLayer(data.deployments, data.observations, data.now, getWindowDays),
    'Collared animals': collarLayer(data.fixes),
    Lodges: L.layerGroup(),
  };

  const map = L.map('map', { layers: [satellite, ...Object.values(overlays)] });
  L.control.layers({ Satellite: satellite, OpenStreetMap: osm }, overlays, { collapsed: false }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);

  const points = [
    ...data.lodges.map((l) => [l.latitude, l.longitude]),
    ...data.deployments.map((d) => [d.latitude, d.longitude]),
    ...lastFixes(data.fixes).map((f) => [f['location-lat'], f['location-long']]),
  ];
  map.fitBounds(points, { padding: [40, 40] });
  return { map, lodgeGroup: overlays.Lodges };
}

function drawLegend() {
  const entries = [
    [TRAP_COLOUR, 'Camera trap'],
    ...Object.entries(COLLAR_COLOURS).map(([taxon, colour]) => [colour, `Collared ${commonName(taxon).toLowerCase()}, last position`]),
  ];
  document.getElementById('legend').innerHTML = entries
    .map(([colour, label]) => `<span><i class="dot" style="background:${colour}"></i>${escapeHtml(label)}</span>`)
    .join('');
}

function drawTable(rows) {
  document.getElementById('lodge-rows').innerHTML = rows
    .map((row) => {
      const note = row.price === row.ceiling ? '<span class="note">at ceiling</span>' : '';
      return `<tr>
        <td>${escapeHtml(row.name)}</td>
        <td class="num">${usd(row.baseRate)}</td>
        <td class="num">${row.score.toFixed(1)}</td>
        <td class="num price">${usd(row.price)}${note}</td>
      </tr>`;
    })
    .join('');
}

async function main() {
  const status = document.getElementById('status');
  try {
    const data = await loadData();
    const slider = document.getElementById('window-days');
    slider.value = DETECTION_WINDOW_H / 24;
    const windowDays = () => Number(slider.value);
    const { map, lodgeGroup } = drawMap(data, windowDays);

    const update = () => {
      const rows = priceLodges(data, data.now, windowDays() * 24);
      map.closePopup();
      lodgeGroup.clearLayers();
      lodgeMarkers(rows).forEach((marker) => lodgeGroup.addLayer(marker));
      drawTable(rows);
      document.getElementById('window-label').textContent = daysLabel(windowDays());
    };
    slider.addEventListener('input', update);
    update();
    drawLegend();
    status.textContent = `Prices as of ${formatTime(data.now)}.`;
  } catch (error) {
    status.textContent = `Something went wrong: ${error.message}`;
    status.classList.add('error');
    throw error;
  }
}

main();
