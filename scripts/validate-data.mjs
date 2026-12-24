import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve('public/data');
const requiredFiles = ['atlas-meta.json', 'destinations.json', 'trips.json', 'advisories.json'];

const readJson = (file) => {
  const fullPath = path.join(dataDir, file);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
};

for (const file of requiredFiles) {
  if (!fs.existsSync(path.join(dataDir, file))) {
    throw new Error(`Missing required data file: ${file}`);
  }
}

const meta = readJson('atlas-meta.json');
const destinations = readJson('destinations.json');
const trips = readJson('trips.json');
const advisories = readJson('advisories.json');

const regionIds = new Set(meta.regions.map((r) => r.region_id));
const hubIds = new Set(meta.hubs.map((h) => h.hub_id));
const opIds = new Set(meta.operators.map((o) => o.operator_id));
const destIds = new Set();

for (const d of destinations) {
  if (destIds.has(d.destination_id)) throw new Error(`Duplicate destination_id: ${d.destination_id}`);
  destIds.add(d.destination_id);
  if (!regionIds.has(d.region_id)) throw new Error(`Unknown region_id on ${d.destination_id}: ${d.region_id}`);
  for (const h of hubIds) {
    if (!d.reachability?.[h]) throw new Error(`Missing reachability[${h}] on ${d.destination_id}`);
  }
  for (let m = 1; m <= 12; m++) {
    if (!d.seasons?.[String(m)]) throw new Error(`Missing month ${m} season on ${d.destination_id}`);
  }
}

for (const t of trips) {
  if (!opIds.has(t.operator_id)) throw new Error(`Unknown operator_id on ${t.trip_id}: ${t.operator_id}`);
  if (!Array.isArray(t.stops) || t.stops.length === 0) throw new Error(`Trip has no stops: ${t.trip_id}`);
  for (const s of t.stops) {
    if (!destIds.has(s.destination_id)) throw new Error(`Unknown stop destination on ${t.trip_id}: ${s.destination_id}`);
  }
}

for (const a of advisories) {
  for (const did of a.affected_destinations) {
    if (!destIds.has(did)) throw new Error(`Unknown advisory destination on ${a.advisory_id}: ${did}`);
  }
}

console.log(
  `Atlas data contract OK — ${meta.hubs.length} hubs, ${meta.regions.length} regions, ${destinations.length} destinations, ${trips.length} trips, ${advisories.length} advisories.`
);
