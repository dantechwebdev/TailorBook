CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '',
  construction_notes TEXT NOT NULL DEFAULT '',
  style_tags TEXT NOT NULL DEFAULT '[]', fabric_tags TEXT NOT NULL DEFAULT '[]',
  occasion TEXT NOT NULL DEFAULT '', gender TEXT NOT NULL DEFAULT '',
  colour_family TEXT NOT NULL DEFAULT '', source_type TEXT NOT NULL,
  rights_status TEXT NOT NULL DEFAULT '', source_url TEXT NOT NULL DEFAULT '',
  photographer TEXT NOT NULL DEFAULT '', consent_ref TEXT NOT NULL DEFAULT '',
  quality_rating INTEGER NOT NULL DEFAULT 3, status TEXT NOT NULL DEFAULT 'draft',
  image_original_key TEXT NOT NULL DEFAULT '', image_ref_key TEXT NOT NULL DEFAULT '',
  image_mime TEXT NOT NULL DEFAULT 'image/jpeg',
  usage_count INTEGER NOT NULL DEFAULT 0, approved_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_designs_status ON designs(status);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reference_id TEXT NOT NULL,
  tailor_id TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL, created_at TEXT NOT NULL
);
