// Simulated Mumbai hospitals & readiness data for ReadyScore prototype
// Clearly labelled as simulated data per hackathon guidelines.

const now = Date.now();
const minsAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

export const initialHospitals = [
  {
    id: 'hosp-a',
    name: 'Hospital A — Bandra Metro Care (Simulated)',
    shortName: 'Hospital A (Bandra)',
    latitude: 19.0596,
    longitude: 72.8295,
    emergency_status: 'open',
    icu_beds_available: 0, // Closest, but lacks ICU bed -> excluded by hard filter!
    ventilators_available: 1,
    specialist_tags: ['Trauma', 'General Emergency'],
    updated_at: minsAgo(2),
    source_type: 'simulated',
    waterlogging_risk: 'low',
  },
  {
    id: 'hosp-b',
    name: 'Hospital B — KEM Central Trauma (Simulated)',
    shortName: 'Hospital B (Parel)',
    latitude: 19.0022,
    longitude: 72.8416,
    emergency_status: 'open',
    icu_beds_available: 3,
    ventilators_available: 2,
    specialist_tags: ['Cardiology', 'Trauma', 'Neurology', 'General Emergency'],
    updated_at: minsAgo(4),
    source_type: 'simulated',
    waterlogging_risk: 'moderate',
  },
  {
    id: 'hosp-c',
    name: 'Hospital C — Sion Regional Medical (Simulated)',
    shortName: 'Hospital C (Sion)',
    latitude: 19.0405,
    longitude: 72.8626,
    emergency_status: 'open',
    icu_beds_available: 4,
    ventilators_available: 3,
    specialist_tags: ['Cardiology', 'Trauma', 'General Emergency'],
    updated_at: minsAgo(3),
    source_type: 'simulated',
    waterlogging_risk: 'low',
  },
  {
    id: 'hosp-d',
    name: 'Hospital D — Andheri West Apex (Simulated)',
    shortName: 'Hospital D (Andheri)',
    latitude: 19.1307,
    longitude: 72.8266,
    emergency_status: 'open',
    icu_beds_available: 2,
    ventilators_available: 2,
    specialist_tags: ['Cardiology', 'Neurology', 'Trauma'],
    updated_at: minsAgo(45), // Stale readiness (> 30 mins) -> flagged/excluded!
    source_type: 'simulated',
    waterlogging_risk: 'high',
  },
  {
    id: 'hosp-e',
    name: 'Hospital E — Dadar Heart & Lung (Simulated)',
    shortName: 'Hospital E (Dadar)',
    latitude: 19.0213,
    longitude: 72.8424,
    emergency_status: 'diverting', // Diverting -> excluded
    icu_beds_available: 1,
    ventilators_available: 1,
    specialist_tags: ['Cardiology'],
    updated_at: minsAgo(5),
    source_type: 'simulated',
    waterlogging_risk: 'low',
  },
  {
    id: 'hosp-f',
    name: 'Hospital F — Powai Lakeside Care (Simulated)',
    shortName: 'Hospital F (Powai)',
    latitude: 19.1197,
    longitude: 72.9051,
    emergency_status: 'open',
    icu_beds_available: 5,
    ventilators_available: 4,
    specialist_tags: ['Cardiology', 'Trauma', 'Neurology', 'General Emergency'],
    updated_at: minsAgo(6),
    source_type: 'simulated',
    waterlogging_risk: 'low',
  },
];

export const defaultAmbulance = {
  id: 'amb-108-mh01',
  callsign: '108-MH01-ALPHA',
  latitude: 19.0544,
  longitude: 72.8402, // Near Bandra/Khar
  status: 'standby',
};
