export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_lexiscene_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS learning_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        language_code TEXT NOT NULL DEFAULT 'en',
        cefr_level TEXT NOT NULL DEFAULT 'B1',
        interests_json TEXT NOT NULL DEFAULT '["일상","기술","여행"]',
        goal_text TEXT NOT NULL DEFAULT '출퇴근길 실용 어휘력 강화',
        daily_word_target INTEGER NOT NULL DEFAULT 10,
        daily_review_cap INTEGER NOT NULL DEFAULT 25,
        onboarding_completed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS provider_configs (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        llm_provider TEXT NOT NULL DEFAULT 'gemini_api',
        llm_model TEXT NOT NULL DEFAULT 'gemini-3.8-flash',
        image_provider TEXT NOT NULL DEFAULT 'gemini_image',
        image_model TEXT NOT NULL DEFAULT 'gemini-nano-banana-2.1',
        tts_provider TEXT NOT NULL DEFAULT 'gemini_tts',
        tts_model TEXT NOT NULL DEFAULT 'gemini-3.8-flash-tts',
        tts_voice TEXT NOT NULL DEFAULT 'Kore',
        sound_provider TEXT NOT NULL DEFAULT 'freesound',
        google_oauth_client_id TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        local_uri TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        provider TEXT NOT NULL,
        prompt_or_query TEXT NOT NULL,
        bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_packs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        target_date TEXT NOT NULL UNIQUE,
        language_code TEXT NOT NULL DEFAULT 'en',
        target_word_count INTEGER NOT NULL DEFAULT 10,
        pack_status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS theme_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pack_id INTEGER NOT NULL REFERENCES daily_packs(id) ON DELETE CASCADE,
        batch_index INTEGER NOT NULL,
        theme_title TEXT NOT NULL,
        theme_description TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(pack_id, batch_index)
      );

      CREATE TABLE IF NOT EXISTS word_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id INTEGER NOT NULL REFERENCES theme_batches(id) ON DELETE CASCADE,
        language_code TEXT NOT NULL DEFAULT 'en',
        lemma TEXT NOT NULL,
        phonetic TEXT,
        part_of_speech TEXT NOT NULL,
        core_meaning_ko TEXT NOT NULL,
        etymology_summary TEXT NOT NULL,
        cognitive_nuance TEXT,
        image_prompt TEXT NOT NULL,
        image_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
        tts_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'active',
        media_status TEXT NOT NULL DEFAULT 'pending',
        sort_order INTEGER NOT NULL DEFAULT 0,
        learned_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_word_cards_batch ON word_cards(batch_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_word_cards_lemma ON word_cards(language_code, lemma);

      CREATE TABLE IF NOT EXISTS word_examples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        word_card_id INTEGER NOT NULL REFERENCES word_cards(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL,
        sentence TEXT NOT NULL,
        translation TEXT NOT NULL,
        tts_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_word_examples_card ON word_examples(word_card_id, sort_order);

      CREATE TABLE IF NOT EXISTS word_memories (
        word_card_id INTEGER PRIMARY KEY REFERENCES word_cards(id) ON DELETE CASCADE,
        memory_text TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS morphemes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        language_code TEXT NOT NULL DEFAULT 'en',
        canonical_key TEXT NOT NULL UNIQUE,
        display_form TEXT NOT NULL,
        type TEXT NOT NULL,
        allomorphs_json TEXT NOT NULL DEFAULT '[]',
        core_meaning TEXT NOT NULL,
        cognitive_note TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_morphemes_lang_type ON morphemes(language_code, type);

      CREATE TABLE IF NOT EXISTS word_morphemes (
        word_card_id INTEGER NOT NULL REFERENCES word_cards(id) ON DELETE CASCADE,
        morpheme_id INTEGER NOT NULL REFERENCES morphemes(id) ON DELETE CASCADE,
        position_order INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (word_card_id, morpheme_id)
      );

      CREATE INDEX IF NOT EXISTS idx_word_morphemes_morpheme ON word_morphemes(morpheme_id);

      CREATE TABLE IF NOT EXISTS morpheme_unlocks (
        morpheme_id INTEGER PRIMARY KEY REFERENCES morphemes(id) ON DELETE CASCADE,
        unlocked_on_date TEXT NOT NULL,
        first_word_card_id INTEGER REFERENCES word_cards(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_morpheme_unlocks_date ON morpheme_unlocks(unlocked_on_date);

      CREATE TABLE IF NOT EXISTS scene_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id INTEGER NOT NULL UNIQUE REFERENCES theme_batches(id) ON DELETE CASCADE,
        scene_text TEXT NOT NULL,
        scene_translation TEXT NOT NULL,
        image_prompt TEXT NOT NULL,
        sound_query TEXT NOT NULL,
        image_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
        tts_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
        sound_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
        sound_attribution TEXT,
        generation_status TEXT NOT NULL DEFAULT 'pending',
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scene_card_words (
        scene_card_id INTEGER NOT NULL REFERENCES scene_cards(id) ON DELETE CASCADE,
        word_card_id INTEGER NOT NULL REFERENCES word_cards(id) ON DELETE CASCADE,
        PRIMARY KEY (scene_card_id, word_card_id)
      );

      CREATE INDEX IF NOT EXISTS idx_scene_card_words_word ON scene_card_words(word_card_id);

      CREATE TABLE IF NOT EXISTS srs_cards (
        word_card_id INTEGER PRIMARY KEY REFERENCES word_cards(id) ON DELETE CASCADE,
        due_at TEXT NOT NULL,
        last_review_at TEXT,
        stability REAL NOT NULL DEFAULT 0,
        stability_fast REAL NOT NULL DEFAULT 0,
        difficulty REAL NOT NULL DEFAULT 0,
        scheduled_days INTEGER NOT NULL DEFAULT 0,
        learning_step INTEGER NOT NULL DEFAULT 0,
        reps INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        state INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_srs_cards_due ON srs_cards(due_at);

      CREATE TABLE IF NOT EXISTS quiz_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        target_date TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        total_questions INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS quiz_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL REFERENCES quiz_sessions(id) ON DELETE CASCADE,
        word_card_id INTEGER NOT NULL REFERENCES word_cards(id) ON DELETE CASCADE,
        is_review_word INTEGER NOT NULL DEFAULT 0,
        prompt_sentence TEXT NOT NULL,
        translation_hint TEXT NOT NULL,
        expected_forms_json TEXT NOT NULL,
        user_answer TEXT NOT NULL,
        is_correct INTEGER NOT NULL,
        match_kind TEXT NOT NULL,
        used_hint INTEGER NOT NULL DEFAULT 0,
        inferred_rating INTEGER NOT NULL,
        manual_override_rating INTEGER,
        response_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_quiz_attempts_session ON quiz_attempts(session_id);

      CREATE TABLE IF NOT EXISTS pending_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pending_jobs_status ON pending_jobs(status, created_at);
    `,
  },
  {
    version: 2,
    name: 'add_openai_oauth_client_id',
    sql: `
      ALTER TABLE provider_configs
      ADD COLUMN openai_oauth_client_id TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 3,
    name: 'add_cloudflare_image_and_gemini_only_tts',
    sql: `
      ALTER TABLE provider_configs
      ADD COLUMN cloudflare_account_id TEXT NOT NULL DEFAULT '';

      UPDATE provider_configs
      SET image_provider = 'cloudflare_image',
          image_model = '@cf/black-forest-labs/flux-1-schnell',
          tts_provider = 'gemini_tts',
          tts_model = 'gemini-3.8-flash-tts',
          tts_voice = 'Kore'
      WHERE id = 1;
    `,
  },
];
