import express from 'express';
import cors from 'cors';
import { defaultAmbulance } from './data.js';
import { hashPassword, verifyPassword, signToken, verifyToken, requireAuth } from './auth.js';
import {
  getAllHospitals,
  getHospitalById,
  updateHospitalReadiness,
  createEmergencyRecord,
  getEmergencyById,
  getAllEmergencies,
  updateEmergencyRecord,
  createPreAlertRecord,
  getPreAlertById,
  updatePreAlertRecord,
  addAuditLog,
  getAuditLogs,
  resetDatabase,
  getUserByEmail,
  createUser,
  getFacilitiesForHospital,
  upsertHospitalFacility,
  saveSymptomCheck,
} from './db.js';

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('dist'));

const STALE_THRESHOLD_MINS = 30;
let ambulance = { ...defaultAmbulance };

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function estimateEtaMins(distanceKm, waterloggingRisk = 'low') {
  const speedKmh =
    waterloggingRisk === 'high' ? 14 : waterloggingRisk === 'moderate' ? 18 : 22;
  return Math.max(3, Math.round((distanceKm / speedKmh) * 60));
}

function matchHospitals(emergency) {
  const {
    required_capabilities = [],
    require_icu = true,
    require_ventilator = false,
    ambulance_lat = ambulance.latitude,
    ambulance_lon = ambulance.longitude,
    rejected_hospital_ids = [],
  } = emergency;

  const hospitals = getAllHospitals();
  const nowMs = Date.now();
  const eligible = [];
  const excluded = [];

  for (const h of hospitals) {
    const distanceKm = Number(
      haversineKm(ambulance_lat, ambulance_lon, h.latitude, h.longitude).toFixed(2)
    );
    const etaMins = estimateEtaMins(distanceKm, h.waterlogging_risk);
    const ageMins = Math.round((nowMs - new Date(h.updated_at).getTime()) / 60000);
    const reasons = [];

    if (rejected_hospital_ids.includes(h.id)) {
      reasons.push('Previously rejected pre-alert for this emergency');
    }
    if (h.emergency_status !== 'open') {
      reasons.push(`Emergency desk status is "${h.emergency_status}" (not open)`);
    }
    if (require_icu && h.icu_beds_available < 1) {
      reasons.push('No ICU beds available (0 ICU beds)');
    }
    if (require_ventilator && h.ventilators_available < 1) {
      reasons.push('No ventilators available (0 ventilators)');
    }
    for (const cap of required_capabilities) {
      if (!h.specialist_tags.includes(cap)) {
        reasons.push(`Missing required specialist: ${cap}`);
      }
    }
    if (ageMins > STALE_THRESHOLD_MINS) {
      reasons.push(`Readiness data is stale (${ageMins} mins old > ${STALE_THRESHOLD_MINS}m limit)`);
    }

    const enriched = {
      ...h,
      distance_km: distanceKm,
      eta_mins: etaMins,
      readiness_age_mins: ageMins,
      is_stale: ageMins > STALE_THRESHOLD_MINS,
    };

    if (reasons.length > 0) {
      excluded.push({ ...enriched, eligible: false, exclusion_reasons: reasons });
    } else {
      eligible.push({ ...enriched, eligible: true, exclusion_reasons: [] });
    }
  }

  eligible.sort((a, b) => {
    if (a.eta_mins !== b.eta_mins) return a.eta_mins - b.eta_mins;
    return a.readiness_age_mins - b.readiness_age_mins;
  });
  excluded.sort((a, b) => a.distance_km - b.distance_km);

  return { eligible, excluded };
}

// --- ROUTES ---

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', database: 'sqlite', mode: 'simulated-prototype' });
});

app.get('/api/hospitals', (_req, res) => {
  const nowMs = Date.now();
  const list = getAllHospitals().map((h) => {
    const ageMins = Math.round((nowMs - new Date(h.updated_at).getTime()) / 60000);
    return {
      ...h,
      readiness_age_mins: ageMins,
      is_stale: ageMins > STALE_THRESHOLD_MINS,
    };
  });
  res.json(list);
});

app.patch('/api/hospitals/:id/readiness', (req, res) => {
  const { id } = req.params;
  const {
    icu_beds_available,
    ventilators_available,
    emergency_status,
    specialist_tags,
    waterlogging_risk,
  } = req.body;

  const patch = {
    ...(icu_beds_available !== undefined && { icu_beds_available: Number(icu_beds_available) }),
    ...(ventilators_available !== undefined && {
      ventilators_available: Number(ventilators_available),
    }),
    ...(emergency_status !== undefined && { emergency_status }),
    ...(specialist_tags !== undefined && { specialist_tags }),
    ...(waterlogging_risk !== undefined && { waterlogging_risk }),
  };

  const updated = updateHospitalReadiness(id, patch);
  if (!updated) return res.status(404).json({ error: 'Hospital not found' });

  addAuditLog(null, `Updated readiness for ${updated.shortName}`);
  res.json(updated);
});

app.get('/api/ambulance', (_req, res) => {
  res.json(ambulance);
});

app.get('/api/emergencies', (_req, res) => {
  res.json(getAllEmergencies());
});

app.post('/api/emergencies', (req, res) => {
  const {
    case_summary,
    required_capabilities = ['Cardiology'],
    require_icu = true,
    require_ventilator = false,
    ambulance_lat,
    ambulance_lon,
  } = req.body;

  const emergency = createEmergencyRecord({
    id: `emg-${Date.now()}`,
    case_summary: case_summary || 'Acute cardiac chest pain, unstable vitals',
    required_capabilities,
    require_icu,
    require_ventilator,
    ambulance_lat: ambulance_lat ?? ambulance.latitude,
    ambulance_lon: ambulance_lon ?? ambulance.longitude,
    status: 'matching',
    rejected_hospital_ids: [],
    created_at: new Date().toISOString(),
  });

  const matchResult = matchHospitals(emergency);
  addAuditLog(
    emergency.id,
    `Matched ${matchResult.eligible.length} eligible, ${matchResult.excluded.length} excluded`
  );

  res.json({ emergency, ...matchResult });
});

app.post('/api/emergencies/:id/match', (req, res) => {
  const emergency = getEmergencyById(req.params.id);
  if (!emergency) return res.status(404).json({ error: 'Emergency not found' });
  const matchResult = matchHospitals(emergency);
  res.json({ emergency, ...matchResult });
});

app.post('/api/pre-alerts', (req, res) => {
  const { emergency_id, hospital_id } = req.body;
  const emergency = getEmergencyById(emergency_id);
  const hospital = getHospitalById(hospital_id);
  if (!emergency || !hospital) {
    return res.status(404).json({ error: 'Emergency or Hospital not found' });
  }

  const alert = createPreAlertRecord({
    id: `pa-${Date.now()}`,
    emergency_id,
    hospital_id,
    hospital_name: hospital.shortName,
    decision: 'pending',
    reason: null,
    created_at: new Date().toISOString(),
    response_time: null,
  });

  emergency.status = 'pre_alert_sent';
  updateEmergencyRecord(emergency);
  addAuditLog(emergency_id, `Pre-alert sent to ${hospital.shortName}`);
  res.json(alert);
});

app.post('/api/pre-alerts/:id/respond', (req, res) => {
  const { decision, reason } = req.body;
  const alert = getPreAlertById(req.params.id);
  if (!alert) return res.status(404).json({ error: 'Pre-alert not found' });

  alert.decision = decision;
  alert.reason = reason || (decision === 'accepted' ? 'Bed & team confirmed' : 'Capacity unavailable');
  alert.response_time = new Date().toISOString();
  updatePreAlertRecord(alert);

  const emergency = getEmergencyById(alert.emergency_id);
  let fallbackMatch = null;

  if (emergency) {
    if (decision === 'accepted') {
      emergency.status = 'confirmed';
      ambulance.status = 'en_route';
      addAuditLog(emergency.id, `CONFIRMED: ${alert.hospital_name} accepted pre-alert`);
    } else if (decision === 'rejected') {
      emergency.rejected_hospital_ids.push(alert.hospital_id);
      emergency.status = 'fallback_matching';
      fallbackMatch = matchHospitals(emergency);
      addAuditLog(emergency.id, `REJECTED: ${alert.hospital_name} (${alert.reason})`);
    }
    updateEmergencyRecord(emergency);
  }

  res.json({ alert, emergency, fallbackMatch });
});

app.post('/api/ai-summary', (req, res) => {
  const { notes = '', required_capabilities = [], hospital_name = '' } = req.body;
  const trimmed = notes.trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'Dispatcher notes are required' });
  }

  res.json({
    draft_title: 'Structured Pre-Hospital Handover Draft (AI-Assisted)',
    receiving_hospital: hospital_name || 'Pending Selection',
    chief_complaint: trimmed.split('.')[0] || trimmed,
    required_resources: required_capabilities.length ? required_capabilities.join(', ') : 'General Emergency',
    dispatcher_notes_raw: trimmed,
    safety_notice:
      'AI-assisted summary for human review only. Does not diagnose, choose treatment, or override clinical staff.',
    generated_at: new Date().toISOString(),
  });
});

app.get('/api/audit-logs', (_req, res) => {
  res.json(getAuditLogs());
});

// --- AUTHENTICATION ROUTES ---
app.post('/api/auth/register', (req, res) => {
  const {
    email,
    name,
    password,
    confirm_password,
    role = 'patient',
    phone,
    hospital_id,
    hospital_name,
    hospital_address,
    hospital_contact,
  } = req.body;

  if (!email || !name || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }
  if (confirm_password !== undefined && password !== confirm_password) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }
  if (getUserByEmail(email)) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const safeRole = role === 'hospital_admin' ? 'hospital_admin' : 'patient';
  if (safeRole === 'patient' && !phone) {
    return res.status(400).json({ error: 'Phone number is required for patient registration' });
  }
  if (safeRole === 'hospital_admin' && (!hospital_name || !hospital_address || !hospital_contact)) {
    return res.status(400).json({ error: 'Hospital name, address, and contact number are required' });
  }

  const user = createUser({
    id: `usr-${Date.now()}`,
    email,
    name,
    password_hash: hashPassword(password),
    role: safeRole,
    hospital_id: safeRole === 'hospital_admin' ? hospital_id || 'hosp-b' : null,
    phone,
    hospital_name,
    hospital_address,
    hospital_contact,
    verified: safeRole === 'patient' ? 1 : 0,
  });
  const token = signToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    hospital_id: user.hospital_id,
  });
  res.json({ token, user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password, role } = req.body;
  const user = getUserByEmail(email);
  if (!user || !verifyPassword(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (role && user.role !== role) {
    return res.status(403).json({
      error: `This account is registered as ${user.role === 'hospital_admin' ? 'Admin (Hospital)' : 'User (Patient)'}. Please select the matching role.`,
    });
  }
  const token = signToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    hospital_id: user.hospital_id,
  });
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      hospital_id: user.hospital_id,
      verified: Boolean(user.verified),
    },
  });
});

app.get('/api/auth/me', (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const user = verifyToken(token);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  res.json({ user });
});

// --- AI SYMPTOM ANALYSIS ---
const CONDITION_FACILITY_MAP = {
  cardiac: ['Cardiologist Availability', 'Cardiac Emergency Services', 'ECG Facilities', 'Cardiac ICU'],
  neuro: ['Neurologist Availability', 'CT Scan Facilities', 'MRI Facilities'],
  trauma: ['Trauma', 'ECG Facilities'],
  general: ['ECG Facilities'],
};

app.post('/api/symptoms/analyze', requireAuth('patient'), (req, res) => {
  const { symptoms_text = '', follow_up_answers = {} } = req.body;
  const text = symptoms_text.trim().toLowerCase();
  if (!text) return res.status(400).json({ error: 'Please describe your symptoms' });

  const RULES = [
    {
      match: /chest|tightness|left arm|jaw pain|angina/,
      name: 'Myocardial Infarction (Heart Attack) / Acute Coronary Syndrome',
      category: 'cardiac',
      specialist: 'Cardiology',
      emergency: true,
      support: ['Chest pain/tightness', 'Radiating arm/jaw discomfort or sweating'],
      explanation: 'Classic ischemic cardiac symptoms that require immediate ECG and troponin testing.',
    },
    {
      match: /palpitation|racing heart|irregular heartbeat/,
      name: 'Cardiac Arrhythmia (e.g., Atrial Fibrillation / Tachycardia)',
      category: 'cardiac',
      specialist: 'Cardiology',
      emergency: false,
      support: ['Irregular or rapid heartbeat'],
      explanation: 'Abnormal heart rhythm that should be evaluated with an ECG.',
    },
    {
      match: /slurred|face droop|arm weakness|stroke|sudden numbness|paralysis/,
      name: 'Acute Stroke / Transient Ischemic Attack (TIA)',
      category: 'neuro',
      specialist: 'Neurology',
      emergency: true,
      support: ['Sudden neurological deficit (weakness, numbness, or speech difficulty)'],
      explanation: 'Time-critical cerebrovascular event requiring immediate CT/MRI brain imaging.',
    },
    {
      match: /stiff neck.*fever|fever.*stiff neck|photophobia/,
      name: 'Suspected Meningitis',
      category: 'neuro',
      specialist: 'Neurology',
      emergency: true,
      support: ['Fever with neck stiffness or light sensitivity'],
      explanation: 'Potential central nervous system infection requiring urgent emergency evaluation.',
    },
    {
      match: /migraine|throbbing head|headache|aura/,
      name: 'Migraine / Severe Headache Disorder',
      category: 'neuro',
      specialist: 'Neurology',
      emergency: false,
      support: ['Headache / throbbing head pain'],
      explanation: 'Commonly linked to migraine or tension headache; rule out red flags if sudden/severe.',
    },
    {
      match: /shortness of breath|wheez|asthma|cannot breathe|breathless/,
      name: 'Acute Asthma Exacerbation / Bronchospasm',
      category: 'general',
      specialist: 'General Emergency',
      emergency: true,
      support: ['Shortness of breath or wheezing'],
      explanation: 'Airway constriction requiring urgent bronchodilator and oxygen assessment.',
    },
    {
      match: /cough.*fever|fever.*cough|phlegm|pneumonia/,
      name: 'Pneumonia / Lower Respiratory Tract Infection',
      category: 'general',
      specialist: 'General Emergency',
      emergency: false,
      support: ['Fever with productive cough'],
      explanation: 'Lung infection that may require chest X-ray and antibiotics.',
    },
    {
      match: /high fever.*joint|body ache.*fever|dengue|rash.*fever/,
      name: 'Dengue Fever / Viral Hemorrhagic Illness',
      category: 'general',
      specialist: 'General Emergency',
      emergency: false,
      support: ['High fever with severe body/joint aches or rash'],
      explanation: 'Common vector-borne viral illness in India; requires platelet/CBC monitoring.',
    },
    {
      match: /right.*stomach|lower right.*pain|appendic/,
      name: 'Acute Appendicitis',
      category: 'general',
      specialist: 'General Emergency',
      emergency: true,
      support: ['Localized right lower abdominal pain'],
      explanation: 'Inflammation of the appendix requiring urgent surgical evaluation.',
    },
    {
      match: /vomit|diarrhea|loose motion|stomach cramp|food poison/,
      name: 'Acute Gastroenteritis / Food Poisoning',
      category: 'general',
      specialist: 'General Emergency',
      emergency: false,
      support: ['Nausea, vomiting, or diarrhea'],
      explanation: 'Gastrointestinal infection or toxin exposure; monitor hydration.',
    },
    {
      match: /burning.*urin|painful urin|uti|frequent urin/,
      name: 'Urinary Tract Infection (UTI)',
      category: 'general',
      specialist: 'General Emergency',
      emergency: false,
      support: ['Burning or painful urination'],
      explanation: 'Bacterial urinary infection requiring urinalysis and targeted antibiotics.',
    },
    {
      match: /bleeding|fracture|broken|accident|burn|injury/,
      name: 'Acute Trauma / Fracture / Soft-Tissue Injury',
      category: 'trauma',
      specialist: 'Trauma',
      emergency: true,
      support: ['Physical trauma, bleeding, or suspected fracture'],
      explanation: 'Requires immediate wound care, stabilization, and X-ray/imaging.',
    },
  ];

  const matched = RULES.filter((r) => r.match.test(text));
  const possible_conditions = matched.length
    ? matched.map((m) => ({
        name: m.name,
        supporting_symptoms: m.support,
        explanation: m.explanation,
      }))
    : [
        {
          name: 'Unspecified Viral / Systemic Condition (Needs Clinical Exam)',
          supporting_symptoms: [symptoms_text.trim()],
          explanation: 'Your symptoms do not match a single specific emergency pattern; a physician should evaluate you in person.',
        },
      ];

  const primary = matched[0] || { category: 'general', specialist: 'General Emergency', emergency: false };
  const isEmergency =
    matched.some((m) => m.emergency) ||
    /unconscious|severe|seizure/.test(text) ||
    follow_up_answers.severity === 'severe';

  const result = {
    id: `sym-${Date.now()}`,
    symptoms_text: symptoms_text.trim(),
    follow_up_answers,
    follow_up_questions: [
      'How long have these symptoms been present (minutes, hours, or days)?',
      'On a scale of mild, moderate, or severe, how intense are the symptoms right now?',
      'Are you experiencing any associated symptoms such as fever, dizziness, shortness of breath, or numbness?',
    ],
    possible_conditions,
    recommended_specialist: primary.specialist,
    condition_category: primary.category,
    is_emergency: isEmergency,
    emergency_guidance: isEmergency
      ? 'URGENT WARNING SIGNS DETECTED: Do not delay care. Call India Emergency 112 immediately or proceed to the nearest verified emergency hospital.'
      : 'No immediate life-threatening red flags detected from text alone, but seek prompt medical evaluation if symptoms worsen.',
    uncertainty_notice:
      'This is an AI-assisted informational triage aid, NOT a confirmed medical diagnosis. No accuracy percentage is guaranteed; a qualified clinician must evaluate you.',
    created_at: new Date().toISOString(),
  };

  saveSymptomCheck(result);
  res.json(result);
});

// --- FACILITY VERIFICATION & SUITABILITY RECOMMENDATION ---
app.get('/api/hospitals/:id/facilities', (req, res) => {
  const hospital = getHospitalById(req.params.id);
  if (!hospital) return res.status(404).json({ error: 'Hospital not found' });
  res.json({ hospital, facilities: getFacilitiesForHospital(req.params.id) });
});

app.patch('/api/hospitals/:id/facilities', requireAuth('hospital_admin'), (req, res) => {
  if (req.user.hospital_id && req.user.hospital_id !== req.params.id) {
    return res.status(403).json({ error: 'You can only manage your own hospital' });
  }
  const { facility_name, category = 'general', status } = req.body;
  if (!facility_name || !status) {
    return res.status(400).json({ error: 'facility_name and status are required' });
  }
  const updated = upsertHospitalFacility({
    hospital_id: req.params.id,
    facility_name,
    category,
    status,
    updated_by: req.user.email,
  });
  addAuditLog(null, `Admin ${req.user.email} updated ${facility_name} at ${req.params.id} to ${status}`);
  res.json({ facilities: updated });
});

app.get('/api/hospitals/recommend', (req, res) => {
  const lat = Number(req.query.lat ?? ambulance.latitude);
  const lon = Number(req.query.lon ?? ambulance.longitude);
  const specialist = req.query.specialist || 'Cardiology';
  const category = req.query.category || 'cardiac';
  const requiredFacilities = CONDITION_FACILITY_MAP[category] || CONDITION_FACILITY_MAP.general;

  const hospitals = getAllHospitals();
  const nowMs = Date.now();

  const recommendations = hospitals.map((h) => {
    const distance_km = Number(haversineKm(lat, lon, h.latitude, h.longitude).toFixed(2));
    const eta_mins = estimateEtaMins(distance_km, h.waterlogging_risk);
    const ageMins = Math.round((nowMs - new Date(h.updated_at).getTime()) / 60000);
    const facs = getFacilitiesForHospital(h.id);
    const facMap = Object.fromEntries(facs.map((f) => [f.facility_name, f]));

    const available_facilities = [];
    const missing_facilities = [];
    const unverified_facilities = [];

    for (const reqFac of requiredFacilities) {
      const f = facMap[reqFac];
      if (!f || f.status === 'unconfirmed') {
        unverified_facilities.push(reqFac);
      } else if (f.status === 'verified_available') {
        available_facilities.push(reqFac);
      } else {
        missing_facilities.push(`${reqFac} (${f.status.replace('_', ' ')})`);
      }
    }

    const hasSpecialist = h.specialist_tags.includes(specialist);
    const isOpen = h.emergency_status === 'open';
    let overall_suitability = 'Suitable (Verified)';
    if (!isOpen || missing_facilities.length > 0 || !hasSpecialist) {
      overall_suitability = 'Not Suitable (Missing Required Facility/Specialist)';
    } else if (unverified_facilities.length > 0 || ageMins > STALE_THRESHOLD_MINS) {
      overall_suitability = 'Needs Verification';
    }

    return {
      ...h,
      distance_km,
      eta_mins,
      readiness_age_mins: ageMins,
      is_stale: ageMins > STALE_THRESHOLD_MINS,
      has_required_specialist: hasSpecialist,
      required_facilities: requiredFacilities,
      available_facilities,
      missing_facilities,
      unverified_facilities,
      overall_suitability,
      facilities_detail: facs,
    };
  });

  // Sort by suitability first, then ETA
  const rankOrder = {
    'Suitable (Verified)': 0,
    'Needs Verification': 1,
    'Not Suitable (Missing Required Facility/Specialist)': 2,
  };
  recommendations.sort((a, b) => {
    const rDiff = rankOrder[a.overall_suitability] - rankOrder[b.overall_suitability];
    if (rDiff !== 0) return rDiff;
    return a.eta_mins - b.eta_mins;
  });

  res.json({
    origin: { lat, lon },
    specialist,
    category,
    required_facilities: requiredFacilities,
    recommendations,
  });
});

app.post('/api/reset', (_req, res) => {
  resetDatabase();
  ambulance = { ...defaultAmbulance };
  res.json({ status: 'reset' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`ReadyScore API (SQLite) running on http://localhost:${PORT}`);
});
