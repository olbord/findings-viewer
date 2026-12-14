-- 1. Lookup table for indicator/entity categories
CREATE TABLE entity_type (
    entity_type_id   smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_type_name varchar(32) NOT NULL,
    CONSTRAINT uq_entity_type_name UNIQUE (entity_type_name)
);

-- 2. Normalized observed indicators/entities
CREATE TABLE entity (
    entity_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_type_id smallint NOT NULL,
    entity_name    varchar(255) NOT NULL,
    first_seen_at  timestamptz,
    last_seen_at   timestamptz,
    CONSTRAINT fk_entity_entity_type
        FOREIGN KEY (entity_type_id)
        REFERENCES entity_type (entity_type_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT uq_entity_type_and_name UNIQUE (entity_type_id, entity_name),
    CONSTRAINT chk_entity_seen_window
        CHECK (first_seen_at IS NULL OR last_seen_at IS NULL OR last_seen_at >= first_seen_at)
);

CREATE INDEX idx_entity_name ON entity (entity_name);

-- 3. Investigation cases
CREATE TABLE investigation_case (
    case_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_code  varchar(32) NOT NULL,
    title      varchar(255),
    status     varchar(32) NOT NULL DEFAULT 'open',
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_investigation_case_code UNIQUE (case_code),
    CONSTRAINT chk_investigation_case_status
        CHECK (status IN ('open', 'in_review', 'closed', 'archived'))
);

-- 4. Classifier/lookup table for finding reliability
CREATE TABLE reliability_type (
    reliability_type_id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reliability_code    varchar(16) NOT NULL,
    reliability_name    varchar(64) NOT NULL,
    sort_order          smallint NOT NULL DEFAULT 0,
    description         text,
    CONSTRAINT uq_reliability_type_code UNIQUE (reliability_code),
    CONSTRAINT uq_reliability_type_sort_order UNIQUE (sort_order)
);

-- 5. Observations linking a case, an entity, and a reliability rating
CREATE TABLE finding (
    finding_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    finding_code        varchar(32) NOT NULL,
    case_id             bigint NOT NULL,
    entity_id           bigint NOT NULL,
    -- NULL = not set; set to 'low' by trg_finding_note_low_confidence
    reliability_type_id smallint,
    source_url          varchar(2048) NOT NULL,
    observed_at         timestamptz NOT NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_finding_code UNIQUE (finding_code),
    CONSTRAINT fk_finding_case
        FOREIGN KEY (case_id)
        REFERENCES investigation_case (case_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_finding_entity
        FOREIGN KEY (entity_id)
        REFERENCES entity (entity_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_finding_reliability_type
        FOREIGN KEY (reliability_type_id)
        REFERENCES reliability_type (reliability_type_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT chk_finding_source_url_not_blank
        CHECK (btrim(source_url) <> '')
);

CREATE INDEX idx_finding_case_id ON finding (case_id);
CREATE INDEX idx_finding_entity_id ON finding (entity_id);
CREATE INDEX idx_finding_reliability_type_id ON finding (reliability_type_id);
CREATE INDEX idx_finding_observed_at ON finding (observed_at);

-- ---------------------------------------------------------------------------
-- Structured notes (see docs/data_model_patterns.md)
-- Free-text notes are replaced by a closed set of note templates with
-- enumerated parameter values, so only known keys/values can be stored.
-- ---------------------------------------------------------------------------

-- 6. Locales that note template texts are available in
CREATE TABLE locale (
    locale_code varchar(8) PRIMARY KEY,
    locale_name varchar(64) NOT NULL,
    CONSTRAINT chk_locale_code_format
        CHECK (locale_code ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$')
);

-- 7. Note templates, identified by a stable programmatic key
CREATE TABLE note_template (
    note_template_id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    note_key         varchar(64) NOT NULL,
    CONSTRAINT uq_note_template_key UNIQUE (note_key),
    CONSTRAINT chk_note_template_key_format
        CHECK (note_key ~ '^[a-z][a-z0-9_]*$')
);

-- 8. Localized text of a note template; may contain {parameter_key} placeholders
CREATE TABLE note_template_text (
    note_template_id smallint NOT NULL,
    locale_code      varchar(8) NOT NULL,
    template_text    varchar(512) NOT NULL,
    CONSTRAINT pk_note_template_text PRIMARY KEY (note_template_id, locale_code),
    CONSTRAINT fk_note_template_text_template
        FOREIGN KEY (note_template_id)
        REFERENCES note_template (note_template_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_note_template_text_locale
        FOREIGN KEY (locale_code)
        REFERENCES locale (locale_code)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT chk_note_template_text_not_blank
        CHECK (btrim(template_text) <> '')
);

-- 9. Parameters a note template can take
CREATE TABLE note_parameter (
    note_parameter_id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    parameter_key     varchar(32) NOT NULL,
    CONSTRAINT uq_note_parameter_key UNIQUE (parameter_key),
    CONSTRAINT chk_note_parameter_key_format
        CHECK (parameter_key ~ '^[a-z][a-z0-9_]*$')
);

-- 10. Allowed values per parameter; entity parameter values link to entity_type
CREATE TABLE note_parameter_value (
    note_parameter_value_id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    note_parameter_id       smallint NOT NULL,
    value_code              varchar(32) NOT NULL,
    entity_type_id          smallint,
    CONSTRAINT fk_note_parameter_value_parameter
        FOREIGN KEY (note_parameter_id)
        REFERENCES note_parameter (note_parameter_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_note_parameter_value_entity_type
        FOREIGN KEY (entity_type_id)
        REFERENCES entity_type (entity_type_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT uq_note_parameter_value_code UNIQUE (note_parameter_id, value_code),
    -- Target of the composite FK from finding_note_parameter
    CONSTRAINT uq_note_parameter_value_pair UNIQUE (note_parameter_id, note_parameter_value_id),
    CONSTRAINT chk_note_parameter_value_not_blank
        CHECK (btrim(value_code) <> '')
);

-- 11. Which parameters each template declares
CREATE TABLE note_template_parameter (
    note_template_id  smallint NOT NULL,
    note_parameter_id smallint NOT NULL,
    is_required       boolean NOT NULL DEFAULT true,
    CONSTRAINT pk_note_template_parameter PRIMARY KEY (note_template_id, note_parameter_id),
    CONSTRAINT fk_note_template_parameter_template
        FOREIGN KEY (note_template_id)
        REFERENCES note_template (note_template_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_note_template_parameter_parameter
        FOREIGN KEY (note_parameter_id)
        REFERENCES note_parameter (note_parameter_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

-- 12. Notes attached to a finding; no rows means the finding has no notes
CREATE TABLE finding_note (
    finding_note_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    finding_id       bigint NOT NULL,
    note_template_id smallint NOT NULL,
    CONSTRAINT fk_finding_note_finding
        FOREIGN KEY (finding_id)
        REFERENCES finding (finding_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_finding_note_template
        FOREIGN KEY (note_template_id)
        REFERENCES note_template (note_template_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT uq_finding_note_template UNIQUE (finding_id, note_template_id),
    -- Target of the composite FK from finding_note_parameter
    CONSTRAINT uq_finding_note_pair UNIQUE (finding_note_id, note_template_id)
);

-- 13. Parameter values chosen for a finding note.
-- The composite FKs guarantee that the parameter is declared by the note's
-- template and that the value is an allowed value of that parameter.
-- Presence of required parameters (is_required) is NOT enforced by the schema;
-- the API validates every note on read and flags incomplete ones.
CREATE TABLE finding_note_parameter (
    finding_note_id         bigint NOT NULL,
    note_template_id        smallint NOT NULL,
    note_parameter_id       smallint NOT NULL,
    note_parameter_value_id smallint NOT NULL,
    CONSTRAINT pk_finding_note_parameter PRIMARY KEY (finding_note_id, note_parameter_id),
    CONSTRAINT fk_finding_note_parameter_note
        FOREIGN KEY (finding_note_id, note_template_id)
        REFERENCES finding_note (finding_note_id, note_template_id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_finding_note_parameter_template_parameter
        FOREIGN KEY (note_template_id, note_parameter_id)
        REFERENCES note_template_parameter (note_template_id, note_parameter_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_finding_note_parameter_value
        FOREIGN KEY (note_parameter_id, note_parameter_value_id)
        REFERENCES note_parameter_value (note_parameter_id, note_parameter_value_id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

CREATE INDEX idx_note_parameter_value_entity_type_id ON note_parameter_value (entity_type_id);
CREATE INDEX idx_note_template_parameter_parameter_id ON note_template_parameter (note_parameter_id);
CREATE INDEX idx_finding_note_template_id ON finding_note (note_template_id);
CREATE INDEX idx_finding_note_parameter_value ON finding_note_parameter (note_parameter_id, note_parameter_value_id);

-- ---------------------------------------------------------------------------
-- Reliability derived from notes
-- A low_confidence note ("Allikas on ebakindel") sets the finding's
-- reliability to 'low'. Removing that note (or moving it to another
-- template/finding) resets a 'low' reliability back to NULL (not set).
-- ---------------------------------------------------------------------------
CREATE FUNCTION trg_finding_note_low_confidence() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_low_template_id    smallint;
    v_low_reliability_id smallint;
BEGIN
    SELECT note_template_id INTO v_low_template_id
      FROM note_template WHERE note_key = 'low_confidence';
    SELECT reliability_type_id INTO v_low_reliability_id
      FROM reliability_type WHERE reliability_code = 'low';

    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.note_template_id = v_low_template_id THEN
        UPDATE finding
           SET reliability_type_id = NULL
         WHERE finding_id = OLD.finding_id
           AND reliability_type_id = v_low_reliability_id;
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.note_template_id = v_low_template_id THEN
        IF v_low_reliability_id IS NULL THEN
            RAISE EXCEPTION 'reliability_type ''low'' is missing, cannot apply low_confidence note';
        END IF;
        UPDATE finding
           SET reliability_type_id = v_low_reliability_id
         WHERE finding_id = NEW.finding_id;
    END IF;

    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_finding_note_low_confidence
    AFTER INSERT OR DELETE OR UPDATE OF finding_id, note_template_id ON finding_note
    FOR EACH ROW
    EXECUTE FUNCTION trg_finding_note_low_confidence();
