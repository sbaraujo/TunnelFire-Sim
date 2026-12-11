-- SYGMA TUNNEL FIRE & EVACUATION AI
-- SQLite Database Schema — Phases 1–5
-- Developer: SYGMA SMS AIS

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  client TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  engineer TEXT NOT NULL DEFAULT '',
  normative_framework TEXT NOT NULL DEFAULT 'NFPA 502 / ABNT NBR 15661',
  description TEXT NOT NULL DEFAULT '',
  evacuation_config_json TEXT NOT NULL DEFAULT '{}',
  protection_config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tunnel_geometries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('road', 'rail', 'metro')),
  section_shape TEXT NOT NULL CHECK (section_shape IN ('rectangular', 'horseshoe', 'circular')),
  length_m REAL NOT NULL CHECK (length_m > 0),
  width_m REAL NOT NULL CHECK (width_m > 0),
  height_m REAL NOT NULL CHECK (height_m > 0),
  arch_radius_m REAL NOT NULL DEFAULT 5.5,
  gradient_pct REAL NOT NULL DEFAULT 0.0,
  curvature_radius_m REAL NOT NULL DEFAULT 0.0,
  lanes INTEGER NOT NULL DEFAULT 2,
  sidewalk_left_width_m REAL NOT NULL DEFAULT 1.0,
  sidewalk_right_width_m REAL NOT NULL DEFAULT 1.0,
  sidewalk_height_m REAL NOT NULL DEFAULT 0.25,
  twin_bore INTEGER NOT NULL DEFAULT 1,
  bore_spacing_m REAL NOT NULL DEFAULT 25.0,
  wall_roughness_darcy REAL NOT NULL DEFAULT 0.022,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tunnel_elements (
  id TEXT PRIMARY KEY,
  geometry_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (
    type IN ('cross_passage', 'refuge_area', 'portal', 'shaft', 'jet_fan', 'emergency_exit', 'obstacle')
  ),
  name TEXT NOT NULL,
  chainage_m REAL NOT NULL,
  lateral_offset_m REAL NOT NULL DEFAULT 0.0,
  elevation_m REAL NOT NULL DEFAULT 0.0,
  width_m REAL NOT NULL DEFAULT 1.5,
  height_m REAL NOT NULL DEFAULT 2.2,
  length_m REAL NOT NULL DEFAULT 3.0,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (geometry_id) REFERENCES tunnel_geometries(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fire_scenarios (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  fire_chainage_m REAL NOT NULL DEFAULT 450.0,
  peak_hrr_mw REAL NOT NULL CHECK (peak_hrr_mw > 0),
  growth_alpha_kw_s2 REAL NOT NULL CHECK (growth_alpha_kw_s2 > 0),
  plateau_duration_s REAL NOT NULL DEFAULT 900.0,
  decay_time_s REAL NOT NULL DEFAULT 1200.0,
  convective_fraction REAL NOT NULL DEFAULT 0.70,
  radiative_fraction REAL NOT NULL DEFAULT 0.30,
  co_yield_kg_kg REAL NOT NULL DEFAULT 0.055,
  soot_yield_kg_kg REAL NOT NULL DEFAULT 0.085,
  heat_of_combustion_mj_kg REAL NOT NULL DEFAULT 27.0,
  ambient_temp_c REAL NOT NULL DEFAULT 25.0,
  ambient_pressure_kpa REAL NOT NULL DEFAULT 101.325,
  imposed_velocity_ms REAL NOT NULL DEFAULT 3.0,
  active_jet_fans INTEGER NOT NULL DEFAULT 8,
  jet_fan_thrust_n REAL NOT NULL DEFAULT 1100.0,
  standard_ref TEXT NOT NULL DEFAULT 'NFPA 502 / ABNT NBR 15661',
  extensions_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
