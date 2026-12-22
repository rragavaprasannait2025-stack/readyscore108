import { DatabaseSync } from 'node:sqlite';
import { initialHospitals } from './data.js';
import { hashPassword } from './auth.js';

const db = new DatabaseSync('smartrescue.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS hospitals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    emergency_status TEXT NOT NULL,
    icu_beds_available INTEGER NOT NULL,
    ventilators_available INTEGER NOT NULL,
    specialist_tags TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    source_type TEXT NOT NULL,
    waterlogging_risk TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS emergencies (
    id TEXT PRIMARY KEY,
    case_summary TEXT NOT NULL,
    required_capabilities TEXT NOT NULL,
    require_icu INTEGER NOT NULL,
    require_ventilator INTEGER NOT NULL,
    ambulance_lat REAL NOT NULL,
    ambulance_lon REAL NOT NULL,
    status TEXT NOT NULL,
    rejected_hospital_ids TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pre_alerts (
    id TEXT PRIMARY KEY,
    emergency_id TEXT NOT NULL,
    hospital_id TEXT NOT NULL,
    hospital_name TEXT NOT NULL,
    decision TEXT NOT NULL,
    reason TEXT,
    created_at TEXT NOT NULL,
    response_time TEXT
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    emergency_id TEXT,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    hospital_id TEXT,
    phone TEXT,
    hospital_name TEXT,
    hospital_address TEXT,
    hospital_contact TEXT,
    verified INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS hospital_facilities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hospital_id TEXT NOT NULL,
    facility_name TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL,
    verified_at TEXT,
    updated_by TEXT
  );

  CREATE TABLE IF NOT EXISTS symptom_checks (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    symptoms_text TEXT NOT NULL,
    follow_up_answers TEXT,
    suspected_conditions TEXT NOT NULL,
    recommended_specialist TEXT NOT NULL,
    is_emergency INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export function seedHospitalsIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) AS count FROM hospitals').get();
  if (row.count > 0) return;

  const insert = db.prepare(`
    INSERT INTO hospitals (
      id, name, short_name, latitude, longitude, emergency_status,
      icu_beds_available, ventilators_available, specialist_tags,
      updated_at, source_type, waterlogging_risk
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const h of initialHospitals) {
    insert.run(
      h.id,
      h.name,
      h.shortName,
      h.latitude,
      h.longitude,
      h.emergency_status,
      h.icu_beds_available,
      h.ventilators_available,
      JSON.stringify(h.specialist_tags),
      h.updated_at,
      h.source_type,
      h.waterlogging_risk
    );
  }
}

export function resetDatabase() {
  db.exec('DELETE FROM hospitals; DELETE FROM emergencies; DELETE FROM pre_alerts; DELETE FROM audit_logs;');
  seedHospitalsIfEmpty();
}

export function getAllHospitals() {
  const rows = db.prepare('SELECT * FROM hospitals').all();
  return rows.map((r) => ({
    ...r,
    shortName: r.short_name,
    specialist_tags: JSON.parse(r.specialist_tags),
  }));
}

export function getHospitalById(id) {
  const r = db.prepare('SELECT * FROM hospitals WHERE id = ?').get(id);
  if (!r) return null;
  return {
    ...r,
    shortName: r.short_name,
    specialist_tags: JSON.parse(r.specialist_tags),
  };
}

export function updateHospitalReadiness(id, patch) {
  const existing = getHospitalById(id);
  if (!existing) return null;

  const updated = {
    ...existing,
    ...patch,
    updated_at: new Date().toISOString(),
  };

  db.prepare(`
    UPDATE hospitals
    SET emergency_status = ?, icu_beds_available = ?, ventilators_available = ?,
        specialist_tags = ?, waterlogging_risk = ?, updated_at = ?
    WHERE id = ?
  `).run(
    updated.emergency_status,
    updated.icu_beds_available,
    updated.ventilators_available,
    JSON.stringify(updated.specialist_tags),
    updated.waterlogging_risk,
    updated.updated_at,
    id
  );

  return updated;
}

export function createEmergencyRecord(e) {
  db.prepare(`
    INSERT INTO emergencies (
      id, case_summary, required_capabilities, require_icu, require_ventilator,
      ambulance_lat, ambulance_lon, status, rejected_hospital_ids, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    e.id,
    e.case_summary,
    JSON.stringify(e.required_capabilities),
    e.require_icu ? 1 : 0,
    e.require_ventilator ? 1 : 0,
    e.ambulance_lat,
    e.ambulance_lon,
    e.status,
    JSON.stringify(e.rejected_hospital_ids),
    e.created_at
  );
  return e;
}

export function getEmergencyById(id) {
  const r = db.prepare('SELECT * FROM emergencies WHERE id = ?').get(id);
  if (!r) return null;
  return {
    ...r,
    required_capabilities: JSON.parse(r.required_capabilities),
    require_icu: Boolean(r.require_icu),
    require_ventilator: Boolean(r.require_ventilator),
    rejected_hospital_ids: JSON.parse(r.rejected_hospital_ids),
  };
}

export function getAllEmergencies() {
  const rows = db.prepare('SELECT * FROM emergencies ORDER BY created_at DESC LIMIT 50').all();
  return rows.map((r) => ({
    ...r,
    required_capabilities: JSON.parse(r.required_capabilities),
    require_icu: Boolean(r.require_icu),
    require_ventilator: Boolean(r.require_ventilator),
    rejected_hospital_ids: JSON.parse(r.rejected_hospital_ids),
  }));
}

export function updateEmergencyRecord(e) {
  db.prepare(`
    UPDATE emergencies SET status = ?, rejected_hospital_ids = ? WHERE id = ?
  `).run(e.status, JSON.stringify(e.rejected_hospital_ids), e.id);
}

export function createPreAlertRecord(a) {
  db.prepare(`
    INSERT INTO pre_alerts (id, emergency_id, hospital_id, hospital_name, decision, reason, created_at, response_time)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(a.id, a.emergency_id, a.hospital_id, a.hospital_name, a.decision, a.reason, a.created_at, a.response_time);
  return a;
}

export function getPreAlertById(id) {
  return db.prepare('SELECT * FROM pre_alerts WHERE id = ?').get(id) || null;
}

export function updatePreAlertRecord(a) {
  db.prepare(`
    UPDATE pre_alerts SET decision = ?, reason = ?, response_time = ? WHERE id = ?
  `).run(a.decision, a.reason, a.response_time, a.id);
}

export function addAuditLog(emergencyId, message) {
  db.prepare('INSERT INTO audit_logs (emergency_id, message, created_at) VALUES (?, ?, ?)').run(
    emergencyId || null,
    message,
    new Date().toISOString()
  );
}

export function getAuditLogs() {
  return db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 50').all();
}

// --- USERS & AUTH ---
export function seedUsersAndFacilities() {
  const uCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (uCount === 0) {
    const insUser = db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, hospital_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const now = new Date().toISOString();
    insUser.run('usr-patient-1', 'patient@demo.com', 'Demo Patient', hashPassword('patient123'), 'patient', null, now);
    insUser.run('usr-admin-1', 'admin@demo.com', 'Hospital Admin', hashPassword('admin123'), 'hospital_admin', 'hosp-b', now);
  }

  const fCount = db.prepare('SELECT COUNT(*) AS c FROM hospital_facilities').get().c;
  if (fCount === 0) {
    const insFac = db.prepare(
      'INSERT INTO hospital_facilities (hospital_id, facility_name, category, status, verified_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const now = new Date().toISOString();
    const defaultFacilities = [
      // Hospital A: closest, lacks Cardiac ICU & Cardiologist
      ['hosp-a', 'Cardiologist Availability', 'cardiac', 'unavailable', now, 'system'],
      ['hosp-a', 'Cardiac ICU', 'cardiac', 'unavailable', now, 'system'],
      ['hosp-a', 'ECG Facilities', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-a', 'CT Scan Facilities', 'neuro', 'unconfirmed', null, 'system'],
      // Hospital B: verified cardiac & neuro
      ['hosp-b', 'Cardiologist Availability', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-b', 'Cardiac Emergency Services', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-b', 'ECG Facilities', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-b', 'Cardiac ICU', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-b', 'Neurologist Availability', 'neuro', 'verified_available', now, 'system'],
      ['hosp-b', 'CT Scan Facilities', 'neuro', 'verified_available', now, 'system'],
      ['hosp-b', 'MRI Facilities', 'neuro', 'temporarily_unavailable', now, 'system'],
      // Hospital C: verified cardiac
      ['hosp-c', 'Cardiologist Availability', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-c', 'Cardiac Emergency Services', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-c', 'ECG Facilities', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-c', 'Cardiac ICU', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-c', 'Neurologist Availability', 'neuro', 'unconfirmed', null, 'system'],
      // Hospital D: unconfirmed / stale
      ['hosp-d', 'Cardiologist Availability', 'cardiac', 'unconfirmed', null, 'system'],
      ['hosp-d', 'CT Scan Facilities', 'neuro', 'unconfirmed', null, 'system'],
      // Hospital F: verified
      ['hosp-f', 'Cardiologist Availability', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-f', 'Cardiac ICU', 'cardiac', 'verified_available', now, 'system'],
      ['hosp-f', 'Neurologist Availability', 'neuro', 'verified_available', now, 'system'],
      ['hosp-f', 'CT Scan Facilities', 'neuro', 'verified_available', now, 'system'],
      ['hosp-f', 'MRI Facilities', 'neuro', 'verified_available', now, 'system'],
    ];
    for (const f of defaultFacilities) insFac.run(...f);
  }
}

export function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email) || null;
}

export function createUser({ id, email, name, password_hash, role, hospital_id, phone, hospital_name, hospital_address, hospital_contact, verified = 1 }) {
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, email, name, password_hash, role, hospital_id, phone, hospital_name, hospital_address, hospital_contact, verified, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, email, name, password_hash, role, hospital_id || null, phone || null, hospital_name || null, hospital_address || null, hospital_contact || null, verified ? 1 : 0, now);
  return { id, email, name, role, hospital_id, phone, hospital_name, verified: Boolean(verified) };
}

export function getFacilitiesForHospital(hospitalId) {
  return db.prepare('SELECT * FROM hospital_facilities WHERE hospital_id = ?').all(hospitalId);
}

export function upsertHospitalFacility({ hospital_id, facility_name, category, status, updated_by }) {
  const existing = db
    .prepare('SELECT id FROM hospital_facilities WHERE hospital_id = ? AND facility_name = ?')
    .get(hospital_id, facility_name);
  const now = status === 'unconfirmed' ? null : new Date().toISOString();
  if (existing) {
    db.prepare(
      'UPDATE hospital_facilities SET status = ?, category = ?, verified_at = ?, updated_by = ? WHERE id = ?'
    ).run(status, category, now, updated_by, existing.id);
  } else {
    db.prepare(
      'INSERT INTO hospital_facilities (hospital_id, facility_name, category, status, verified_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(hospital_id, facility_name, category, status, now, updated_by);
  }
  return getFacilitiesForHospital(hospital_id);
}

export function saveSymptomCheck(record) {
  db.prepare(
    'INSERT INTO symptom_checks (id, user_id, symptoms_text, follow_up_answers, suspected_conditions, recommended_specialist, is_emergency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    record.id,
    record.user_id || null,
    record.symptoms_text,
    JSON.stringify(record.follow_up_answers || {}),
    JSON.stringify(record.suspected_conditions || record.possible_conditions || []),
    record.recommended_specialist,
    record.is_emergency ? 1 : 0,
    record.created_at
  );
}

seedHospitalsIfEmpty();
seedUsersAndFacilities();

// Safe column migration for existing smartrescue.db
for (const col of ['phone TEXT', 'hospital_name TEXT', 'hospital_address TEXT', 'hospital_contact TEXT', 'verified INTEGER DEFAULT 1']) {
  try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch {}
}
