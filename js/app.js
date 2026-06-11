// ── State
const RESOLVED_TTL_MS = 48 * 60 * 60 * 1000;

let reports = JSON.parse(localStorage.getItem('gwrc_reports') || '[]');
let archivedReports = JSON.parse(localStorage.getItem('gwrc_reports_archive') || '[]');
let supabaseClient = null;
let supabaseArchiveEnabled = false;
let currentLat = null;
let currentLng = null;
let selectedCat = null;
let reportPhotos = [];
/** Max images per report (mobile-safe memory / UX cap). */
const MAX_REPORT_PHOTOS = 12;
let currentFilter = 'all';
let currentRequestFilter = 'all';
let currentParkFilter = 'all';
let selectedUserPark = null;
let activeReportIdx = null;
let leafletMap = null;
let userLocMap = null;
let userLocMarker = null;
let userLocParkHighlightLayer = null;
let ideaRequestMap = null;
let ideaRequestMarker = null;
let ideaRequestLat = null;
let ideaRequestLng = null;
let ideaParkHighlightLayer = null;
/** Admin UI: 'data' (charts & tables) | 'map' (map + lists) */
let adminView = 'map';
/** Map tab only: which pins to show */
let mapPinFilter = 'all';
let currentAdminTable = 'reports';
let adminInsightsIdeaChart = null;
let adminInsightsIssueChart = null;
let adminChartByParkReports = null;
let adminChartByParkRequests = null;
let adminIssueMixChart = null;
let adminRequestMixChart = null;
let adminTrendChart = null;
let dataHeatMap = null;
let dataHeatParkFilter = 'all';
let dataHeatCategoryFilter = 'all';
/** Park filter for admin summary charts only ('all' or park name) */
let insightsChartParkFilter = 'all';
/** Admin trends line chart: '1w' | '1m' | '6m' | '1y' | '3y' | 'all' */
let adminTrendRange = '1y';

/** Approximate map framing for each park (south-west, north-east). Keys must match park dropdown option values. */
const PARK_MAP_BOUNDS = {
  'Akatarawa Forest': [
    [-41.195, 174.985],
    [-41.015, 175.195]
  ],
  'Battle Hill Farm Forest Park': [
    [-41.145, 174.895],
    [-41.078, 174.955]
  ],
  'Belmont Regional Park': [
    [-41.35, 174.81],
    [-41.26, 174.905]
  ],
  'East Harbour Regional Park': [
    [-41.38, 174.88],
    [-41.24, 175.06]
  ],
  'Kaitoke Regional Park': [
    [-41.115, 175.175],
    [-41.045, 175.275]
  ],
  'Pakuratahi Forest': [
    [-41.135, 175.115],
    [-41.055, 175.265]
  ],
  'Queen Elizabeth Park': [
    [-41.015, 174.915],
    [-40.955, 175.035]
  ],
  'Wainuiomata Recreation Area': [
    [-41.305, 174.915],
    [-41.225, 174.975]
  ],
  'Lake Wairarapa': [
    [-41.32, 175.0],
    [-41.05, 175.42]
  ],
  'Lake Ōnoke': [
    [-41.5, 175.18],
    [-41.42, 175.32]
  ],
  'Lake Pounui': [
    [-41.46, 175.0],
    [-41.38, 175.14]
  ],
  'Lake Waitawa': [
    [-41.12, 174.85],
    [-41.02, 175.0]
  ],
  'Lake Kohangatera': [
    [-41.4, 175.05],
    [-41.34, 175.13]
  ],
  'Lake Kohangapiripiric': [
    [-41.39, 175.06],
    [-41.32, 175.15]
  ]
};

function getParkMapBounds(parkName) {
  if (!parkName || typeof L === 'undefined') return null;
  const corners = PARK_MAP_BOUNDS[parkName];
  if (!corners) return null;
  return L.latLngBounds(corners);
}

const REQUEST_CATEGORIES = [
  {
    name: 'Amenities',
    keywords: ['toilet', 'bathroom', 'bench', 'seating', 'table', 'picnic', 'bbq', 'barbecue', 'bin', 'rubbish', 'water fountain', 'drinking water']
  },
  {
    name: 'Tracks & Access',
    keywords: ['track', 'trail', 'path', 'walkway', 'bridge', 'gate', 'entrance', 'access', 'accessibility', 'parking', 'car park', 'ramp', 'stairs']
  },
  {
    name: 'Safety & Security',
    keywords: ['unsafe', 'danger', 'hazard', 'lighting', 'light', 'security', 'crime', 'injury', 'slippery', 'fence', 'broken']
  },
  {
    name: 'Family & Recreation',
    keywords: ['playground', 'play area', 'swing', 'slide', 'bike', 'cycle', 'pump track', 'sport', 'recreation']
  },
  {
    name: 'Nature & Environment',
    keywords: ['tree', 'plant', 'native', 'restoration', 'weed', 'pest', 'habitat', 'wildlife', 'erosion', 'stream']
  },
  {
    name: 'Facilities Upgrades',
    keywords: ['sign', 'signage', 'wayfinding', 'shelter', 'shade', 'upgrade', 'improve', 'maintenance', 'repair']
  },
  {
    name: 'Events & Community',
    keywords: ['event', 'community', 'festival', 'market', 'program', 'workshop', 'education']
  }
];

function categorizeIdeaRequestText(text) {
  const source = String(text || '').toLowerCase();
  if (!source) return 'Other';
  let bestCategory = 'Other';
  let bestScore = 0;
  REQUEST_CATEGORIES.forEach(cat => {
    let score = 0;
    cat.keywords.forEach(kw => {
      if (source.includes(kw)) score += 1;
    });
    if (score > bestScore) {
      bestScore = score;
      bestCategory = cat.name;
    }
  });
  return bestCategory;
}

function categorizeIdeaRequestTextMulti(text) {
  const source = String(text || '').toLowerCase();
  if (!source) return ['Other'];
  const matches = [];
  REQUEST_CATEGORIES.forEach(cat => {
    let score = 0;
    cat.keywords.forEach(kw => {
      if (source.includes(kw)) score += 1;
    });
    if (score > 0) matches.push(cat.name);
  });
  return matches.length ? matches : ['Other'];
}

function getIdeaRequestCategories(report) {
  if (!report || report.type !== 'Idea') return ['Other'];
  const validNames = REQUEST_CATEGORIES.map(c => c.name).concat(['Other']);
  const fromArray = Array.isArray(report.requestCategories)
    ? report.requestCategories.filter(c => validNames.includes(c))
    : [];
  if (fromArray.length) return Array.from(new Set(fromArray));
  const single = report.requestCategory;
  if (typeof single === 'string' && validNames.includes(single)) return [single];
  return categorizeIdeaRequestTextMulti(report.description);
}

function ensureIdeaRequestCategories() {
  let changed = false;
  reports.forEach(r => {
    if (r.type !== 'Idea') return;
    const nextMulti = categorizeIdeaRequestTextMulti(r.description);
    const nextPrimary = nextMulti[0] || 'Other';
    const prevMulti = Array.isArray(r.requestCategories) ? r.requestCategories : [];
    if (r.requestCategory !== nextPrimary) {
      r.requestCategory = nextPrimary;
      changed = true;
    }
    if (JSON.stringify(prevMulti) !== JSON.stringify(nextMulti)) {
      r.requestCategories = nextMulti;
      changed = true;
    }
  });
  if (changed) saveReports();
}

/** One-time demo dataset for presentations; bump version to re-seed after clearing localStorage. */
const DEMO_SEED_VERSION = '1';

const DEMO_PARK_NAMES = Object.keys(PARK_MAP_BOUNDS);

function demoPointInPark(parkName, salt) {
  const corners = PARK_MAP_BOUNDS[parkName];
  if (!corners) return { lat: null, lng: null };
  const [sw, ne] = corners;
  const r1 = ((Math.sin(salt * 127.1) * 43758.5453) % 1 + 1) % 1;
  const r2 = ((Math.sin(salt * 311.7 + 19) * 43758.5453) % 1 + 1) % 1;
  const lat = sw[0] + r1 * (ne[0] - sw[0]);
  const lng = sw[1] + r2 * (ne[1] - sw[1]);
  return { lat, lng };
}

function demoDateLabel(ms) {
  return new Date(ms).toLocaleDateString('en-NZ', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

const DEMO_ISSUE_DESCS = [
  'Picnic shelter roof panel loose — needs inspection.',
  'Large branch partially blocking the main walking track.',
  'Drainage ditch overflowing after rain; muddy crossing.',
  'Graffiti on the toilet block exterior wall.',
  'Broken boardwalk plank — trip hazard.',
  'Fallen tree across fire road; not passable by vehicle.',
  'Overgrown gorse narrowing the track edge.',
  'Damaged gate latch; gate swings open in wind.',
  'Missing wayfinding sign at track junction.',
  'Fence wire loose near paddock boundary.',
  'Flooded section of path after heavy rain.',
  'Vandalised information board; glass cracked.',
  'Handrail missing bolts on stepped section.',
  'Slippery algae build-up on wooden steps.',
  'Rubbish bin damaged; lid will not close.',
  'Large pothole forming on gravel access road.',
  'Broken seat bolt on bench overlooking stream.',
  'Track erosion widening after recent storms.',
  'Damaged cattle grid — noisy and uneven.',
  'Blocked culvert causing water across path.',
  'Play area softfall displaced near swing set.',
  'Damaged bridge handrail on secondary track.',
  'Overgrown blackberry encroaching on path.',
  'Lighting pole leaning slightly on carpark loop.',
  'Broken drinking fountain handle; water dribbling.',
  'Sign post rotted at base; sign tilting.',
  'Mud slide on steep section after rain.',
  'Graffiti tags on picnic table surface.',
  'Wobbly stile; needs tightening or replacement.',
  'Tree root uplift creating uneven surface.',
  'Damaged wire on dog exercise area fence.',
  'Carpark line marking faded; unclear bays.',
  'Loose gravel on sharp bend — skidding risk for bikes.',
  'Broken latch on toilet door interior.',
  'Weeds blocking sight lines at road crossing.',
  'Damaged steps on lookout approach.',
  'Large dead branch hung up in canopy above track.',
  'Flooding at low point on shared path.',
  'Vandalism on map case; map missing.',
  'Broken bike rack bolt at visitor area.',
  'Overgrown matagouri reducing path width.',
  'Shelter gutter blocked; water dripping on users.',
  'Rock fall small stones on track below bluff.',
  'Worn anti-slip strips on boardwalk.',
  'Damaged interpretation panel hinge.',
  'Stream crossing stepping stones shifted.',
  'Carpark barrier arm not returning fully.',
  'Exposed footing on bridge approach.',
  'Rubbish scattered near remote bin site.',
  'Track marker post missing after maintenance.'
];

const DEMO_ISSUE_CATS = [
  'Damaged infrastructure',
  'Fallen tree / debris',
  'Overgrown vegetation',
  'Flooding / drainage',
  'Vandalism / graffiti',
  'Other'
];
const DEMO_HEAT_CATEGORY_NAMES = [
  'Amenities',
  'Tracks & Access',
  'Safety & Security',
  'Family & Recreation',
  'Nature & Environment',
  'Facilities Upgrades',
  'Events & Community',
  'Other'
];

function buildDemoIssueReports() {
  const now = Date.now();
  const out = [];
  for (let i = 0; i < 50; i++) {
    const park = DEMO_PARK_NAMES[i % DEMO_PARK_NAMES.length];
    const category = DEMO_ISSUE_CATS[i % DEMO_ISSUE_CATS.length];
    const description = DEMO_ISSUE_DESCS[i];
    const statusRoll = i % 10;
    let status = 'New';
    let resolvedAt = undefined;
    if (statusRoll >= 7) status = 'In Progress';
    if (statusRoll === 9) {
      status = 'Resolved';
      resolvedAt = now - (i + 3) * 3600000;
    }
    const hasLoc = i % 11 !== 0;
    const pt = hasLoc ? demoPointInPark(park, i + 400) : { lat: null, lng: null };
    const row = {
      id: 'GW-DEMO-' + String(i + 1).padStart(3, '0'),
      park,
      category,
      description,
      photo: null,
      lat: pt.lat,
      lng: pt.lng,
      status,
      createdAt: now - (50 - i) * 52000000,
      date: demoDateLabel(now - (50 - i) * 52000000)
    };
    if (resolvedAt != null) row.resolvedAt = resolvedAt;
    out.push(row);
  }
  return out;
}

const DEMO_IDEA_DESCS = [
  'More picnic tables and a BBQ area near the playground.',
  'Better signage at the main track junctions for first-time visitors.',
  'Additional bike parking racks by the visitor shelter.',
  'Native tree planting day with community volunteers.',
  'Improved lighting along the path from the carpark to toilets.',
  'A small pump track for kids learning to ride.',
  'Extra rubbish bins on the busiest loop walk.',
  'Wheelchair-friendly ramp at the stile near the wetland.',
  'Seasonal community market space with power for stalls.',
  'Repair and repaint the information shelter roof.',
  'More drinking fountains along the long-distance track.',
  'Educational workshop on local birdlife for families.',
  'Shade sails over the popular picnic lawn.',
  'Clearer wayfinding to the waterfall viewpoint.',
  'Fence repair near the farm boundary for dog safety.',
  'Wildlife habitat boxes for native birds.',
  'Festival-friendly flat area for small outdoor events.',
  'Upgrade the playground swings and slide surface.',
  'Better stormwater drainage on the shared path.',
  'Security lighting timer adjusted for earlier winter evenings.',
  'Community planting to restore a degraded stream edge.',
  'Shelter with seating at the mid-track rest point.',
  'Trail maintenance weekend — volunteers welcome.',
  'More benches with views over the harbour.',
  'Interpretive signs about local Māori history.',
  'Portable toilet during peak summer weekends.',
  'Lighting on the bridge for evening walkers.',
  'Nature education program for local schools.',
  'Additional car park capacity for busy Saturdays.',
  'Repair broken steps on the lookout track.',
  'Weed control program focused on old man’s beard.',
  'Shade trees planted along hot exposed sections.',
  'Community bike skills clinic in the open grass area.',
  'Better gate design for mobility scooters.',
  'Restoration planting of native understory.',
  'Outdoor fitness stations spaced along the loop.',
  'Winter lecture series on conservation in the region.',
  'Picnic shelter reservation system for large groups.',
  'Improved bridge decking for wet conditions.',
  'Pest control information board for trampers.',
  'Family-friendly scavenger hunt trail markers.',
  'More water fountains near the sports field edge.',
  'Track widening on the busiest 500 m section.',
  'Community working bee to paint park furniture.',
  'Safety reflectors on posts where the path meets the road.',
  'Native nursery open day for locals.',
  'Upgrade playground fencing for younger children.',
  'Flood resilience work at the low stream crossing.',
  'Evening bat walk event with a guide.',
  'Additional shade at the existing playground.',
  'Wayfinding app QR codes on major signs.'
];

function buildDemoIdeaRequests() {
  const now = Date.now();
  const out = [];
  for (let i = 0; i < 50; i++) {
    const park = DEMO_PARK_NAMES[(i * 3) % DEMO_PARK_NAMES.length];
    const description = DEMO_IDEA_DESCS[i];
    const statusRoll = (i + 2) % 10;
    let status = 'New';
    let resolvedAt = undefined;
    if (statusRoll >= 7) status = 'In Progress';
    if (statusRoll === 9) {
      status = 'Resolved';
      resolvedAt = now - (i + 5) * 3600000;
    }
    const hasLoc = i % 9 !== 0;
    const pt = hasLoc ? demoPointInPark(park, i + 900) : { lat: null, lng: null };
    const row = {
      id: 'GW-DI-' + String(i + 1).padStart(3, '0'),
      type: 'Idea',
      park,
      category: 'Park improvement request',
      description,
      requestCategory: categorizeIdeaRequestText(description),
      requestCategories: categorizeIdeaRequestTextMulti(description),
      photo: null,
      lat: pt.lat,
      lng: pt.lng,
      status,
      createdAt: now - (50 - i) * 48000000,
      date: demoDateLabel(now - (50 - i) * 48000000)
    };
    if (resolvedAt != null) row.resolvedAt = resolvedAt;
    out.push(row);
  }
  return out;
}

const DEMO_HEAT_DESC_BY_CATEGORY = {
  Amenities: [
    'Add more drinking fountains and picnic seating near popular areas.',
    'Install extra rubbish bins and refill points by trail entries.',
    'Improve toilet amenities and shade near the visitor zone.'
  ],
  'Tracks & Access': [
    'Improve trail signage and widen access on busy route sections.',
    'Repair rough track surfaces and add clearer wayfinding posts.',
    'Upgrade bridge approaches and improve mobility access points.'
  ],
  'Safety & Security': [
    'Add better path lighting and reflective markers near crossings.',
    'Improve safety barriers and visibility at high-risk corners.',
    'Install emergency location markers and clear safety guidance.'
  ],
  'Family & Recreation': [
    'Expand playground features and add family rest areas.',
    'Add beginner bike-friendly recreation loops and seating.',
    'Improve family picnic lawns with shade and activity space.'
  ],
  'Nature & Environment': [
    'Increase native planting and habitat restoration in key areas.',
    'Add pest-control support and weed removal for biodiversity.',
    'Restore stream-edge ecology and protect wildlife habitat zones.'
  ],
  'Facilities Upgrades': [
    'Upgrade visitor shelter facilities and improve maintenance access.',
    'Renew signs, boardwalk sections, and high-use park infrastructure.',
    'Improve seating, railings, and utility fixtures in key nodes.'
  ],
  'Events & Community': [
    'Support community events with better gathering infrastructure.',
    'Add spaces for workshops and local volunteer activities.',
    'Improve facilities for education programs and public events.'
  ],
  Other: [
    'General park improvement request for visitor experience.',
    'Community request to enhance usability in this park area.',
    'Suggested improvement not captured by standard categories.'
  ]
};

function buildDenseDemoIdeaRequests() {
  const now = Date.now();
  const out = [];
  const perCategory = 100;
  let globalIdx = 0;
  DEMO_HEAT_CATEGORY_NAMES.forEach((category, catIdx) => {
    const descriptionOptions = DEMO_HEAT_DESC_BY_CATEGORY[category] || DEMO_HEAT_DESC_BY_CATEGORY.Other;
    for (let i = 0; i < perCategory; i++) {
      const park = DEMO_PARK_NAMES[(i + catIdx * 2) % DEMO_PARK_NAMES.length];
      const pt = demoPointInPark(park, 3000 + catIdx * 1000 + i * 17);
      const description =
        descriptionOptions[i % descriptionOptions.length] +
        ' (' + park + ' hotspot ' + String((i % 5) + 1) + ')';
      const statusRoll = (globalIdx + 3) % 10;
      let status = 'New';
      let resolvedAt = undefined;
      if (statusRoll >= 7) status = 'In Progress';
      if (statusRoll === 9) {
        status = 'Resolved';
        resolvedAt = now - (globalIdx + 4) * 3600000;
      }
      const createdAt = now - (900 - globalIdx) * 21600000;
      const row = {
        id: 'GW-DHX-' + String(globalIdx + 1).padStart(4, '0'),
        type: 'Idea',
        park,
        category: 'Park improvement request',
        description,
        requestCategory: category,
        requestCategories: [category],
        photo: null,
        lat: pt.lat,
        lng: pt.lng,
        status,
        createdAt,
        date: demoDateLabel(createdAt)
      };
      if (resolvedAt != null) row.resolvedAt = resolvedAt;
      out.push(row);
      globalIdx += 1;
    }
  });
  return out;
}

function buildDenseDemoIssueReports() {
  const now = Date.now();
  const out = [];
  const total = 400;
  for (let i = 0; i < total; i++) {
    const park = DEMO_PARK_NAMES[(i * 5 + 2) % DEMO_PARK_NAMES.length];
    const category = DEMO_ISSUE_CATS[i % DEMO_ISSUE_CATS.length];
    const description = DEMO_ISSUE_DESCS[i % DEMO_ISSUE_DESCS.length];
    const pt = demoPointInPark(park, 7000 + i * 19);
    const statusRoll = (i + 1) % 10;
    let status = 'New';
    let resolvedAt = undefined;
    if (statusRoll >= 6) status = 'In Progress';
    if (statusRoll === 9) {
      status = 'Resolved';
      resolvedAt = now - (i + 6) * 3600000;
    }
    const createdAt = now - (total - i) * 86400000 / 1.15;
    const row = {
      id: 'GW-DRX-' + String(i + 1).padStart(4, '0'),
      park,
      category,
      description,
      photo: null,
      lat: pt.lat,
      lng: pt.lng,
      status,
      createdAt,
      date: demoDateLabel(createdAt)
    };
    if (resolvedAt != null) row.resolvedAt = resolvedAt;
    out.push(row);
  }
  return out;
}

function maybeSeedDemoReports() {
  const key = 'gwrc_demo_seed_v' + DEMO_SEED_VERSION;
  if (localStorage.getItem(key)) return;
  const seed = [...buildDemoIssueReports(), ...buildDemoIdeaRequests()];
  reports = [...seed, ...reports];
  saveReports();
  localStorage.setItem(key, '1');
}

function maybeSeedDenseIdeaRequests() {
  const key = 'gwrc_demo_dense_ideas_v1';
  if (localStorage.getItem(key)) return;
  const seedIdeas = buildDenseDemoIdeaRequests();
  reports = [...seedIdeas, ...reports];
  saveReports();
  localStorage.setItem(key, '1');
}

function maybeSeedDenseIssueReports() {
  const key = 'gwrc_demo_dense_reports_v1';
  if (localStorage.getItem(key)) return;
  const seedReports = buildDenseDemoIssueReports();
  reports = [...seedReports, ...reports];
  saveReports();
  localStorage.setItem(key, '1');
}

// ── Persistence
function saveReports() {
  localStorage.setItem('gwrc_reports', JSON.stringify(reports));
}

function saveArchivedReports() {
  localStorage.setItem('gwrc_reports_archive', JSON.stringify(archivedReports));
}

function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;
  if (typeof window === 'undefined') return null;
  if (!window.supabase || !window.supabase.createClient) return null;
  const url = String(window.GWRC_SUPABASE_URL || '').trim();
  const key = String(window.GWRC_SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return null;
  try {
    supabaseClient = window.supabase.createClient(url, key);
    supabaseArchiveEnabled = true;
  } catch (e) {
    console.error(e);
    supabaseClient = null;
    supabaseArchiveEnabled = false;
  }
  return supabaseClient;
}

function toIsoOrNull(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function archiveRowFromRecord(record) {
  return {
    report_id: String(record.id || ''),
    type: record.type === 'Idea' ? 'Idea' : 'Report',
    park: record.park || null,
    status: record.status || null,
    resolved_at: toIsoOrNull(record.resolvedAt),
    archived_at: toIsoOrNull(record.archivedAt),
    privacy_scrubbed_at: toIsoOrNull(record.privacyScrubbedAt),
    payload: record
  };
}

function submissionRowFromRecord(record) {
  return {
    report_id: String(record.id || ''),
    type: record.type === 'Idea' ? 'Idea' : 'Report',
    park: record.park || null,
    status: record.status || 'New',
    resolved_at: toIsoOrNull(record.resolvedAt),
    payload: record,
    created_at: toIsoOrNull(record.createdAt) || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

async function upsertSubmissionToSupabase(record) {
  const client = getSupabaseClient();
  if (!client || !record || !record.id) return;
  try {
    const row = submissionRowFromRecord(record);
    const { error } = await client.from('gwrc_submissions').upsert(row, { onConflict: 'report_id' });
    if (error) throw error;
  } catch (e) {
    console.error(e);
  }
}

async function deleteSubmissionsFromSupabase(reportIds) {
  const client = getSupabaseClient();
  if (!client || !reportIds || !reportIds.length) return;
  try {
    const { error } = await client.from('gwrc_submissions').delete().in('report_id', reportIds);
    if (error) throw error;
  } catch (e) {
    console.error(e);
  }
}

async function upsertArchivedRecordsToSupabase(recordsToSync) {
  if (!recordsToSync || !recordsToSync.length) return;
  const client = getSupabaseClient();
  if (!client) return;
  const rows = recordsToSync
    .filter(r => r && r.id)
    .map(archiveRowFromRecord);
  if (!rows.length) return;
  try {
    const { error } = await client
      .from('gwrc_archived_reports')
      .upsert(rows, { onConflict: 'report_id' });
    if (error) throw error;
    const now = Date.now();
    archivedReports.forEach(r => {
      if (!r || !r.id) return;
      if (!rows.some(x => x.report_id === r.id)) return;
      r.supabaseSyncedAt = now;
    });
    saveArchivedReports();
    await deleteSubmissionsFromSupabase(rows.map(x => x.report_id));
  } catch (e) {
    console.error(e);
  }
}

async function syncUnsyncedArchivedReportsToSupabase() {
  const unsynced = archivedReports.filter(r => !Number.isFinite(r.supabaseSyncedAt));
  if (!unsynced.length) return;
  await upsertArchivedRecordsToSupabase(unsynced);
}

async function refreshArchivedSummaryFromSupabase() {
  const host = document.getElementById('adminArchiveSummary');
  if (!host) return;
  const client = getSupabaseClient();
  if (!client) {
    host.innerHTML = '<div class="empty-state"><div class="empty-state-title">Archive not configured</div><div class="empty-state-sub">Set Supabase URL and anon key to load shared archived records.</div></div>';
    return;
  }
  host.innerHTML = '<div class="empty-state"><div class="empty-state-title">Loading archived records…</div></div>';
  try {
    const [{ count, error: countErr }, { data, error: listErr }] = await Promise.all([
      client.from('gwrc_archived_reports').select('*', { count: 'exact', head: true }),
      client
        .from('gwrc_archived_reports')
        .select('report_id,type,park,status,resolved_at,archived_at,privacy_scrubbed_at')
        .order('archived_at', { ascending: false })
        .limit(8)
    ]);
    if (countErr) throw countErr;
    if (listErr) throw listErr;
    const total = Number.isFinite(count) ? count : 0;
    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) {
      host.innerHTML = '<div class="empty-state"><div class="empty-state-title">No archived records yet</div><div class="empty-state-sub">Resolved reports and suggestions will appear here.</div></div>';
      return;
    }
    const html = rows
      .map(r => {
        const archivedDate = r.archived_at
          ? new Date(r.archived_at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })
          : '—';
        const scrubbedLabel = r.privacy_scrubbed_at ? 'Scrubbed' : 'Pending scrub';
        return (
          '<div class="report-row report-row--request">' +
            '<div class="report-thumb-placeholder">🗂️</div>' +
            '<div class="report-info">' +
              '<div class="report-cat-wrap"><div class="report-cat">' + escapeHtml(r.type || 'Record') + '</div><span class="report-theme-chip">' + escapeHtml(r.park || 'No park') + '</span></div>' +
              '<div class="report-meta">' + escapeHtml(r.report_id || '—') + ' · Archived ' + escapeHtml(archivedDate) + '</div>' +
            '</div>' +
            '<span class="report-badge badge-progress">' + escapeHtml(scrubbedLabel) + '</span>' +
          '</div>'
        );
      })
      .join('');
    host.innerHTML =
      '<div class="reports-title-block" style="margin-bottom:8px;"><label class="reports-filter-label">Archived in Supabase</label><div class="report-meta">' + total + ' total</div></div>' +
      html;
  } catch (e) {
    console.error(e);
    host.innerHTML = '<div class="empty-state"><div class="empty-state-title">Could not load archive</div><div class="empty-state-sub">Check Supabase table and API key configuration.</div></div>';
  }
}

function archiveResolvedRecord(record, nowMs) {
  if (!record) return;
  const copy = { ...record };
  if (!Number.isFinite(copy.resolvedAt)) copy.resolvedAt = nowMs;
  if (!Number.isFinite(copy.archivedAt)) copy.archivedAt = nowMs;
  const idx = archivedReports.findIndex(x => x && x.id === copy.id);
  if (idx >= 0) archivedReports[idx] = { ...archivedReports[idx], ...copy };
  else archivedReports.unshift(copy);
}

function stripLocationMetadataFromRecord(record) {
  if (!record) return false;
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(record, 'lat')) {
    delete record.lat;
    changed = true;
  }
  if (Object.prototype.hasOwnProperty.call(record, 'lng')) {
    delete record.lng;
    changed = true;
  }
  return changed;
}

function stripImageMetadataFromDataUrl(dataUrl) {
  return new Promise(resolve => {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 1;
        canvas.height = img.naturalHeight || img.height || 1;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0);
        // Re-encoding via canvas removes embedded EXIF metadata.
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      } catch (e) {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function scrubArchivedResolvedPrivacyData() {
  const cutoff = Date.now() - RESOLVED_TTL_MS;
  let changed = false;
  const scrubbedForSync = [];
  for (const r of archivedReports) {
    const stamp = Number.isFinite(r.resolvedAt) ? r.resolvedAt : r.archivedAt;
    if (!Number.isFinite(stamp) || stamp > cutoff) continue;
    if (r.privacyScrubbedAt) continue;

    if (Array.isArray(r.photos) && r.photos.length) {
      const sanitized = [];
      for (const p of r.photos) {
        sanitized.push(await stripImageMetadataFromDataUrl(p));
      }
      r.photos = sanitized;
      changed = true;
    } else if (typeof r.photo === 'string' && r.photo) {
      r.photo = await stripImageMetadataFromDataUrl(r.photo);
      changed = true;
    }

    if (stripLocationMetadataFromRecord(r)) changed = true;
    r.privacyScrubbedAt = Date.now();
    scrubbedForSync.push(r);
    changed = true;
  }
  if (changed) {
    saveArchivedReports();
    void upsertArchivedRecordsToSupabase(scrubbedForSync);
  }
}

function shouldArchiveResolvedNow(record, nowMs) {
  if (!record || record.status !== 'Resolved') return false;
  const resolvedAt = Number.isFinite(record.resolvedAt) ? record.resolvedAt : NaN;
  if (!Number.isFinite(resolvedAt)) return false;
  return nowMs - resolvedAt >= RESOLVED_TTL_MS;
}

async function buildScrubbedArchiveRecord(record, nowMs) {
  const copy = { ...record };
  if (Array.isArray(copy.photos) && copy.photos.length) {
    const sanitized = [];
    for (const p of copy.photos) {
      sanitized.push(await stripImageMetadataFromDataUrl(p));
    }
    copy.photos = sanitized;
  } else if (typeof copy.photo === 'string' && copy.photo) {
    copy.photo = await stripImageMetadataFromDataUrl(copy.photo);
  }
  stripLocationMetadataFromRecord(copy);
  if (!Number.isFinite(copy.resolvedAt)) copy.resolvedAt = nowMs;
  copy.archivedAt = nowMs;
  copy.privacyScrubbedAt = nowMs;
  return copy;
}

async function archiveResolvedReportsFromActive() {
  const nowMs = Date.now();
  const before = reports.length;
  const openId =
    activeReportIdx !== null && reports[activeReportIdx] != null
      ? reports[activeReportIdx].id
      : null;

  const movedToArchive = [];
  const nextActive = [];
  for (const r of reports) {
    if (!shouldArchiveResolvedNow(r, nowMs)) {
      nextActive.push(r);
      continue;
    }
    const scrubbed = await buildScrubbedArchiveRecord(r, nowMs);
    archiveResolvedRecord(scrubbed, nowMs);
    movedToArchive.push(scrubbed);
  }
  if (nextActive.length === before) return false;
  reports = nextActive;
  saveReports();
  saveArchivedReports();
  void upsertArchivedRecordsToSupabase(movedToArchive);
  if (openId !== null) {
    const newIdx = reports.findIndex(r => r.id === openId);
    if (newIdx === -1) {
      activeReportIdx = null;
      closeDetail();
    } else {
      activeReportIdx = newIdx;
    }
  }
  return true;
}

function normalizeResolvedTimestamps() {
  let changed = false;
  for (const r of reports) {
    if (r.status === 'Resolved' && r.resolvedAt == null) {
      r.resolvedAt = Date.now();
      changed = true;
    }
  }
  if (changed) saveReports();
}

function ensureReportCreatedAt() {
  let changed = false;
  reports.forEach((r, idx) => {
    if (r.createdAt != null && Number.isFinite(r.createdAt)) return;
    const raw = String(r.date || '').replace(/\u00a0/g, ' ');
    const t = Date.parse(raw);
    if (Number.isFinite(t)) {
      r.createdAt = t;
      changed = true;
      return;
    }
    r.createdAt = Date.now() - idx * 60000;
    changed = true;
  });
  if (changed) saveReports();
}

async function pruneExpiredResolvedReports() {
  await archiveResolvedReportsFromActive();
  void scrubArchivedResolvedPrivacyData();
}

normalizeResolvedTimestamps();
void pruneExpiredResolvedReports();
maybeSeedDemoReports();
maybeSeedDenseIdeaRequests();
maybeSeedDenseIssueReports();
ensureReportCreatedAt();
ensureIdeaRequestCategories();

function escapeHtml(s) {
  if (s == null || s === '') return '';
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

// ── Page navigation 
function showAdmin() {
  document.getElementById('userPage').classList.remove('active');
  document.getElementById('adminPage').classList.add('active');
}

function showUser() {
  document.getElementById('adminPage').classList.remove('active');
  document.getElementById('userPage').classList.add('active');
  newReport();
}

function goToUserHome() {
  try {
    closeDetail();
  } catch (e) {}
  if (document.getElementById('adminPage').classList.contains('active')) {
    showUser();
    return;
  }
  newReport();
}

function setupNavPolish() {
  const onScroll = () => {
    document.body.classList.toggle('nav-scrolled', window.scrollY > 6);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

let landingMotionBound = false;
function setupLandingCinematicMotion() {
  if (landingMotionBound) return;
  const hero = document.querySelector('#userLandingSection .user-intro-hero');
  if (!hero) return;
  landingMotionBound = true;

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tagline = hero.querySelector('.page-sub');
  if (tagline && !tagline.getAttribute('data-motion-prepped')) {
    const text = (tagline.textContent || '').trim();
    if (text) {
      tagline.innerHTML = text
        .split(/\s+/)
        .map((word, i) => '<span class="page-sub-word" style="--word-i:' + i + '">' + escapeHtml(word) + '</span>')
        .join(' ');
      tagline.setAttribute('data-motion-prepped', '1');
    }
  }

  const ctas = Array.from(document.querySelectorAll('.user-landing-actions .submit-btn, .user-landing-actions .user-landing-admin'));
  ctas.forEach(btn => btn.classList.add('landing-magnetic'));

  if (prefersReduced) return;

  hero.classList.add('landing-cinematic');
  hero.addEventListener('mousemove', e => {
    const rect = hero.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    hero.style.setProperty('--hero-tilt-x', String((-ny * 4).toFixed(2)) + 'deg');
    hero.style.setProperty('--hero-tilt-y', String((nx * 6).toFixed(2)) + 'deg');
    hero.style.setProperty('--hero-shift-x', String((nx * 8).toFixed(2)) + 'px');
    hero.style.setProperty('--hero-shift-y', String((ny * 7).toFixed(2)) + 'px');
  });
  hero.addEventListener('mouseleave', () => {
    hero.style.removeProperty('--hero-tilt-x');
    hero.style.removeProperty('--hero-tilt-y');
    hero.style.removeProperty('--hero-shift-x');
    hero.style.removeProperty('--hero-shift-y');
  });

  ctas.forEach(btn => {
    btn.addEventListener('mousemove', e => {
      const r = btn.getBoundingClientRect();
      const dx = ((e.clientX - r.left) / r.width - 0.5) * 8;
      const dy = ((e.clientY - r.top) / r.height - 0.5) * 6;
      btn.style.setProperty('--mag-x', String(dx.toFixed(2)) + 'px');
      btn.style.setProperty('--mag-y', String(dy.toFixed(2)) + 'px');
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.removeProperty('--mag-x');
      btn.style.removeProperty('--mag-y');
    });
  });
}

setupNavPolish();
setupLandingCinematicMotion();

// ── Photo handling
function getReportPhotoUrls(r) {
  if (!r) return [];
  if (Array.isArray(r.photos) && r.photos.length) return r.photos;
  if (r.photo) return [r.photo];
  return [];
}

function parseGpsFromExifFile(file) {
  if (typeof exifr === 'undefined' || !exifr.parse) return Promise.resolve(null);
  return exifr
    .parse(file, { gps: true })
    .then(exif => {
      if (!exif) return null;
      const lat = exif.latitude;
      const lng = exif.longitude;
      if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
      }
      return { lat, lng };
    })
    .catch(() => null);
}

function applyGpsFromPhoto(lat, lng) {
  currentLat = lat;
  currentLng = lng;
  showLocStatus('success', 'Location from photo (camera GPS): ' + lat.toFixed(4) + ', ' + lng.toFixed(4));
  try {
    if (typeof L !== 'undefined') {
      showUserLocationMap(lat, lng);
    }
  } catch (e) {
    console.error(e);
  }
}

async function applyLocationFromPhotoFiles(files) {
  for (const file of files) {
    const gps = await parseGpsFromExifFile(file);
    if (gps) {
      applyGpsFromPhoto(gps.lat, gps.lng);
      break;
    }
  }
}

function openPhotoSourceModal() {
  const m = document.getElementById('photoSourceModal');
  if (m) m.classList.add('show');
}

function closePhotoSourceModal() {
  const m = document.getElementById('photoSourceModal');
  if (m) m.classList.remove('show');
}

function pickPhotoFromGallery() {
  const el = document.getElementById('photoInputGallery');
  if (el) el.click();
  closePhotoSourceModal();
}

function pickPhotoFromCamera() {
  const el = document.getElementById('photoInputCamera');
  if (el) el.click();
  closePhotoSourceModal();
}

function isLikelyImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(heic|heif|jpe?g|png|gif|webp|bmp|tif|tiff)$/i.test(String(file.name || ''));
}

function updatePhotoPreviewsDOM() {
  const wrap = document.getElementById('photoPreviews');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (!reportPhotos.length) {
    wrap.classList.remove('has-photos');
    document.querySelector('.photo-upload .photo-upload-icon').style.display = 'flex';
    document.querySelector('.photo-upload .photo-upload-text').style.display = 'block';
    return;
  }
  wrap.classList.add('has-photos');
  document.querySelector('.photo-upload .photo-upload-icon').style.display = 'none';
  document.querySelector('.photo-upload .photo-upload-text').style.display = 'none';
  reportPhotos.forEach(url => {
    const img = document.createElement('img');
    img.className = 'photo-preview-thumb';
    img.src = url;
    img.alt = 'Photo preview';
    wrap.appendChild(img);
  });
}

function handlePhoto(input) {
  const files = Array.from(input.files || []).filter(isLikelyImageFile);
  if (!files.length) {
    if (input) input.value = '';
    return;
  }

  const remaining = MAX_REPORT_PHOTOS - reportPhotos.length;
  if (remaining <= 0) {
    alert('You can add up to ' + MAX_REPORT_PHOTOS + ' photos per report.');
    if (input) input.value = '';
    return;
  }

  const take = files.slice(0, remaining);
  if (input) input.value = '';

  const reads = take.map(
    file =>
      new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = e => resolve({ file, dataUrl: e.target.result });
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      })
  );

  Promise.all(reads).then(results => {
    const ok = results.filter(Boolean);
    reportPhotos = reportPhotos.concat(ok.map(x => x.dataUrl));
    updatePhotoPreviewsDOM();
    applyLocationFromPhotoFiles(ok.map(x => x.file));
  });
}

// ── Location
function requestLocation() {
  document.getElementById('locationModal').classList.add('show');
}

function allowLocation() {
  document.getElementById('locationModal').classList.remove('show');

  if (!navigator.geolocation) {
    showLocStatus('skipped', 'Geolocation not supported on this device.');
    return;
  }

  if (location.protocol === 'file:') {
    showLocStatus('skipped', 'Location does not work when you open this page as a file. Run a local server and open http://localhost (for example: python3 -m http.server).');
    return;
  }

  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) {
    showLocStatus('skipped', 'This browser only allows location on https or http://localhost. Open the app at http://127.0.0.1 or localhost, not a raw IP like 192.168.x.x, unless you use https.');
    return;
  }

  showLocStatus('loading', 'Getting your location…');

  navigator.geolocation.getCurrentPosition(
    pos => {
      currentLat = pos.coords.latitude;
      currentLng = pos.coords.longitude;
      showLocStatus('success', 'Location captured: ' + currentLat.toFixed(4) + ', ' + currentLng.toFixed(4));
      try {
        if (typeof L !== 'undefined') {
          showUserLocationMap(currentLat, currentLng);
        }
      } catch (e) {
        console.error(e);
      }
    },
    err => {
      let msg = 'Could not get location. You can describe it in the notes.';
      if (err.code === 1) {
        msg = 'Location permission denied. Allow location for this site in your browser address bar or settings, then tap Share again.';
      } else if (err.code === 2) {
        msg = 'Location could not be determined. Check that location services are on, then try again.';
      } else if (err.code === 3) {
        msg = 'Location timed out. Try again (outdoors helps if GPS is weak).';
      }
      showLocStatus('skipped', msg);
    },
    {
      enableHighAccuracy: true,
      timeout: 25000,
      maximumAge: 60000
    }
  );
}

function skipLocation() {
  document.getElementById('locationModal').classList.remove('show');
  showLocStatus('skipped', 'Location skipped — please describe the location in the notes.');
}

function showLocStatus(type, msg) {
  const el = document.getElementById('locStatus');
  el.className = 'loc-status ' + type;
  el.textContent = msg;
}

function hideUserLocationMap() {
  const wrap = document.getElementById('user-loc-map-wrap');
  if (wrap) {
    wrap.classList.remove('show');
    wrap.setAttribute('aria-hidden', 'true');
  }
  if (userLocMarker && userLocMap) {
    userLocMap.removeLayer(userLocMarker);
    userLocMarker = null;
  }
  userLocParkHighlightLayer = null;
  if (userLocMap) {
    userLocMap.remove();
    userLocMap = null;
  }
}

function updateUserLocParkHighlight() {
  if (!userLocMap || typeof L === 'undefined') return;
  if (userLocParkHighlightLayer) {
    try {
      userLocMap.removeLayer(userLocParkHighlightLayer);
    } catch (e) {}
    userLocParkHighlightLayer = null;
  }
  if (!selectedUserPark) return;
  const b = getParkMapBounds(selectedUserPark);
  if (!b) return;
  userLocParkHighlightLayer = L.rectangle(b, {
    color: '#174A5B',
    weight: 2,
    opacity: 0.9,
    fillColor: '#00BAB3',
    fillOpacity: 0.18,
    dashArray: '10 6',
    interactive: false
  }).addTo(userLocMap);
  try {
    userLocParkHighlightLayer.bringToBack();
  } catch (e) {}
}

function applyUserLocMapViewport(lat, lng) {
  if (!userLocMap || typeof L === 'undefined') return;
  const parkB = selectedUserPark ? getParkMapBounds(selectedUserPark) : null;
  if (parkB && Number.isFinite(lat) && Number.isFinite(lng)) {
    const b = L.latLngBounds(parkB);
    b.extend([lat, lng]);
    userLocMap.fitBounds(b, { padding: [28, 28], maxZoom: 17 });
  } else if (parkB) {
    userLocMap.fitBounds(parkB, { padding: [24, 24], maxZoom: 15 });
  } else if (Number.isFinite(lat) && Number.isFinite(lng)) {
    userLocMap.setView([lat, lng], 16);
  }
}

function showUserLocationMap(lat, lng) {
  const wrap = document.getElementById('user-loc-map-wrap');
  wrap.classList.add('show');
  wrap.setAttribute('aria-hidden', 'false');

  const pinIcon = L.divIcon({
    html: '<div style="background:#E73C3E;width:24px;height:24px;border-radius:50%;border:3px solid #FFCD00;box-shadow:0 2px 8px rgba(0,0,0,0.35)"></div>',
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

  if (!userLocMap) {
    userLocMap = L.map('user-loc-map', { zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap'
    }).addTo(userLocMap);
  }

  updateUserLocParkHighlight();

  if (userLocMarker) userLocMap.removeLayer(userLocMarker);
  userLocMarker = L.marker([lat, lng], { icon: pinIcon })
    .addTo(userLocMap)
    .bindPopup('Your report location');

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (userLocMap) {
        userLocMap.invalidateSize();
        applyUserLocMapViewport(lat, lng);
      }
    });
  });
}

const IDEA_REQUEST_MAP_DEFAULT = { lat: -41.2865, lng: 174.7762, zoom: 10 };

function ideaRequestPinIcon() {
  return L.divIcon({
    html:
      '<div style="background:#D64550;width:26px;height:26px;border-radius:50%;border:3px solid #FFCD00;box-shadow:0 2px 8px rgba(0,0,0,0.35)"></div>',
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

function updateIdeaMapStatusUI() {
  const status = document.getElementById('ideaMapLocStatus');
  const btn = document.getElementById('ideaMapClearBtn');
  const hasPin =
    ideaRequestLat != null &&
    ideaRequestLng != null &&
    Number.isFinite(ideaRequestLat) &&
    Number.isFinite(ideaRequestLng);
  if (hasPin) {
    if (status) {
      status.textContent =
        'Pin: ' + ideaRequestLat.toFixed(4) + ', ' + ideaRequestLng.toFixed(4) + ' — drag the pin to adjust';
      status.className = 'idea-map-loc-status idea-map-loc-status--ok';
    }
    if (btn) btn.classList.remove('is-hidden');
  } else {
    if (status) {
      status.textContent = '';
      status.className = 'idea-map-loc-status';
    }
    if (btn) btn.classList.add('is-hidden');
  }
}

function setIdeaMapPinFromLatLng(lat, lng) {
  ideaRequestLat = lat;
  ideaRequestLng = lng;
  if (!ideaRequestMap) return;
  if (!ideaRequestMarker) {
    ideaRequestMarker = L.marker([lat, lng], { icon: ideaRequestPinIcon(), draggable: true })
      .addTo(ideaRequestMap)
      .bindPopup('Suggested location for your idea')
      .on('dragend', () => {
        const p = ideaRequestMarker.getLatLng();
        ideaRequestLat = p.lat;
        ideaRequestLng = p.lng;
        updateIdeaMapStatusUI();
      });
  } else {
    ideaRequestMarker.setLatLng([lat, lng]);
  }
  updateIdeaMapStatusUI();
}

function clearIdeaMapPin() {
  if (ideaRequestMarker && ideaRequestMap) {
    try {
      ideaRequestMap.removeLayer(ideaRequestMarker);
    } catch (e) {}
  }
  ideaRequestMarker = null;
  ideaRequestLat = null;
  ideaRequestLng = null;
  updateIdeaMapStatusUI();
}

function destroyIdeaRequestMap() {
  if (ideaRequestMarker && ideaRequestMap) {
    try {
      ideaRequestMap.removeLayer(ideaRequestMarker);
    } catch (e) {}
  }
  ideaRequestMarker = null;
  ideaParkHighlightLayer = null;
  if (ideaRequestMap) {
    try {
      ideaRequestMap.remove();
    } catch (e) {}
    ideaRequestMap = null;
  }
  ideaRequestLat = null;
  ideaRequestLng = null;
  updateIdeaMapStatusUI();
}

function updateIdeaParkHighlight() {
  if (!ideaRequestMap) return;
  if (ideaParkHighlightLayer) {
    try {
      ideaRequestMap.removeLayer(ideaParkHighlightLayer);
    } catch (e) {}
    ideaParkHighlightLayer = null;
  }
}

function focusIdeaMapOnSelectedPark() {
  updateIdeaParkHighlight();
}

function onIdeaParkSelectForMap() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (ideaRequestMap) {
        ideaRequestMap.invalidateSize();
        focusIdeaMapOnSelectedPark();
      }
    });
  });
}

function initIdeaRequestMap() {
  if (typeof L === 'undefined') return;
  const el = document.getElementById('idea-request-map');
  if (!el) return;

  if (ideaRequestMap) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (ideaRequestMap) {
          ideaRequestMap.invalidateSize();
        }
      });
    });
    return;
  }

  ideaRequestMap = L.map(el, { zoomControl: true }).setView(
    [IDEA_REQUEST_MAP_DEFAULT.lat, IDEA_REQUEST_MAP_DEFAULT.lng],
    IDEA_REQUEST_MAP_DEFAULT.zoom
  );
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap'
  }).addTo(ideaRequestMap);

  ideaRequestMap.on('click', e => {
    setIdeaMapPinFromLatLng(e.latlng.lat, e.latlng.lng);
  });

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (ideaRequestMap) {
        ideaRequestMap.invalidateSize();
      }
    });
  });
}

function animateSectionIn(el) {
  if (!el) return;
  el.classList.remove('section-enter');
  void el.offsetWidth;
  el.classList.add('section-enter');
}

// ── User landing & park picker
function userStartReportFlow() {
  document.getElementById('userLandingSection').style.display = 'none';
  document.getElementById('ideaRequestSection').style.display = 'none';
  const parkPicker = document.getElementById('parkPickerSection');
  parkPicker.style.display = 'block';
  animateSectionIn(parkPicker);
  const up = document.getElementById('userPage');
  up.classList.remove('user-page--landing', 'user-page--idea');
  up.classList.add('user-page--park');
}

function userStartIdeaFlow() {
  document.getElementById('userLandingSection').style.display = 'none';
  document.getElementById('parkPickerSection').style.display = 'none';
  document.getElementById('reportFormMain').style.display = 'none';
  document.getElementById('reportFormMain').classList.remove('report-form-main--visible');
  const ideaSection = document.getElementById('ideaRequestSection');
  ideaSection.style.display = 'block';
  animateSectionIn(ideaSection);
  const up = document.getElementById('userPage');
  up.classList.remove('user-page--landing', 'user-page--park', 'user-page--form');
  up.classList.add('user-page--idea');
  initIdeaRequestMap();
}

function userContinueAfterParkSelect() {
  const sel = document.getElementById('userParkSelect');
  if (!sel || !sel.value) {
    alert('Please select a park.');
    return;
  }
  selectedUserPark = sel.value;
  document.getElementById('selectedParkBannerLabel').textContent = selectedUserPark;
  document.getElementById('parkPickerSection').style.display = 'none';
  const main = document.getElementById('reportFormMain');
  main.style.display = 'block';
  main.classList.add('report-form-main--visible');
  animateSectionIn(main);
  const up = document.getElementById('userPage');
  up.classList.remove('user-page--park');
  up.classList.add('user-page--form');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (userLocMap) {
          userLocMap.invalidateSize();
          updateUserLocParkHighlight();
          if (currentLat != null && currentLng != null) {
            applyUserLocMapViewport(currentLat, currentLng);
          }
        }
      } catch (e) {}
    });
  });
}

function userChangePark() {
  selectedUserPark = null;
  document.getElementById('userParkSelect').value = '';
  document.getElementById('reportFormMain').style.display = 'none';
  document.getElementById('reportFormMain').classList.remove('report-form-main--visible');
  const parkPicker = document.getElementById('parkPickerSection');
  parkPicker.style.display = 'block';
  animateSectionIn(parkPicker);
  const up = document.getElementById('userPage');
  up.classList.remove('user-page--form');
  up.classList.add('user-page--park');
}

// ── Category selection 
function selectCat(btn, cat) {
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  selectedCat = cat;
}

// ── Report submission 
function submitReport() {
  if (!selectedUserPark) {
    alert('Please choose a park first.');
    return;
  }
  if (!selectedCat) {
    alert('Please select a category.');
    return;
  }

  const ref = 'GW-' + Date.now().toString().slice(-6);
  const photoUrls = reportPhotos.slice();
  const createdAt = Date.now();
  const report = {
    id: ref,
    park: selectedUserPark,
    category: selectedCat,
    description: document.getElementById('descInput').value,
    photo: photoUrls[0] || null,
    lat: currentLat,
    lng: currentLng,
    status: 'New',
    createdAt,
    date: new Date().toLocaleDateString('en-NZ', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    })
  };
  if (photoUrls.length > 1) {
    report.photos = photoUrls;
  }

  reports.unshift(report);
  saveReports();
  void upsertSubmissionToSupabase(report);

  document.getElementById('successTitle').textContent = 'Report submitted';
  document.getElementById('successSub').textContent = 'Thank you for helping keep Greater Wellington parks great.';
  document.getElementById('refNum').textContent = ref;
  document.getElementById('reportForm').style.display = 'none';
  const success = document.getElementById('successScreen');
  success.classList.add('show', 'success-screen--animate');
  setTimeout(() => success.classList.remove('success-screen--animate'), 520);
}

function submitIdeaRequest() {
  const park = document.getElementById('ideaParkSelect').value;
  const ideaText = document.getElementById('ideaInput').value.trim();
  if (!park) {
    alert('Please select a park.');
    return;
  }
  if (!ideaText) {
    alert('Please tell us what you would like in the park.');
    return;
  }

  const ref = 'GW-I' + Date.now().toString().slice(-6);
  const createdAt = Date.now();
  const idea = {
    id: ref,
    type: 'Idea',
    park,
    category: 'Park improvement request',
    requestCategory: categorizeIdeaRequestText(ideaText),
    requestCategories: categorizeIdeaRequestTextMulti(ideaText),
    description: ideaText,
    photo: null,
    lat: ideaRequestLat,
    lng: ideaRequestLng,
    status: 'New',
    createdAt,
    date: new Date().toLocaleDateString('en-NZ', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    })
  };

  reports.unshift(idea);
  saveReports();
  void upsertSubmissionToSupabase(idea);

  document.getElementById('successTitle').textContent = 'Idea submitted';
  document.getElementById('successSub').textContent = 'Thanks for sharing your park idea with Greater Wellington.';
  document.getElementById('refNum').textContent = ref;
  document.getElementById('reportForm').style.display = 'none';
  const success = document.getElementById('successScreen');
  success.classList.add('show', 'success-screen--animate');
  setTimeout(() => success.classList.remove('success-screen--animate'), 520);
  destroyIdeaRequestMap();
}

function newReport() {
  currentLat = null;
  currentLng = null;
  selectedCat = null;
  selectedUserPark = null;
  reportPhotos = [];
  hideUserLocationMap();
  destroyIdeaRequestMap();

  document.getElementById('userParkSelect').value = '';
  document.getElementById('ideaParkSelect').value = '';
  document.getElementById('ideaInput').value = '';
  document.getElementById('userLandingSection').style.display = 'block';
  document.getElementById('ideaRequestSection').style.display = 'none';
  document.getElementById('parkPickerSection').style.display = 'none';
  const main = document.getElementById('reportFormMain');
  main.style.display = 'none';
  main.classList.remove('report-form-main--visible');

  const up = document.getElementById('userPage');
  up.classList.remove('user-page--park', 'user-page--form', 'user-page--idea');
  up.classList.add('user-page--landing');

  document.getElementById('reportForm').style.display = 'block';
  document.getElementById('successScreen').classList.remove('show');
  document.getElementById('successTitle').textContent = 'Report submitted';
  document.getElementById('successSub').textContent = 'Thank you for helping keep Greater Wellington parks great.';
  const prevWrap = document.getElementById('photoPreviews');
  if (prevWrap) {
    prevWrap.innerHTML = '';
    prevWrap.classList.remove('has-photos');
  }
  document.querySelector('.photo-upload .photo-upload-icon').style.display = 'flex';
  document.querySelector('.photo-upload .photo-upload-text').style.display = 'block';
  const pg = document.getElementById('photoInputGallery');
  const pc = document.getElementById('photoInputCamera');
  if (pg) pg.value = '';
  if (pc) pc.value = '';
  closePhotoSourceModal();
  document.getElementById('descInput').value = '';
  document.getElementById('locStatus').className = 'loc-status';
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
}

// ── Admin login 
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'admin123';

function doLogin() {
  const u = document.getElementById('loginUser').value;
  const p = document.getElementById('loginPass').value;

  if (u === ADMIN_USERNAME && p === ADMIN_PASSWORD) {
    document.getElementById('adminLogin').style.display = 'none';
    document.getElementById('adminDash').style.display = 'block';
    void pruneExpiredResolvedReports();
    ensureIdeaRequestCategories();
    void syncUnsyncedArchivedReportsToSupabase();
    void refreshArchivedSummaryFromSupabase();
    updateStats();
    setAdminView('map');
  } else {
    document.getElementById('loginErr').style.display = 'block';
  }
}

// ── Admin dashboard
function setAdminView(view, tabBtn) {
  adminView = view === 'map' ? 'map' : 'data';
  const pageData = document.getElementById('adminPageData');
  const pageMap = document.getElementById('adminPageMap');
  if (pageData) pageData.classList.toggle('is-hidden', adminView !== 'data');
  if (pageMap) pageMap.classList.toggle('is-hidden', adminView !== 'map');

  const tabData = document.getElementById('adminTabData');
  const tabMap = document.getElementById('adminTabMap');
  if (tabData) {
    tabData.classList.toggle('active', adminView === 'data');
    tabData.setAttribute('aria-selected', adminView === 'data' ? 'true' : 'false');
  }
  if (tabMap) {
    tabMap.classList.toggle('active', adminView === 'map');
    tabMap.setAttribute('aria-selected', adminView === 'map' ? 'true' : 'false');
  }

  const meta = document.querySelector('#adminPage .nav-brand-meta');
  if (meta) {
    meta.textContent = adminView === 'data' ? 'Admin — Data' : 'Admin — Map & records';
  }

  if (tabBtn) tabBtn.blur();
  renderDataHeatMap();
  renderMap();
  renderAdminTables();
  scheduleAdminMapFixup();
}

function setMapPinFilter(mode, btn) {
  mapPinFilter = mode;
  document.querySelectorAll('.map-pin-filter-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-map-filter') === mode);
  });
  if (btn) btn.blur();
  renderMap();
  scheduleAdminMapFixup();
}

function onDataHeatParkChange() {
  const sel = document.getElementById('dataHeatParkFilter');
  dataHeatParkFilter = sel && sel.value ? sel.value : 'all';
  renderDataHeatMap();
  scheduleAdminMapFixup();
}

function onDataHeatCategoryChange() {
  const sel = document.getElementById('dataHeatCategoryFilter');
  dataHeatCategoryFilter = sel && sel.value ? sel.value : 'all';
  renderDataHeatMap();
  scheduleAdminMapFixup();
}

function scheduleAdminMapFixup() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (leafletMap) leafletMap.invalidateSize();
        if (dataHeatMap) dataHeatMap.invalidateSize();
        if (adminInsightsIdeaChart) adminInsightsIdeaChart.resize();
        if (adminInsightsIssueChart) adminInsightsIssueChart.resize();
        if (adminChartByParkReports) adminChartByParkReports.resize();
        if (adminChartByParkRequests) adminChartByParkRequests.resize();
        if (adminIssueMixChart) adminIssueMixChart.resize();
        if (adminRequestMixChart) adminRequestMixChart.resize();
        if (adminTrendChart) adminTrendChart.resize();
      } catch (e) {}
    });
  });
}

const ISSUE_CHART_CATS = [
  'Damaged infrastructure',
  'Fallen tree / debris',
  'Overgrown vegetation',
  'Flooding / drainage',
  'Vandalism / graffiti',
  'Other'
];

const CHART_IDEA_COLORS = [
  'rgba(0, 186, 179, 0.9)',
  'rgba(214, 69, 80, 0.85)',
  'rgba(23, 74, 91, 0.88)',
  'rgba(169, 194, 63, 0.9)',
  'rgba(255, 205, 0, 0.95)',
  'rgba(245, 127, 41, 0.9)',
  'rgba(231, 60, 62, 0.85)',
  'rgba(217, 179, 0, 0.9)'
];
const CHART_ISSUE_COLORS = [
  'rgba(169, 194, 63, 0.9)',
  'rgba(23, 74, 91, 0.85)',
  'rgba(0, 186, 179, 0.88)',
  'rgba(245, 127, 41, 0.9)',
  'rgba(214, 69, 80, 0.85)',
  'rgba(255, 205, 0, 0.92)'
];

const PARK_NAMES_ORDERED = Object.keys(PARK_MAP_BOUNDS);

function syncInsightsParkFilterSelects() {
  const el = document.getElementById('insightsParkFilter');
  if (el) el.value = insightsChartParkFilter;
}

function onInsightsParkFilterChange() {
  const sel = document.getElementById('insightsParkFilter');
  insightsChartParkFilter = sel && sel.value ? sel.value : 'all';
  syncInsightsParkFilterSelects();
  renderAdminInsights();
  renderAdminTrends();
  try {
    renderParkBreakdown();
  } catch (e) {
    console.error(e);
  }
}

const ADMIN_TREND_RANGE_LABELS = {
  '1w': 'last 7 days',
  '1m': 'last 30 days',
  '6m': 'last 6 months',
  '1y': 'last 12 months',
  '3y': 'last 3 years',
  all: 'all time'
};

function setAdminTrendRange(next, btn) {
  adminTrendRange = next;
  document.querySelectorAll('#adminTrendsCard .trend-range-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-trend-range') === next);
  });
  if (btn) btn.blur();
  renderAdminTrends();
  scheduleAdminMapFixup();
}

function syncAdminTrendRangeButtons() {
  document.querySelectorAll('#adminTrendsCard .trend-range-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-trend-range') === adminTrendRange);
  });
}

function getReportCreatedMsForTrends(r) {
  return Number.isFinite(r.createdAt) ? r.createdAt : Date.parse(String(r.date || '').replace(/\u00a0/g, ' '));
}

function getReportResolvedMsForTrends(r) {
  if (r.status !== 'Resolved') return NaN;
  return Number.isFinite(r.resolvedAt)
    ? r.resolvedAt
    : getReportCreatedMsForTrends(r);
}

function bucketIndexForTrendStarts(t, starts) {
  if (!Number.isFinite(t) || !starts.length) return -1;
  if (t < starts[0]) return -1;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= t) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi;
}

/** Month + full year (e.g. May 2025) — avoids "May 25" reading as a day. */
function formatTrendChartMonthLabel(ms) {
  return new Date(ms).toLocaleDateString('en-NZ', { month: 'short', year: 'numeric' });
}

function formatTrendChartDayLabel(ms, withWeekday) {
  const d = new Date(ms);
  if (withWeekday) {
    return d.toLocaleDateString('en-NZ', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }
  return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function buildTrendDayBuckets(dayCount) {
  const now = new Date();
  const starts = [];
  const labels = [];
  for (let i = dayCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const startMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    starts.push(startMs);
    labels.push(formatTrendChartDayLabel(startMs, dayCount <= 7));
  }
  return { starts, labels };
}

function buildTrendMonthBuckets(monthCount) {
  const now = new Date();
  const starts = [];
  const labels = [];
  for (let i = monthCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    starts.push(d.getTime());
    labels.push(formatTrendChartMonthLabel(d.getTime()));
  }
  return { starts, labels };
}

function minMsInScopeForTrends(chartPark) {
  let minMs = Infinity;
  const consider = t => {
    if (Number.isFinite(t) && t < minMs) minMs = t;
  };
  reports.forEach(r => {
    if (chartPark !== 'all' && (r.park || '') !== chartPark) return;
    consider(getReportCreatedMsForTrends(r));
    if (r.status === 'Resolved') consider(getReportResolvedMsForTrends(r));
  });
  return Number.isFinite(minMs) ? minMs : null;
}

function collapseMonthStartsToQuarters(monthStarts) {
  if (!monthStarts.length) return { starts: [], labels: [] };
  const d0 = new Date(monthStarts[0]);
  let y = d0.getFullYear();
  let q = Math.floor(d0.getMonth() / 3);
  const now = new Date();
  const endY = now.getFullYear();
  const endQ = Math.floor(now.getMonth() / 3);
  const starts = [];
  const labels = [];
  while (y < endY || (y === endY && q <= endQ)) {
    const m0 = q * 3;
    starts.push(new Date(y, m0, 1).getTime());
    labels.push('Q' + (q + 1) + ' ' + y);
    q += 1;
    if (q > 3) {
      q = 0;
      y += 1;
    }
  }
  return { starts, labels };
}

function buildTrendAllTimeBuckets(chartPark) {
  const now = new Date();
  const minMs = minMsInScopeForTrends(chartPark);
  if (minMs == null) {
    const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return {
      starts: [start],
      labels: [formatTrendChartMonthLabel(start)]
    };
  }
  const start = new Date(minMs);
  let y = start.getFullYear();
  let m = start.getMonth();
  const starts = [];
  const labels = [];
  const endY = now.getFullYear();
  const endM = now.getMonth();
  while (y < endY || (y === endY && m <= endM)) {
    starts.push(new Date(y, m, 1).getTime());
    labels.push(formatTrendChartMonthLabel(new Date(y, m, 1).getTime()));
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  if (starts.length > 48) {
    return collapseMonthStartsToQuarters(starts);
  }
  return { starts, labels };
}

function getTrendBucketSpec(rangeId, chartPark) {
  switch (rangeId) {
    case '1w':
      return buildTrendDayBuckets(7);
    case '1m':
      return buildTrendDayBuckets(30);
    case '6m':
      return buildTrendMonthBuckets(6);
    case '1y':
      return buildTrendMonthBuckets(12);
    case '3y':
      return buildTrendMonthBuckets(36);
    case 'all':
      return buildTrendAllTimeBuckets(chartPark);
    default:
      return buildTrendMonthBuckets(12);
  }
}

function destroyAdminInsightCharts() {
  if (adminInsightsIdeaChart) {
    try {
      adminInsightsIdeaChart.destroy();
    } catch (e) {}
    adminInsightsIdeaChart = null;
  }
  if (adminInsightsIssueChart) {
    try {
      adminInsightsIssueChart.destroy();
    } catch (e) {}
    adminInsightsIssueChart = null;
  }
}

function renderAdminInsights() {
  destroyAdminInsightCharts();
  syncInsightsParkFilterSelects();
}

function renderAdminTrends() {
  const trendCanvas = document.getElementById('adminTrendChart');
  const fallbackEl = document.getElementById('adminTrendFallback');
  const titleEl = document.getElementById('adminTrendTitle');
  if (!trendCanvas) return;

  syncAdminTrendRangeButtons();

  const chartPark = insightsChartParkFilter;
  const scopeLabel = chartPark === 'all' ? 'all parks' : chartPark;
  const rangeKey = ADMIN_TREND_RANGE_LABELS[adminTrendRange] || ADMIN_TREND_RANGE_LABELS['1y'];
  if (titleEl) {
    titleEl.textContent =
      'Trends over time — reports, suggestions, resolved (' + rangeKey + ', ' + scopeLabel + ')';
  }
  if (fallbackEl) {
    fallbackEl.classList.add('is-hidden');
    fallbackEl.textContent = '';
  }

  if (adminTrendChart) {
    try {
      adminTrendChart.destroy();
    } catch (e) {}
    adminTrendChart = null;
  }

  if (typeof Chart === 'undefined') {
    if (fallbackEl) {
      fallbackEl.classList.remove('is-hidden');
      fallbackEl.textContent = 'Trend chart could not load. Refresh and ensure Chart.js is available.';
    }
    return;
  }

  const { starts: bucketStarts, labels: bucketLabels } = getTrendBucketSpec(adminTrendRange, chartPark);
  const n = bucketStarts.length;
  const reportsByBucket = new Array(n).fill(0);
  const ideasByBucket = new Array(n).fill(0);
  const resolvedByBucket = new Array(n).fill(0);

  reports.forEach(r => {
    if (chartPark !== 'all' && (r.park || '') !== chartPark) return;
    const t = getReportCreatedMsForTrends(r);
    const idx = bucketIndexForTrendStarts(t, bucketStarts);
    if (idx < 0) return;
    if (r.type === 'Idea') ideasByBucket[idx] += 1;
    else reportsByBucket[idx] += 1;
  });

  reports.forEach(r => {
    if (r.status !== 'Resolved') return;
    if (chartPark !== 'all' && (r.park || '') !== chartPark) return;
    const t = getReportResolvedMsForTrends(r);
    if (!Number.isFinite(t)) return;
    const idx = bucketIndexForTrendStarts(t, bucketStarts);
    if (idx < 0) return;
    resolvedByBucket[idx] += 1;
  });

  const manyTicks = n > 14;
  try {
    adminTrendChart = new Chart(trendCanvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: bucketLabels,
        datasets: [
          {
            label: 'Reports',
            data: reportsByBucket,
            borderColor: '#174A5B',
            backgroundColor: 'rgba(23, 74, 91, 0.15)',
            borderWidth: 2,
            tension: 0.3,
            pointRadius: manyTicks ? 0 : 3
          },
          {
            label: 'Suggestions',
            data: ideasByBucket,
            borderColor: '#D64550',
            backgroundColor: 'rgba(214, 69, 80, 0.16)',
            borderWidth: 2,
            tension: 0.3,
            pointRadius: manyTicks ? 0 : 3
          },
          {
            label: 'Resolved',
            data: resolvedByBucket,
            borderColor: '#A9C23F',
            backgroundColor: 'rgba(169, 194, 63, 0.18)',
            borderWidth: 2,
            tension: 0.3,
            pointRadius: manyTicks ? 0 : 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, usePointStyle: true } }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              stepSize: 1,
              callback(value) { return Number.isInteger(value) ? value : ''; }
            },
            grid: { color: 'rgba(23, 74, 91, 0.08)' }
          },
          x: {
            grid: { display: false },
            ticks: {
              maxRotation: manyTicks ? 50 : 0,
              minRotation: manyTicks ? 40 : 0,
              autoSkip: manyTicks,
              maxTicksLimit: manyTicks ? 14 : undefined
            }
          }
        }
      }
    });
  } catch (e) {
    console.error(e);
    if (fallbackEl) {
      fallbackEl.classList.remove('is-hidden');
      fallbackEl.textContent = 'Could not render trend chart. Try a hard refresh.';
    }
  }
}

function destroyAdminParkBreakdownChartReports() {
  if (adminChartByParkReports) {
    try {
      adminChartByParkReports.destroy();
    } catch (e) {}
    adminChartByParkReports = null;
  }
}

function destroyAdminParkBreakdownChartRequests() {
  if (adminChartByParkRequests) {
    try {
      adminChartByParkRequests.destroy();
    } catch (e) {}
    adminChartByParkRequests = null;
  }
}

function destroyAdminMixCharts() {
  if (adminIssueMixChart) {
    try {
      adminIssueMixChart.destroy();
    } catch (e) {}
    adminIssueMixChart = null;
  }
  if (adminRequestMixChart) {
    try {
      adminRequestMixChart.destroy();
    } catch (e) {}
    adminRequestMixChart = null;
  }
}

function renderParkBreakdown() {
  if (adminView !== 'data') return;
  renderParkBreakdownReports();
  renderParkBreakdownRequests();
}

function tableCellBackgroundTeal(value, maxVal) {
  if (maxVal <= 0 || value <= 0) return 'rgba(23, 74, 91, 0.04)';
  const x = value / maxVal;
  const a = 0.12 + x * 0.78;
  return 'rgba(0, 186, 179, ' + a.toFixed(2) + ')';
}

function tableCellBackgroundGold(value, maxVal) {
  if (maxVal <= 0 || value <= 0) return 'rgba(23, 74, 91, 0.04)';
  const x = value / maxVal;
  const a = 0.15 + x * 0.72;
  return 'rgba(255, 205, 0, ' + a.toFixed(2) + ')';
}

function renderParkBreakdownReports() {
  const chartCanvas = document.getElementById('adminChartByParkReports');
  const chartTitle = document.getElementById('parkBreakdownChartTitleReports');
  const issueTableTitle = document.getElementById('parkBreakdownIssueTableTitleReports');
  const issueHost = document.getElementById('parkIssueCategoryTableReports');
  if (!chartCanvas || !issueHost) return;

  const chartPark = insightsChartParkFilter;
  const scopeLabel = chartPark === 'all' ? 'all parks' : chartPark;

  let issues = reports.filter(r => r.type !== 'Idea');
  if (chartPark !== 'all') {
    issues = issues.filter(r => (r.park || '') === chartPark);
  }

  const isOpenIssue = r => r.status === 'New' || r.status === 'In Progress';

  destroyAdminParkBreakdownChartReports();
  if (adminIssueMixChart) {
    try {
      adminIssueMixChart.destroy();
    } catch (e) {}
    adminIssueMixChart = null;
  }

  if (typeof Chart !== 'undefined') {
    const gridColor = 'rgba(23, 74, 91, 0.08)';
    let barLabels;
    let barData;
    if (chartPark === 'all') {
      if (chartTitle) chartTitle.textContent = 'Open issue reports by park (' + scopeLabel + ')';
      barLabels = PARK_NAMES_ORDERED.slice();
      barData = barLabels.map(p => issues.filter(r => isOpenIssue(r) && (r.park || '') === p).length);
    } else {
      if (chartTitle) chartTitle.textContent = 'Open issue reports by category (' + scopeLabel + ')';
      barLabels = ISSUE_CHART_CATS.slice();
      const byCat = {};
      ISSUE_CHART_CATS.forEach(c => {
        byCat[c] = 0;
      });
      issues.filter(isOpenIssue).forEach(r => {
        let k = r.category || 'Other';
        if (byCat[k] === undefined) k = 'Other';
        byCat[k] = (byCat[k] || 0) + 1;
      });
      barData = ISSUE_CHART_CATS.map(k => byCat[k] || 0);
    }

    try {
      adminChartByParkReports = new Chart(chartCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: barLabels,
          datasets: [
            {
              label: 'Open reports',
              data: barData,
              backgroundColor: barLabels.map((_, i) => CHART_ISSUE_COLORS[i % CHART_ISSUE_COLORS.length]),
              borderColor: '#174A5B',
              borderWidth: 1,
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label(ctx) {
                  const v = ctx.parsed.x;
                  return v === 1 ? '1 open' : v + ' open';
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              ticks: {
                stepSize: 1,
                callback(value) {
                  return Number.isInteger(value) ? value : '';
                }
              },
              grid: { color: gridColor }
            },
            y: {
              ticks: { autoSkip: false, font: { size: 10 } },
              grid: { display: false }
            }
          }
        }
      });
    } catch (e) {
      console.error(e);
      destroyAdminParkBreakdownChartReports();
    }
  }

  if (chartPark === 'all') {
    if (issueTableTitle) issueTableTitle.textContent = 'Issue categories by park (' + scopeLabel + ')';

    const issueCounts = {};
    ISSUE_CHART_CATS.forEach(c => {
      issueCounts[c] = {};
      PARK_NAMES_ORDERED.forEach(p => {
        issueCounts[c][p] = 0;
      });
    });
    let issueMax = 0;
    issues.forEach(r => {
      let cat = r.category || 'Other';
      if (issueCounts[cat] === undefined) cat = 'Other';
      const p = r.park || '';
      if (issueCounts[cat][p] === undefined) issueCounts[cat][p] = 0;
      issueCounts[cat][p]++;
    });
    ISSUE_CHART_CATS.forEach(c => {
      PARK_NAMES_ORDERED.forEach(p => {
        const v = issueCounts[c][p] || 0;
        if (v > issueMax) issueMax = v;
      });
    });

    let issueHtml =
      '<table><thead><tr><th>Category</th>' +
      PARK_NAMES_ORDERED.map(p => '<th>' + escapeHtml(p) + '</th>').join('') +
      '</tr></thead><tbody>';
    ISSUE_CHART_CATS.forEach(c => {
      issueHtml += '<tr><th scope="row">' + escapeHtml(c) + '</th>';
      PARK_NAMES_ORDERED.forEach(p => {
        const v = issueCounts[c][p] || 0;
        issueHtml +=
          '<td style="background:' + tableCellBackgroundTeal(v, issueMax) + '">' + v + '</td>';
      });
      issueHtml += '</tr>';
    });
    issueHtml += '</tbody></table>';
    issueHost.className = 'park-breakdown-table-host';
    issueHost.innerHTML = issueHtml;
  } else {
    if (issueTableTitle) issueTableTitle.textContent = 'Issue categories — ' + scopeLabel;

    const byIssueCat = {};
    const byIssueCatOpen = {};
    const byIssueCatResolved = {};
    ISSUE_CHART_CATS.forEach(c => {
      byIssueCat[c] = 0;
      byIssueCatOpen[c] = 0;
      byIssueCatResolved[c] = 0;
    });
    issues.forEach(r => {
      let k = r.category || 'Other';
      if (byIssueCat[k] === undefined) k = 'Other';
      byIssueCat[k] = (byIssueCat[k] || 0) + 1;
      if (r.status === 'Resolved') byIssueCatResolved[k] = (byIssueCatResolved[k] || 0) + 1;
      else byIssueCatOpen[k] = (byIssueCatOpen[k] || 0) + 1;
    });
    const issueTotal = issues.length;
    let catMax = 0;
    ISSUE_CHART_CATS.forEach(c => {
      const v = byIssueCat[c] || 0;
      if (v > catMax) catMax = v;
    });
    if (catMax < 1) catMax = 1;

    let issueHtml = '<div class="park-breakdown-single-issue" aria-label="Issue categories for selected park">';
    issueHtml +=
      '<p class="park-breakdown-single-issue__summary">' +
      '<strong>' +
      issueTotal +
      '</strong> issue ' +
      (issueTotal === 1 ? 'report' : 'reports') +
      ' at this park</p>';
    issueHtml +=
      '<div class="park-breakdown-mix-wrap">' +
      '<div class="park-breakdown-mix-table-wrap"><table class="park-breakdown-mix-table"><thead><tr><th>Category</th><th>Total</th><th>Open</th><th>Resolved</th></tr></thead><tbody>';
    ISSUE_CHART_CATS.forEach((c, i) => {
      const v = byIssueCat[c] || 0;
      const color = CHART_ISSUE_COLORS[i % CHART_ISSUE_COLORS.length];
      const openCount = byIssueCatOpen[c] || 0;
      const resolvedCount = byIssueCatResolved[c] || 0;
      issueHtml +=
        '<tr>' +
        '<td><span class="park-breakdown-mix-dot" style="background:' + color + '"></span>' + escapeHtml(c) + '</td>' +
        '<td>' + v + '</td>' +
        '<td>' + openCount + '</td>' +
        '<td>' + resolvedCount + '</td>' +
        '</tr>';
    });
    issueHtml += '</tbody></table></div></div>';
    issueHost.className = 'park-breakdown-table-host park-breakdown-table-host--single';
    issueHost.innerHTML = issueHtml;
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (adminChartByParkReports) adminChartByParkReports.resize();
        if (adminIssueMixChart) adminIssueMixChart.resize();
      } catch (e2) {}
    });
  });
}

function renderParkBreakdownRequests() {
  const chartCanvas = document.getElementById('adminChartByParkRequests');
  const chartTitle = document.getElementById('parkBreakdownChartTitleRequests');
  const ideaTableTitle = document.getElementById('parkBreakdownIdeaTableTitleRequests');
  const ideaHost = document.getElementById('parkIdeaThemeTableRequests');
  if (!chartCanvas || !ideaHost) return;

  const chartPark = insightsChartParkFilter;
  const scopeLabel = chartPark === 'all' ? 'all parks' : chartPark;
  const ideaThemeRows = REQUEST_CATEGORIES.map(c => c.name).concat(['Other']);

  let ideas = reports.filter(r => r.type === 'Idea');
  if (chartPark !== 'all') {
    ideas = ideas.filter(r => (r.park || '') === chartPark);
  }

  const isOpenRequest = r => r.status === 'New' || r.status === 'In Progress';

  destroyAdminParkBreakdownChartRequests();
  if (adminRequestMixChart) {
    try {
      adminRequestMixChart.destroy();
    } catch (e) {}
    adminRequestMixChart = null;
  }

  if (typeof Chart !== 'undefined') {
    const gridColor = 'rgba(23, 74, 91, 0.08)';
    let barLabels;
    let barData;
    if (chartPark === 'all') {
      if (chartTitle) chartTitle.textContent = 'Open park suggestions by park (' + scopeLabel + ')';
      barLabels = PARK_NAMES_ORDERED.slice();
      barData = barLabels.map(p => ideas.filter(r => isOpenRequest(r) && (r.park || '') === p).length);
    } else {
      if (chartTitle) chartTitle.textContent = 'Open park suggestions by theme (' + scopeLabel + ')';
      barLabels = ideaThemeRows.slice();
      const byTheme = {};
      ideaThemeRows.forEach(t => {
        byTheme[t] = 0;
      });
      ideas.filter(isOpenRequest).forEach(r => {
        getIdeaRequestCategories(r).forEach(rawTheme => {
          let t = rawTheme || 'Other';
          if (byTheme[t] === undefined) t = 'Other';
          byTheme[t] = (byTheme[t] || 0) + 1;
        });
      });
      barData = ideaThemeRows.map(t => byTheme[t] || 0);
    }

    try {
      adminChartByParkRequests = new Chart(chartCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: barLabels,
          datasets: [
            {
              label: 'Open suggestions',
              data: barData,
              backgroundColor: barLabels.map((_, i) => CHART_IDEA_COLORS[i % CHART_IDEA_COLORS.length]),
              borderColor: '#174A5B',
              borderWidth: 1,
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label(ctx) {
                  const v = ctx.parsed.x;
                  return v === 1 ? '1 open' : v + ' open';
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              ticks: {
                stepSize: 1,
                callback(value) {
                  return Number.isInteger(value) ? value : '';
                }
              },
              grid: { color: gridColor }
            },
            y: {
              ticks: { autoSkip: false, font: { size: 10 } },
              grid: { display: false }
            }
          }
        }
      });
    } catch (e) {
      console.error(e);
      destroyAdminParkBreakdownChartRequests();
    }
  }

  if (chartPark === 'all') {
    if (ideaTableTitle) ideaTableTitle.textContent = 'Park suggestions — theme by park (' + scopeLabel + ')';

    const ideaCounts = {};
    ideaThemeRows.forEach(t => {
      ideaCounts[t] = {};
      PARK_NAMES_ORDERED.forEach(p => {
        ideaCounts[t][p] = 0;
      });
    });
    let ideaMax = 0;
    ideas.forEach(r => {
      const p = r.park || '';
      getIdeaRequestCategories(r).forEach(rawTheme => {
        let t = rawTheme || 'Other';
        if (ideaCounts[t] === undefined) t = 'Other';
        if (ideaCounts[t][p] === undefined) ideaCounts[t][p] = 0;
        ideaCounts[t][p]++;
      });
    });
    ideaThemeRows.forEach(t => {
      PARK_NAMES_ORDERED.forEach(p => {
        const v = ideaCounts[t][p] || 0;
        if (v > ideaMax) ideaMax = v;
      });
    });

    let ideaHtml =
      '<table><thead><tr><th>Theme</th>' +
      PARK_NAMES_ORDERED.map(p => '<th>' + escapeHtml(p) + '</th>').join('') +
      '</tr></thead><tbody>';
    ideaThemeRows.forEach(t => {
      ideaHtml += '<tr><th scope="row">' + escapeHtml(t) + '</th>';
      PARK_NAMES_ORDERED.forEach(p => {
        const v = ideaCounts[t][p] || 0;
        ideaHtml +=
          '<td style="background:' + tableCellBackgroundGold(v, ideaMax) + '">' + v + '</td>';
      });
      ideaHtml += '</tr>';
    });
    ideaHtml += '</tbody></table>';
    ideaHost.className = 'park-breakdown-table-host';
    ideaHost.innerHTML = ideaHtml;
  } else {
    if (ideaTableTitle) ideaTableTitle.textContent = 'Park suggestion themes — ' + scopeLabel;

    const byTheme = {};
    const byThemeOpen = {};
    const byThemeResolved = {};
    ideaThemeRows.forEach(t => {
      byTheme[t] = 0;
      byThemeOpen[t] = 0;
      byThemeResolved[t] = 0;
    });
    ideas.forEach(r => {
      getIdeaRequestCategories(r).forEach(rawTheme => {
        let t = rawTheme || 'Other';
        if (byTheme[t] === undefined) t = 'Other';
        byTheme[t] = (byTheme[t] || 0) + 1;
        if (r.status === 'Resolved') byThemeResolved[t] = (byThemeResolved[t] || 0) + 1;
        else byThemeOpen[t] = (byThemeOpen[t] || 0) + 1;
      });
    });
    const ideaTotal = ideas.length;
    let themeMax = 0;
    ideaThemeRows.forEach(t => {
      const v = byTheme[t] || 0;
      if (v > themeMax) themeMax = v;
    });
    if (themeMax < 1) themeMax = 1;

    let ideaHtml = '<div class="park-breakdown-single-issue" aria-label="Request themes for selected park">';
    ideaHtml +=
      '<p class="park-breakdown-single-issue__summary">' +
      '<strong>' +
      ideaTotal +
      '</strong> park ' +
      (ideaTotal === 1 ? 'suggestion' : 'suggestions') +
      ' at this park</p>';
    ideaHtml +=
      '<div class="park-breakdown-mix-wrap">' +
      '<div class="park-breakdown-mix-table-wrap"><table class="park-breakdown-mix-table"><thead><tr><th>Theme</th><th>Total</th><th>Open</th><th>Resolved</th></tr></thead><tbody>';
    ideaThemeRows.forEach((t, i) => {
      const v = byTheme[t] || 0;
      const color = CHART_IDEA_COLORS[i % CHART_IDEA_COLORS.length];
      const openCount = byThemeOpen[t] || 0;
      const resolvedCount = byThemeResolved[t] || 0;
      ideaHtml +=
        '<tr>' +
        '<td><span class="park-breakdown-mix-dot" style="background:' + color + '"></span>' + escapeHtml(t) + '</td>' +
        '<td>' + v + '</td>' +
        '<td>' + openCount + '</td>' +
        '<td>' + resolvedCount + '</td>' +
        '</tr>';
    });
    ideaHtml += '</tbody></table></div></div>';
    ideaHost.className = 'park-breakdown-table-host park-breakdown-table-host--single';
    ideaHost.innerHTML = ideaHtml;
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      try {
        if (adminChartByParkRequests) adminChartByParkRequests.resize();
        if (adminRequestMixChart) adminRequestMixChart.resize();
      } catch (e2) {}
    });
  });
}

function updateStats() {
  const issueReports = reports.filter(r => r.type !== 'Idea');
  const requests = reports.filter(r => r.type === 'Idea');
  document.getElementById('statTotal').textContent = issueReports.length;
  document.getElementById('statOpen').textContent = issueReports.filter(r => r.status === 'New' || r.status === 'In Progress').length;
  document.getElementById('statResolved').textContent = issueReports.filter(r => r.status === 'Resolved').length;
  document.getElementById('statReqTotal').textContent = requests.length;
  document.getElementById('statReqOpen').textContent = requests.filter(r => r.status === 'New' || r.status === 'In Progress').length;
  document.getElementById('statReqResolved').textContent = requests.filter(r => r.status === 'Resolved').length;
}

function renderDataHeatMap() {
  if (adminView !== 'data') {
    if (dataHeatMap) {
      try {
        dataHeatMap.remove();
      } catch (e) {}
      dataHeatMap = null;
    }
    return;
  }

  const host = document.getElementById('admin-data-heatmap');
  if (!host) return;
  host.classList.add('map-loading');

  const parkSel = document.getElementById('dataHeatParkFilter');
  const categorySel = document.getElementById('dataHeatCategoryFilter');
  if (parkSel) parkSel.value = dataHeatParkFilter;
  if (categorySel) categorySel.value = dataHeatCategoryFilter;

  if (typeof L === 'undefined' || typeof L.map !== 'function') {
    if (!dataHeatMap) {
      host.innerHTML =
        '<div class="map-error">The heatmap could not load. Run a local server and open localhost.</div>';
    }
    return;
  }

  if (!dataHeatMap) {
    host.innerHTML = '';
    dataHeatMap = L.map('admin-data-heatmap', { zoomControl: true }).setView([-41.2865, 174.7762], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(dataHeatMap);
  } else {
    const removeLayers = [];
    dataHeatMap.eachLayer(layer => {
      if (!(layer instanceof L.TileLayer)) removeLayers.push(layer);
    });
    removeLayers.forEach(layer => dataHeatMap.removeLayer(layer));
  }

  let ideas = reports.filter(r => r.type === 'Idea' && r.lat && r.lng);
  if (dataHeatParkFilter !== 'all') {
    ideas = ideas.filter(r => (r.park || '') === dataHeatParkFilter);
  }
  if (dataHeatCategoryFilter !== 'all') {
    ideas = ideas.filter(r => getIdeaRequestCategories(r).includes(dataHeatCategoryFilter));
  }

  if (typeof L.heatLayer === 'function') {
    const points = ideas.map(r => [r.lat, r.lng, 1]);
    if (points.length > 0) {
      L.heatLayer(points, {
        radius: 22,
        blur: 18,
        maxZoom: 15,
        minOpacity: 0.28,
        gradient: {
          0.15: '#ffb3b3',
          0.35: '#ff7a7a',
          0.55: '#ff4d4d',
          0.75: '#e53935',
          1.0: '#b71c1c'
        }
      }).addTo(dataHeatMap);
    }
  }

  const selectedParkBounds = dataHeatParkFilter !== 'all' ? getParkMapBounds(dataHeatParkFilter) : null;
  if (selectedParkBounds) {
    dataHeatMap.fitBounds(selectedParkBounds, { padding: [34, 34], maxZoom: 14 });
  } else if (ideas.length > 0) {
    const bounds = L.latLngBounds(ideas.map(r => [r.lat, r.lng]));
    dataHeatMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
  } else {
    dataHeatMap.setView([-41.2865, 174.7762], 10);
  }
  host.classList.remove('map-loading');
}

// ── Map
const MAP_MARKER_PALETTE = [
  { bg: '#174A5B', fg: '#fff' },
  { bg: '#A9C23F', fg: '#174A5B' },
  { bg: '#00BAB3', fg: '#fff' },
  { bg: '#FFCD00', fg: '#174A5B' },
  { bg: '#F57F29', fg: '#fff' },
  { bg: '#E73C3E', fg: '#fff' },
  { bg: '#D9B300', fg: '#174A5B' },
  { bg: '#D64550', fg: '#fff' }
];

function renderMap() {
  if (adminView !== 'map') {
    if (leafletMap) {
      try {
        leafletMap.remove();
      } catch (e) {}
      leafletMap = null;
    }
    return;
  }

  const mapEl = document.getElementById('admin-map');
  if (mapEl) mapEl.classList.add('map-loading');
  if (typeof L === 'undefined' || typeof L.map !== 'function') {
    if (mapEl && !leafletMap) {
      mapEl.innerHTML =
        '<div class="map-error">The map could not load. Run a local server (for example python3 -m http.server 8080) and open http://localhost:8080 — not a file link — and check your internet connection.</div>';
    }
    return;
  }

  if (!leafletMap) {
    if (mapEl) mapEl.innerHTML = '';
    leafletMap = L.map('admin-map', { zoomControl: true }).setView([-41.2865, 174.7762], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(leafletMap);
  } else {
    const toRemove = [];
    leafletMap.eachLayer(layer => {
      if (layer instanceof L.Marker) toRemove.push(layer);
    });
    toRemove.forEach(layer => leafletMap.removeLayer(layer));
  }

  let issueLocated = reports.filter(r => r.lat && r.lng && r.type !== 'Idea');
  if (currentParkFilter !== 'all') {
    issueLocated = issueLocated.filter(r => (r.park || '') === currentParkFilter);
  }
  if (currentFilter !== 'all') {
    issueLocated = issueLocated.filter(r => (r.status || '') === currentFilter);
  }

  let ideaLocated = reports.filter(r => r.lat && r.lng && r.type === 'Idea');
  if (currentParkFilter !== 'all') {
    ideaLocated = ideaLocated.filter(r => (r.park || '') === currentParkFilter);
  }
  if (currentRequestFilter !== 'all') {
    ideaLocated = ideaLocated.filter(r => (r.status || '') === currentRequestFilter);
  }

  const showIssuePins = mapPinFilter === 'all' || mapPinFilter === 'reports';
  const showIdeaPins = mapPinFilter === 'all' || mapPinFilter === 'requests';
  const issuesToPlot = showIssuePins ? issueLocated : [];
  const ideasToPlot = showIdeaPins ? ideaLocated : [];

  issuesToPlot.forEach((r, i) => {
    const num = i + 1;
    const st = MAP_MARKER_PALETTE[(num - 1) % MAP_MARKER_PALETTE.length];
    const icon = L.divIcon({
      html:
        '<div style="background:' +
        st.bg +
        ';color:' +
        st.fg +
        ';border-radius:50%;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35)">' +
        num +
        '</div>',
      className: '',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    L.marker([r.lat, r.lng], { icon })
      .addTo(leafletMap)
      .bindPopup(
        '<b>' + escapeHtml(r.category) + '</b><br>' +
        (r.park ? escapeHtml(r.park) + '<br>' : '') +
        escapeHtml(r.id) + ' · ' + escapeHtml(r.date)
      );
  });

  const ideaIcon = L.divIcon({
    html:
      '<div style="background:#D64550;color:#fff;border-radius:50%;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:13px;line-height:1;border:2px solid #FFCD00;box-shadow:0 2px 6px rgba(0,0,0,0.35)">💡</div>',
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
  ideasToPlot.forEach(r => {
    const theme = r.requestCategory || 'Park idea';
    L.marker([r.lat, r.lng], { icon: ideaIcon })
      .addTo(leafletMap)
      .bindPopup(
        '<b>' + escapeHtml(theme) + '</b><br>' +
        (r.park ? escapeHtml(r.park) + '<br>' : '') +
        escapeHtml(r.id) + ' · ' + escapeHtml(r.date)
      );
  });

  const allLocated = issuesToPlot.concat(ideasToPlot);
  if (allLocated.length > 0) {
    const bounds = L.latLngBounds(allLocated.map(r => [r.lat, r.lng]));
    leafletMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
  } else {
    leafletMap.setView([-41.2865, 174.7762], 10);
  }
  if (mapEl) mapEl.classList.remove('map-loading');
}

// ── Reports list
function adminRefSearchQuery() {
  const el = document.getElementById('adminRefSearch');
  if (!el || !el.value) return '';
  return el.value.trim().toLowerCase();
}

function reportsMatchingFilters() {
  const issueReports = reports.filter(r => r.type !== 'Idea');
  let byStatus =
    currentFilter === 'all'
      ? issueReports.slice()
      : issueReports.filter(r => r.status === currentFilter);
  if (currentParkFilter !== 'all') {
    byStatus = byStatus.filter(r => (r.park || '') === currentParkFilter);
  }
  const q = adminRefSearchQuery();
  if (!q) return byStatus;
  return byStatus.filter(r => (r.id || '').toLowerCase().includes(q));
}

function requestsMatchingFilters() {
  let byPark = reports.filter(r => r.type === 'Idea');
  if (currentParkFilter !== 'all') {
    byPark = byPark.filter(r => (r.park || '') === currentParkFilter);
  }
  if (currentRequestFilter !== 'all') {
    byPark = byPark.filter(r => (r.status || '') === currentRequestFilter);
  }
  const q = adminRefSearchQuery();
  if (!q) return byPark;
  return byPark.filter(r => (r.id || '').toLowerCase().includes(q));
}

function applyListReveal(listEl) {
  if (!listEl) return;
  const rows = listEl.querySelectorAll('.report-row');
  rows.forEach((row, i) => {
    row.classList.add('report-row-enter');
    row.style.animationDelay = String(Math.min(i * 28, 260)) + 'ms';
  });
}

function animateStatusBadgeForReport(reportId) {
  if (!reportId) return;
  const badge = document.querySelector('.report-row[data-report-id="' + CSS.escape(reportId) + '"] .report-badge');
  if (!badge) return;
  badge.classList.remove('report-badge-pop');
  void badge.offsetWidth;
  badge.classList.add('report-badge-pop');
  setTimeout(() => badge.classList.remove('report-badge-pop'), 520);
}

function renderReportsTable() {
  const list = document.getElementById('reportsTable');
  const filtered = reportsMatchingFilters();
  const q = adminRefSearchQuery();
  const allIssueReports = reports.filter(r => r.type !== 'Idea');
  let issueLocated = reports.filter(r => r.lat && r.lng && r.type !== 'Idea');
  if (currentParkFilter !== 'all') {
    issueLocated = issueLocated.filter(r => (r.park || '') === currentParkFilter);
  }
  if (currentFilter !== 'all') {
    issueLocated = issueLocated.filter(r => (r.status || '') === currentFilter);
  }
  const mapNumberById = {};
  issueLocated.forEach((r, i) => {
    mapNumberById[r.id] = i + 1;
  });

  if (filtered.length === 0) {
    if (allIssueReports.length === 0) {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--default"></div><div class="empty-state-title">No reports yet</div><div class="empty-state-sub">New issue reports will appear here as soon as they are submitted.</div></div>';
    } else if (q) {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--search"></div><div class="empty-state-title">No matching report</div><div class="empty-state-sub">Try a different reference number or clear the search.</div></div>';
    } else if (currentParkFilter !== 'all') {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--park"></div><div class="empty-state-title">No reports for this park</div><div class="empty-state-sub">Switch park filters to view other report records.</div></div>';
    } else {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--empty"></div><div class="empty-state-title">No reports in this filter</div><div class="empty-state-sub">Adjust status filters to broaden the results.</div></div>';
    }
    return;
  }

  list.innerHTML = filtered.map(r => {
    const idx = reports.indexOf(r);
    const badgeClass = r.status === 'New' ? 'badge-new'
      : r.status === 'In Progress' ? 'badge-progress'
      : 'badge-resolved';
    const urls = getReportPhotoUrls(r);
    const thumb = urls.length
      ? '<img class="report-thumb" src="' + urls[0] + '" alt="">'
      : '<div class="report-thumb-placeholder">🌿</div>';

    return (
      '<div class="report-row" data-report-id="' + escapeHtml(r.id || '') + '" onclick="openDetail(' + idx + ')">' +
        '<div class="report-map-index' + (mapNumberById[r.id] ? '' : ' report-map-index--empty') + '">' +
          (mapNumberById[r.id] || '—') +
        '</div>' +
        thumb +
        '<div class="report-info">' +
          '<div class="report-cat">' + r.category + '</div>' +
          '<div class="report-meta">' +
            (r.park ? escapeHtml(r.park) + ' · ' : '') +
            r.id + ' · ' + r.date + (r.lat ? ' · 📍 Located' : '') +
          '</div>' +
        '</div>' +
        '<span class="report-badge ' + badgeClass + '">' + r.status + '</span>' +
      '</div>'
    );
  }).join('');
  applyListReveal(list);
}

function renderRequestsTable() {
  const list = document.getElementById('requestsTable');
  const filtered = requestsMatchingFilters();
  const q = adminRefSearchQuery();
  const allRequests = reports.filter(r => r.type === 'Idea');

  if (filtered.length === 0) {
    if (allRequests.length === 0) {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--idea"></div><div class="empty-state-title">No suggestions yet</div><div class="empty-state-sub">Park ideas from the community will appear here.</div></div>';
    } else if (q) {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--search"></div><div class="empty-state-title">No matching suggestion</div><div class="empty-state-sub">Try another reference number or clear search.</div></div>';
    } else if (currentParkFilter !== 'all') {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--park"></div><div class="empty-state-title">No suggestions for this park</div><div class="empty-state-sub">Choose a different park to view more suggestions.</div></div>';
    } else if (currentRequestFilter !== 'all') {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--empty"></div><div class="empty-state-title">No suggestions in this status</div><div class="empty-state-sub">Switch status filters to show more suggestion items.</div></div>';
    } else {
      list.innerHTML = '<div class="empty-state"><div class="empty-state-icon empty-state-icon--default"></div><div class="empty-state-title">No suggestions in this view</div><div class="empty-state-sub">Try changing filters to reveal suggestion activity.</div></div>';
    }
    return;
  }

  list.innerHTML = filtered.map(r => {
    const idx = reports.indexOf(r);
    const badgeClass = r.status === 'New' ? 'badge-new'
      : r.status === 'In Progress' ? 'badge-progress'
      : 'badge-resolved';
    const theme = r.requestCategory || 'Other';
    return (
      '<div class="report-row report-row--request" data-report-id="' + escapeHtml(r.id || '') + '" onclick="openDetail(' + idx + ')">' +
        '<div class="report-thumb-placeholder">💡</div>' +
        '<div class="report-info">' +
          '<div class="report-cat-wrap"><div class="report-cat">' + escapeHtml(theme) + '</div><span class="report-theme-chip">Idea</span></div>' +
          '<div class="report-meta">' +
            (r.park ? escapeHtml(r.park) + ' · ' : '') +
            r.id + ' · ' + r.date + (r.lat && r.lng ? ' · 📍 Located' : '') +
          '</div>' +
          '<div class="report-meta">' + escapeHtml(r.description || '') + '</div>' +
        '</div>' +
        '<span class="report-badge ' + badgeClass + '">' + r.status + '</span>' +
      '</div>'
    );
  }).join('');
  applyListReveal(list);
}

function renderAdminTables() {
  const reportsList = document.getElementById('reportsTable');
  const requestsList = document.getElementById('requestsTable');
  if (reportsList) reportsList.classList.add('report-list-loading');
  if (requestsList) requestsList.classList.add('report-list-loading');
  setTimeout(() => {
    if (reportsList) reportsList.classList.remove('report-list-loading');
    if (requestsList) requestsList.classList.remove('report-list-loading');
  }, 210);
  renderReportsTable();
  renderRequestsTable();
  try {
    renderAdminInsights();
  } catch (e) {
    console.error(e);
  }
  try {
    renderParkBreakdown();
  } catch (e) {
    console.error(e);
  }
  try {
    renderAdminTrends();
  } catch (e) {
    console.error(e);
  }
  try {
    renderDataHeatMap();
  } catch (e) {
    console.error(e);
  }
}

function switchAdminTable(nextTable, btn) {
  currentAdminTable = nextTable;
  const reportsTable = document.getElementById('reportsTable');
  const requestsTable = document.getElementById('requestsTable');
  const reportsControls = document.getElementById('reportsControls');
  const requestsControls = document.getElementById('requestsControls');
  if (reportsTable) reportsTable.classList.toggle('is-hidden', nextTable !== 'reports');
  if (requestsTable) requestsTable.classList.toggle('is-hidden', nextTable !== 'requests');
  if (reportsControls) reportsControls.classList.toggle('is-hidden', nextTable !== 'reports');
  if (requestsControls) requestsControls.classList.toggle('is-hidden', nextTable !== 'requests');
  const btnRep = document.getElementById('adminShowReportsBtn');
  const btnReq = document.getElementById('adminShowRequestsBtn');
  if (btnRep) btnRep.classList.toggle('active', nextTable === 'reports');
  if (btnReq) btnReq.classList.toggle('active', nextTable === 'requests');
  if (btn) btn.blur();
  renderMap();
  renderAdminTables();
  scheduleAdminMapFixup();
}

function filterReports(filter, btn) {
  currentFilter = filter;
  document.querySelectorAll('#reportsControls .status-filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderMap();
  renderAdminTables();
  scheduleAdminMapFixup();
}

function filterRequests(filter, btn) {
  currentRequestFilter = filter;
  document.querySelectorAll('#requestsControls .request-status-filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderMap();
  renderAdminTables();
  scheduleAdminMapFixup();
}
function onAdminParkFilterChange(sourceId) {
  const source = document.getElementById(sourceId || 'adminParkFilter');
  currentParkFilter = source && source.value ? source.value : 'all';
  const reportsSel = document.getElementById('adminParkFilter');
  const requestsSel = document.getElementById('adminParkFilterRequests');
  if (reportsSel) reportsSel.value = currentParkFilter;
  if (requestsSel) requestsSel.value = currentParkFilter;
  renderMap();
  renderAdminTables();
  scheduleAdminMapFixup();
}

// ── Report detail panel
function openDetail(idx) {
  activeReportIdx = idx;
  const r = reports[idx];
  const kindLabel = r.type === 'Idea' ? 'Request' : 'Report';
  const categoryLabel = r.type === 'Idea' ? r.requestCategory || 'Park request' : r.category;
  const locationLabel =
    r.lat && r.lng
      ? r.lat.toFixed(4) + ', ' + r.lng.toFixed(4)
      : 'Not provided';
  const mapIndexLabel = (() => {
    if (r.type === 'Idea' || !r.lat || !r.lng) return null;
    let issueLocated = reports.filter(x => x.lat && x.lng && x.type !== 'Idea');
    if (currentParkFilter !== 'all') {
      issueLocated = issueLocated.filter(x => (x.park || '') === currentParkFilter);
    }
    if (currentFilter !== 'all') {
      issueLocated = issueLocated.filter(x => (x.status || '') === currentFilter);
    }
    const num = issueLocated.findIndex(x => x.id === r.id) + 1;
    return num > 0 ? String(num) : null;
  })();

  document.getElementById('dp-cat').textContent = categoryLabel;
  const detailUrls = getReportPhotoUrls(r);
  document.getElementById('dp-img-wrap').innerHTML = detailUrls
    .map(u => '<img src="' + u + '" alt="Report photo">')
    .join('');
  document.getElementById('dp-rows').innerHTML =
    '<div class="detail-section-title">Summary</div>' +
    '<div class="detail-row"><span>Type</span><span>' + kindLabel + '</span></div>' +
    '<div class="detail-row"><span>Park</span><span>' + escapeHtml(r.park || '—') + '</span></div>' +
    '<div class="detail-row"><span>Reference</span><span>' + escapeHtml(r.id || '—') + '</span></div>' +
    '<div class="detail-row"><span>Date</span><span>' + escapeHtml(r.date || '—') + '</span></div>' +
    (mapIndexLabel
      ? '<div class="detail-row"><span>Map number</span><span>#' + escapeHtml(mapIndexLabel) + '</span></div>'
      : '') +
    '<div class="detail-section-title detail-section-title--spaced">Location</div>' +
    '<div class="detail-row"><span>Coordinates</span><span>' + escapeHtml(locationLabel) + '</span></div>' +
    '<div class="detail-section-title detail-section-title--spaced">Notes</div>' +
    '<div class="detail-notes">' + escapeHtml(r.description || '—') + '</div>';

  document.getElementById('dp-status').value = r.status;
  document.getElementById('detailOverlay').classList.add('show');
}

function closeDetail() {
  document.getElementById('detailOverlay').classList.remove('show');
}

async function updateStatus() {
  if (activeReportIdx === null) return;
  const next = document.getElementById('dp-status').value;
  const r = reports[activeReportIdx];
  const reportId = r.id;
  r.status = next;
  if (next === 'Resolved') {
    r.resolvedAt = Date.now();
  } else {
    delete r.resolvedAt;
  }
  saveReports();
  await upsertSubmissionToSupabase(r);
  await pruneExpiredResolvedReports();
  updateStats();
  renderMap();
  renderAdminTables();
  animateStatusBadgeForReport(reportId);
  void refreshArchivedSummaryFromSupabase();
}
