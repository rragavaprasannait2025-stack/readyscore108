-- SmartRescue 360 Supabase (PostgreSQL) Schema
-- Run this in your Supabase SQL Editor after creating your project (e.g. South Asia - Mumbai)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('patient', 'hospital_admin')),
  hospital_id TEXT,
  phone TEXT,
  hospital_name TEXT,
  hospital_address TEXT,
  hospital_contact TEXT,
  verified BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hospitals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  emergency_status TEXT NOT NULL,
  icu_beds_available INTEGER NOT NULL,
  ventilators_available INTEGER NOT NULL,
  specialist_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  source_type TEXT NOT NULL,
  waterlogging_risk TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hospital_facilities (
  id SERIAL PRIMARY KEY,
  hospital_id TEXT REFERENCES hospitals(id) ON DELETE CASCADE,
  facility_name TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('verified_available', 'unavailable', 'unconfirmed', 'temporarily_unavailable')),
  verified_at TIMESTAMPTZ,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS symptom_checks (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  symptoms_text TEXT NOT NULL,
  follow_up_answers JSONB,
  suspected_conditions JSONB NOT NULL,
  recommended_specialist TEXT NOT NULL,
  is_emergency BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergencies (
  id TEXT PRIMARY KEY,
  case_summary TEXT NOT NULL,
  required_capabilities JSONB NOT NULL,
  require_icu BOOLEAN NOT NULL,
  require_ventilator BOOLEAN NOT NULL,
  ambulance_lat DOUBLE PRECISION NOT NULL,
  ambulance_lon DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL,
  rejected_hospital_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pre_alerts (
  id TEXT PRIMARY KEY,
  emergency_id TEXT REFERENCES emergencies(id),
  hospital_id TEXT REFERENCES hospitals(id),
  hospital_name TEXT NOT NULL,
  decision TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  response_time TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  emergency_id TEXT,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
