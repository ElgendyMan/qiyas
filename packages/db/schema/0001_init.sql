-- Qiyas (منصة قياس) MVP schema - PostgreSQL 16
-- Source of truth: execution plan v1.0, section 3.
-- Conventions: uuid ids, timestamptz in UTC, snake_case names.
-- Tenant rule: every company table carries company_id, and child rows
-- reference their parent through a composite (company_id, parent_id) key,
-- so a row can never point at another company's row.

-- 1. Enumerated types -------------------------------------------------------

CREATE TYPE company_status AS ENUM ('pending', 'active', 'suspended');
CREATE TYPE staff_role AS ENUM ('owner', 'hr');
CREATE TYPE staff_status AS ENUM ('invited', 'active', 'disabled');
CREATE TYPE test_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE attempt_status
    AS ENUM ('in_progress', 'submitted', 'expired', 'graded');
CREATE TYPE closure_type AS ENUM ('candidate', 'system');
CREATE TYPE invitation_status
    AS ENUM ('sent', 'opened', 'started', 'completed', 'expired');
CREATE TYPE question_type
    AS ENUM ('multiple_choice', 'true_false', 'short_essay', 'work_scenario');
CREATE TYPE question_section AS ENUM
    ('logical', 'language', 'technical', 'behavioral');
CREATE TYPE speciality AS ENUM ('frontend', 'support', 'sales');
CREATE TYPE pipeline_stage
    AS ENUM ('new', 'tested', 'interview', 'accepted', 'rejected');
CREATE TYPE file_kind AS ENUM ('cv', 'logo');
CREATE TYPE email_status AS ENUM ('queued', 'sent', 'failed');
CREATE TYPE audit_actor_type AS ENUM ('staff', 'operator');

-- 2. Companies and team -----------------------------------------------------

CREATE TABLE companies (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name               text NOT NULL
                           CHECK (length(trim(name)) BETWEEN 1 AND 120),
    slug               text NOT NULL
                           CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    logo_file_id       uuid,
    default_locale     text NOT NULL DEFAULT 'ar'
                           CHECK (default_locale IN ('ar', 'en')),
    reply_promise_days smallint NOT NULL DEFAULT 7
                           CHECK (reply_promise_days > 0),
    status             company_status NOT NULL DEFAULT 'pending',
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT companies_slug_key UNIQUE (slug)
);

CREATE TABLE staff_users (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id          uuid NOT NULL REFERENCES companies (id),
    email               text NOT NULL
                            CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    password_hash       text,
    name                text NOT NULL
                            CHECK (length(trim(name)) BETWEEN 1 AND 80),
    role                staff_role NOT NULL,
    status              staff_status NOT NULL DEFAULT 'invited',
    last_login_at       timestamptz,
    invite_token_hash   text,
    invite_expires_at   timestamptz,
    reset_token_hash    text,
    reset_expires_at    timestamptz,
    failed_login_count  smallint NOT NULL DEFAULT 0,
    failed_login_window_started_at timestamptz,
    session_version     integer NOT NULL DEFAULT 1,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT staff_users_company_id_id_key UNIQUE (company_id, id)
);

CREATE UNIQUE INDEX staff_users_email_lower_key
    ON staff_users (lower(email));

CREATE INDEX staff_users_company_id_idx ON staff_users (company_id);

CREATE TABLE files (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id        uuid NOT NULL REFERENCES companies (id),
    kind              file_kind NOT NULL,
    storage_key       text NOT NULL UNIQUE,
    byte_size         bigint NOT NULL CHECK (byte_size > 0),
    mime              text NOT NULL,
    original_filename text,
    uploaded_by       uuid NOT NULL,
    deleted_at        timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT files_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT files_uploaded_by_fkey FOREIGN KEY (company_id, uploaded_by)
        REFERENCES staff_users (company_id, id),
    CONSTRAINT files_kind_mime_check CHECK (
        (kind = 'cv' AND mime IN ('application/pdf',
            'application/vnd.openxmlformats-officedocument.'
            || 'wordprocessingml.document'))
        OR (kind = 'logo' AND mime IN ('image/png', 'image/svg+xml'))
    ),
    CONSTRAINT files_size_check CHECK (
        (kind = 'cv' AND byte_size <= 5 * 1024 * 1024)
        OR (kind = 'logo' AND byte_size <= 1024 * 1024)
    )
);

ALTER TABLE companies
    ADD CONSTRAINT companies_logo_file_fkey
    FOREIGN KEY (id, logo_file_id) REFERENCES files (company_id, id);

CREATE INDEX files_company_id_idx ON files (company_id, kind);

-- 3. Questions --------------------------------------------------------------

CREATE TABLE bank_questions (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    speciality     speciality NOT NULL,
    section        question_section NOT NULL,
    type           question_type NOT NULL,
    title_ar       text,
    title_en       text,
    options        jsonb,
    correct_answer jsonb,
    difficulty     smallint NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
    is_active      boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bank_questions_title_check
        CHECK (title_ar IS NOT NULL OR title_en IS NOT NULL),
    CONSTRAINT bank_questions_shape_check CHECK (
        CASE
            WHEN type IN ('multiple_choice', 'work_scenario') THEN
                options IS NOT NULL
                AND jsonb_typeof(options) = 'array'
                AND jsonb_array_length(options) BETWEEN 2 AND 5
                AND correct_answer IS NOT NULL
                AND options @> jsonb_build_array(
                        jsonb_build_object('id', correct_answer))
            WHEN type = 'true_false' THEN
                options IS NULL
                AND jsonb_typeof(correct_answer) = 'boolean'
            ELSE
                options IS NULL AND correct_answer IS NULL
        END
    )
);

CREATE INDEX bank_questions_lookup_idx
    ON bank_questions (speciality, section, type)
    WHERE is_active;

CREATE TABLE company_questions (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id     uuid NOT NULL REFERENCES companies (id),
    speciality     speciality NOT NULL,
    section        question_section NOT NULL,
    type           question_type NOT NULL,
    title_ar       text,
    title_en       text,
    options        jsonb,
    correct_answer jsonb,
    difficulty     smallint NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
    created_by     uuid NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT company_questions_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT company_questions_title_check
        CHECK (title_ar IS NOT NULL OR title_en IS NOT NULL),
    CONSTRAINT company_questions_created_by_fkey
        FOREIGN KEY (company_id, created_by)
        REFERENCES staff_users (company_id, id),
    CONSTRAINT company_questions_shape_check CHECK (
        CASE
            WHEN type IN ('multiple_choice', 'work_scenario') THEN
                options IS NOT NULL
                AND jsonb_typeof(options) = 'array'
                AND jsonb_array_length(options) BETWEEN 2 AND 5
                AND correct_answer IS NOT NULL
                AND options @> jsonb_build_array(
                        jsonb_build_object('id', correct_answer))
            WHEN type = 'true_false' THEN
                options IS NULL
                AND jsonb_typeof(correct_answer) = 'boolean'
            ELSE
                options IS NULL AND correct_answer IS NULL
        END
    )
);

CREATE INDEX company_questions_company_id_idx
    ON company_questions (company_id, speciality, section);

-- 4. Tests and their frozen questions ---------------------------------------

CREATE TABLE tests (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id         uuid NOT NULL REFERENCES companies (id),
    title_ar           text,
    title_en           text,
    job_role           text,
    job_role_en        text,
    duration_min       smallint NOT NULL
                           CHECK (duration_min BETWEEN 5 AND 180),
    pass_threshold_pct smallint NOT NULL
                           CHECK (pass_threshold_pct BETWEEN 1 AND 100),
    attempts_allowed   smallint NOT NULL DEFAULT 1
                           CHECK (attempts_allowed BETWEEN 1 AND 3),
    shuffle            boolean NOT NULL DEFAULT false,
    status             test_status NOT NULL DEFAULT 'draft',
    created_by         uuid NOT NULL,
    published_at       timestamptz,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tests_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT tests_title_check
        CHECK (title_ar IS NOT NULL OR title_en IS NOT NULL),
    CONSTRAINT tests_created_by_fkey FOREIGN KEY (company_id, created_by)
        REFERENCES staff_users (company_id, id),
    CONSTRAINT tests_published_check CHECK (
        (status = 'draft' AND published_at IS NULL)
        OR (status <> 'draft' AND published_at IS NOT NULL)
    )
);

CREATE INDEX tests_company_id_status_idx ON tests (company_id, status);

CREATE TABLE test_questions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id          uuid NOT NULL,
    test_id             uuid NOT NULL,
    bank_question_id    uuid REFERENCES bank_questions (id),
    company_question_id uuid,
    position            smallint NOT NULL CHECK (position >= 1),
    points              numeric(6, 2) NOT NULL DEFAULT 1 CHECK (points > 0),
    snapshot            jsonb,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT test_questions_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT test_questions_position_key UNIQUE (test_id, position)
        DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT test_questions_test_fkey FOREIGN KEY (company_id, test_id)
        REFERENCES tests (company_id, id),
    CONSTRAINT test_questions_company_question_fkey
        FOREIGN KEY (company_id, company_question_id)
        REFERENCES company_questions (company_id, id),
    CONSTRAINT test_questions_source_check CHECK (
        (bank_question_id IS NULL) <> (company_question_id IS NULL)
    ),
    CONSTRAINT test_questions_snapshot_check CHECK (
        snapshot IS NULL OR jsonb_typeof(snapshot) = 'object'
    )
);

CREATE INDEX test_questions_test_id_idx
    ON test_questions (test_id, position);
CREATE INDEX test_questions_company_question_id_idx
    ON test_questions (company_question_id)
    WHERE company_question_id IS NOT NULL;
CREATE INDEX test_questions_bank_question_id_idx
    ON test_questions (bank_question_id)
    WHERE bank_question_id IS NOT NULL;

CREATE TABLE test_notification_mutes (
    company_id uuid NOT NULL,
    test_id    uuid NOT NULL,
    user_id    uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (test_id, user_id),
    CONSTRAINT test_notification_mutes_test_fkey
        FOREIGN KEY (company_id, test_id) REFERENCES tests (company_id, id),
    CONSTRAINT test_notification_mutes_user_fkey
        FOREIGN KEY (company_id, user_id)
        REFERENCES staff_users (company_id, id)
);

-- 5. Candidates, invitations, public links ----------------------------------

CREATE TABLE candidates (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id    uuid NOT NULL REFERENCES companies (id),
    email         text NOT NULL
                      CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    name          text NOT NULL CHECK (length(trim(name)) > 0),
    cv_file_id    uuid,
    current_stage pipeline_stage NOT NULL DEFAULT 'new',
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT candidates_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT candidates_cv_file_fkey FOREIGN KEY (company_id, cv_file_id)
        REFERENCES files (company_id, id)
);

CREATE UNIQUE INDEX candidates_company_email_key
    ON candidates (company_id, lower(email));
CREATE INDEX candidates_company_stage_idx
    ON candidates (company_id, current_stage);

CREATE TABLE invitations (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      uuid NOT NULL,
    test_id         uuid NOT NULL,
    candidate_id    uuid NOT NULL,
    candidate_email text NOT NULL,
    token_hash      text NOT NULL UNIQUE
                        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    status          invitation_status NOT NULL DEFAULT 'sent',
    locale          text NOT NULL DEFAULT 'ar'
                        CHECK (locale IN ('ar', 'en')),
    sent_at         timestamptz NOT NULL DEFAULT now(),
    expires_at      timestamptz NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT invitations_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT invitations_test_fkey FOREIGN KEY (company_id, test_id)
        REFERENCES tests (company_id, id),
    CONSTRAINT invitations_candidate_fkey
        FOREIGN KEY (company_id, candidate_id)
        REFERENCES candidates (company_id, id)
);

CREATE UNIQUE INDEX invitations_test_email_key
    ON invitations (test_id, lower(candidate_email));
CREATE INDEX invitations_test_id_idx ON invitations (test_id, status);
CREATE INDEX invitations_expiry_idx ON invitations (expires_at)
    WHERE status IN ('sent', 'opened');

CREATE TABLE test_links (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid NOT NULL,
    test_id     uuid NOT NULL,
    token_hash  text NOT NULL UNIQUE
                    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    max_uses    smallint NOT NULL CHECK (max_uses BETWEEN 1 AND 500),
    uses_count  smallint NOT NULL DEFAULT 0,
    expires_at  timestamptz NOT NULL,
    is_paused   boolean NOT NULL DEFAULT false,
    created_by  uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT test_links_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT test_links_uses_check CHECK (uses_count <= max_uses),
    CONSTRAINT test_links_test_fkey FOREIGN KEY (company_id, test_id)
        REFERENCES tests (company_id, id),
    CONSTRAINT test_links_created_by_fkey
        FOREIGN KEY (company_id, created_by)
        REFERENCES staff_users (company_id, id)
);

CREATE INDEX test_links_test_id_idx ON test_links (test_id);

-- 6. Attempts and answers ---------------------------------------------------

CREATE TABLE attempts (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id          uuid NOT NULL,
    test_id             uuid NOT NULL,
    candidate_id        uuid NOT NULL,
    invitation_id       uuid,
    test_link_id        uuid,
    token_hash          text NOT NULL UNIQUE
                            CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    status              attempt_status NOT NULL DEFAULT 'in_progress',
    closed_via          closure_type,
    attempt_no          smallint NOT NULL CHECK (attempt_no >= 1),
    locale              text NOT NULL CHECK (locale IN ('ar', 'en')),
    question_order      uuid[] NOT NULL,
    started_at          timestamptz NOT NULL DEFAULT now(),
    expires_at          timestamptz NOT NULL,
    submitted_at        timestamptz,
    tab_switch_count    integer NOT NULL DEFAULT 0,
    tab_switch_times    timestamptz[] NOT NULL DEFAULT '{}',
    other_signals       jsonb NOT NULL DEFAULT '[]'::jsonb,
    consent_text        text NOT NULL,
    consent_accepted_at timestamptz NOT NULL,
    final_score_pct     numeric(5, 2)
                            CHECK (final_score_pct BETWEEN 0 AND 100),
    is_passed           boolean,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT attempts_company_id_id_key UNIQUE (company_id, id),
    CONSTRAINT attempts_candidate_attempt_key
        UNIQUE (candidate_id, test_id, attempt_no),
    CONSTRAINT attempts_test_fkey FOREIGN KEY (company_id, test_id)
        REFERENCES tests (company_id, id),
    CONSTRAINT attempts_candidate_fkey
        FOREIGN KEY (company_id, candidate_id)
        REFERENCES candidates (company_id, id),
    CONSTRAINT attempts_invitation_fkey
        FOREIGN KEY (company_id, invitation_id)
        REFERENCES invitations (company_id, id),
    CONSTRAINT attempts_link_fkey FOREIGN KEY (company_id, test_link_id)
        REFERENCES test_links (company_id, id),
    CONSTRAINT attempts_source_check CHECK (
        (invitation_id IS NULL) <> (test_link_id IS NULL)
    ),
    CONSTRAINT attempts_status_check CHECK (
        (status = 'in_progress'
            AND closed_via IS NULL AND submitted_at IS NULL)
        OR (status IN ('submitted', 'expired')
            AND closed_via IS NOT NULL AND submitted_at IS NOT NULL)
        OR (status = 'graded'
            AND closed_via IS NOT NULL AND submitted_at IS NOT NULL
            AND final_score_pct IS NOT NULL)
    ),
    CONSTRAINT attempts_score_check CHECK (
        (final_score_pct IS NULL) = (is_passed IS NULL)
    ),
    CONSTRAINT attempts_tab_switch_check CHECK (
        tab_switch_count = cardinality(tab_switch_times)
    ),
    CONSTRAINT attempts_signals_check CHECK (
        jsonb_typeof(other_signals) = 'array'
    )
);

CREATE INDEX attempts_test_id_idx ON attempts (test_id, status);
CREATE INDEX attempts_candidate_idx ON attempts (candidate_id, test_id);
CREATE INDEX attempts_expiry_idx ON attempts (expires_at)
    WHERE status = 'in_progress';

CREATE TABLE attempt_answers (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id          uuid NOT NULL,
    attempt_id          uuid NOT NULL,
    test_question_id    uuid NOT NULL,
    answer              jsonb,
    is_correct          boolean,
    points_earned       numeric(6, 2) NOT NULL DEFAULT 0
                            CHECK (points_earned >= 0),
    needs_manual_review boolean NOT NULL DEFAULT false,
    reviewed_by         uuid,
    reviewed_at         timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT attempt_answers_attempt_question_key
        UNIQUE (attempt_id, test_question_id),
    CONSTRAINT attempt_answers_attempt_fkey
        FOREIGN KEY (company_id, attempt_id)
        REFERENCES attempts (company_id, id),
    CONSTRAINT attempt_answers_question_fkey
        FOREIGN KEY (company_id, test_question_id)
        REFERENCES test_questions (company_id, id),
    CONSTRAINT attempt_answers_reviewer_fkey
        FOREIGN KEY (company_id, reviewed_by)
        REFERENCES staff_users (company_id, id),
    CONSTRAINT attempt_answers_review_check CHECK (
        (reviewed_by IS NULL) = (reviewed_at IS NULL)
    ),
    CONSTRAINT attempt_answers_essay_check CHECK (
        NOT needs_manual_review OR is_correct IS NULL
    )
);

CREATE INDEX attempt_answers_review_idx ON attempt_answers (created_at)
    WHERE needs_manual_review AND reviewed_at IS NULL;

-- 7. Pipeline, outbox, audit ------------------------------------------------

CREATE TABLE pipeline_events (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id   uuid NOT NULL,
    candidate_id uuid NOT NULL,
    from_stage   pipeline_stage,
    to_stage     pipeline_stage NOT NULL,
    note         text,
    created_by   uuid NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pipeline_events_candidate_fkey
        FOREIGN KEY (company_id, candidate_id)
        REFERENCES candidates (company_id, id),
    CONSTRAINT pipeline_events_created_by_fkey
        FOREIGN KEY (company_id, created_by)
        REFERENCES staff_users (company_id, id),
    CONSTRAINT pipeline_events_note_check CHECK (
        to_stage NOT IN ('accepted', 'rejected')
        OR length(trim(coalesce(note, ''))) > 0
    ),
    CONSTRAINT pipeline_events_progress_check CHECK (
        from_stage IS NULL OR from_stage <> to_stage
    )
);

CREATE INDEX pipeline_events_candidate_idx
    ON pipeline_events (candidate_id, created_at);

CREATE TABLE email_log (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      uuid REFERENCES companies (id),
    to_email        text NOT NULL,
    template        text NOT NULL,
    status          email_status NOT NULL DEFAULT 'queued',
    attempt_count   smallint NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    last_error      text,
    payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
    sent_at         timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT email_log_payload_check CHECK (
        jsonb_typeof(payload) = 'object'
    )
);

CREATE INDEX email_log_queue_idx ON email_log (next_attempt_at)
    WHERE status = 'queued';
CREATE INDEX email_log_company_id_idx ON email_log (company_id, created_at);

CREATE TABLE audit_log (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id  uuid REFERENCES companies (id),
    actor_type  audit_actor_type NOT NULL DEFAULT 'staff',
    actor_id    uuid,
    action      text NOT NULL,
    entity      text NOT NULL,
    entity_id   uuid,
    meta        jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT audit_log_actor_check CHECK (
        (actor_type = 'staff'
            AND company_id IS NOT NULL AND actor_id IS NOT NULL)
        OR actor_type = 'operator'
    ),
    CONSTRAINT audit_log_actor_fkey FOREIGN KEY (company_id, actor_id)
        REFERENCES staff_users (company_id, id),
    CONSTRAINT audit_log_meta_check CHECK (jsonb_typeof(meta) = 'object')
);

CREATE INDEX audit_log_company_id_idx ON audit_log (company_id, created_at);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id);

-- 8. updated_at maintenance -------------------------------------------------

CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
    FOR t IN
        SELECT c.table_name
        FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.column_name = 'updated_at'
    LOOP
        EXECUTE format(
            'CREATE TRIGGER %I BEFORE UPDATE ON %I '
            || 'FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
            t || '_set_updated_at', t);
    END LOOP;
END
$$;

-- 9. Optional: trigram search index -----------------------------------------
-- Text search runs ILIKE over both titles. With fewer than 200 bank
-- questions this is fast enough without any index. Enable the two
-- statements below (they need the pg_trgm extension, offered by the
-- managed PostgreSQL providers) once the bank grows into thousands.

-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CREATE INDEX bank_questions_title_trgm_idx
--     ON bank_questions USING gin (
--         (coalesce(title_ar, '') || ' ' || coalesce(title_en, ''))
--         gin_trgm_ops);

