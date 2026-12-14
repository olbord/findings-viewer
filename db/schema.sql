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
    reliability_type_id smallint NOT NULL,
    source_url          varchar(2048) NOT NULL,
    observed_at         timestamptz NOT NULL,
    notes               text,
    created_at          timestamptz NOT NULL DEFAULT now(),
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

-- Seed data: entity_type
INSERT INTO entity_type (entity_type_name)
VALUES
    ('ip'),
    ('alias'),
    ('wallet'),
    ('domain'),
    ('handle'),
    ('email')
ON CONFLICT (entity_type_name) DO NOTHING;

-- Seed data: reliability_type
INSERT INTO reliability_type (reliability_code, reliability_name, sort_order, description)
VALUES
    ('unverified', 'Unverified / Cannot be judged', 0, 'Reliability has not yet been verified or cannot be judged from current evidence.'),
    ('low',        'Low reliability',               1, 'Single or questionable source; requires corroboration before acting.'),
    ('medium',     'Medium reliability',            2, 'Reasonably credible source with partial or indirect corroboration.'),
    ('high',       'High reliability',              3, 'Trusted source or verified observation corroborated across reliable records.')
ON CONFLICT (reliability_code) DO NOTHING;
