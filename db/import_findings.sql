-- Imports the findings JSON (api/seed_data.json) into the schema.
-- Run by the one-shot "seed" service in ../compose.yaml on every `docker compose up`:
--   psql -v ON_ERROR_STOP=1 -v json_path=/seed/seed_data.json -f import_findings.sql
-- Idempotent: rows that already exist (by case code, entity type+name,
-- finding code, finding+template) are left alone, so re-runs only add new data.
--
-- The JSON is messy on purpose. Rules applied:
-- - Entity type is inferred from the value's shape (IP, wallet, email, domain,
--   handle); the declared "type" is only used when the value has no recognizable
--   shape. On rows with a clean declared type, the two always agree; the rows
--   with odd types ("ipv4", "url", "IP", "ALIAS", ...) all carry values of another type.
-- - Entity names are trimmed; emails, domains and wallets are lowercased
--   (case-insensitive identifiers), so case/whitespace variants become one entity.
-- - Case codes are trimmed and uppercased (" c-117" -> "C-117").
-- - observedAt may be ISO 8601 or epoch milliseconds.
-- - Notes are stored as structured notes (see docs/data_model_patterns.md):
--   a note must equal a template text (en or et, with {entity} filled in with
--   the entity name). Anything else (markup, scripts, prompt injection) is
--   not stored and is listed in the report. Missing/null notes = no notes.
-- - Rows that can't be stored faithfully are rejected and listed in the report:
--   no single case (null or a list of cases), blank source URL, unparseable
--   observedAt, blank entity, or a finding id already used by an earlier row.
-- - Source URLs are kept as found (evidence), only trimmed; the UI only links http(s).

\set ON_ERROR_STOP on
\if :{?json_path}
\else
  \set json_path /seed/seed_data.json
\endif
\set findings_json `cat :json_path`

BEGIN;

CREATE TEMP TABLE raw_finding ON COMMIT DROP AS
SELECT ord, rec
  FROM jsonb_array_elements((:'findings_json')::jsonb -> 'findings') WITH ORDINALITY AS t (rec, ord);

-- 1. Normalize every field; NULL = unusable
CREATE TEMP TABLE staged ON COMMIT DROP AS
WITH parsed AS (
    SELECT ord,
           NULLIF(btrim(rec ->> 'id'), '') AS finding_code,
           CASE WHEN jsonb_typeof(rec -> 'caseId') = 'string' AND btrim(rec ->> 'caseId') ~* '^C-\d+$'
                THEN upper(btrim(rec ->> 'caseId')) END AS case_code,
           rec -> 'caseId' AS case_raw,
           NULLIF(btrim(rec ->> 'entity'), '') AS entity_value,
           lower(btrim(rec ->> 'type')) AS declared_type,
           NULLIF(btrim(rec ->> 'sourceUrl'), '') AS source_url,
           CASE
               WHEN jsonb_typeof(rec -> 'observedAt') = 'number'
                   THEN to_timestamp((rec ->> 'observedAt')::numeric / 1000)
               WHEN rec ->> 'observedAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$'
                   THEN (rec ->> 'observedAt')::timestamptz
           END AS observed_at,
           CASE WHEN jsonb_typeof(rec -> 'notes') = 'string' THEN NULLIF(btrim(rec ->> 'notes'), '') END AS note
      FROM raw_finding
),
typed AS (
    SELECT p.*,
           CASE
               WHEN entity_value ~ '^\d{1,3}(\.\d{1,3}){3}$'                 THEN 'ip'
               WHEN entity_value ~* '^0x[0-9a-f]{40}$'                      THEN 'wallet'
               WHEN entity_value ~ '^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$'        THEN 'email'
               WHEN entity_value ~* '^([a-z0-9-]+\.)+[a-z]{2,}$'            THEN 'domain'
               WHEN entity_value ~ '^@?[A-Za-z0-9_]+$' AND entity_value ~ '[_0-9]' THEN 'handle'
               WHEN declared_type IN (SELECT entity_type_name FROM entity_type) THEN declared_type
               ELSE 'alias'
           END AS entity_type_name
      FROM parsed p
)
SELECT t.*,
       CASE WHEN entity_type_name IN ('email', 'domain', 'wallet') THEN lower(entity_value) ELSE entity_value END AS entity_name,
       CASE
           WHEN finding_code IS NULL THEN 'missing finding id'
           WHEN row_number() OVER (PARTITION BY finding_code ORDER BY ord) > 1 THEN 'duplicate finding id (an earlier row was kept)'
           WHEN case_code IS NULL THEN 'no single case: caseId = ' || coalesce(case_raw::text, 'missing')
           WHEN entity_value IS NULL THEN 'blank entity'
           WHEN source_url IS NULL THEN 'blank source URL'
           WHEN observed_at IS NULL THEN 'unparseable observedAt'
       END AS reject_reason
  FROM typed t;

CREATE TEMP TABLE accepted ON COMMIT DROP AS
SELECT * FROM staged WHERE reject_reason IS NULL;

-- 2. Cases, entities (with their seen window), findings
INSERT INTO investigation_case (case_code)
SELECT DISTINCT case_code FROM accepted
ON CONFLICT (case_code) DO NOTHING;

INSERT INTO entity (entity_type_id, entity_name, first_seen_at, last_seen_at)
SELECT et.entity_type_id, a.entity_name, min(a.observed_at), max(a.observed_at)
  FROM accepted a
  JOIN entity_type et ON et.entity_type_name = a.entity_type_name
 GROUP BY et.entity_type_id, a.entity_name
ON CONFLICT (entity_type_id, entity_name) DO UPDATE
   SET first_seen_at = LEAST(entity.first_seen_at, EXCLUDED.first_seen_at),
       last_seen_at  = GREATEST(entity.last_seen_at, EXCLUDED.last_seen_at)
 WHERE entity.first_seen_at IS DISTINCT FROM LEAST(entity.first_seen_at, EXCLUDED.first_seen_at)
    OR entity.last_seen_at IS DISTINCT FROM GREATEST(entity.last_seen_at, EXCLUDED.last_seen_at);

INSERT INTO finding (finding_code, case_id, entity_id, source_url, observed_at)
SELECT a.finding_code, c.case_id, e.entity_id, a.source_url, a.observed_at
  FROM accepted a
  JOIN investigation_case c ON c.case_code = a.case_code
  JOIN entity_type et       ON et.entity_type_name = a.entity_type_name
  JOIN entity e             ON e.entity_type_id = et.entity_type_id AND e.entity_name = a.entity_name
 ORDER BY a.ord
ON CONFLICT (finding_code) DO NOTHING;

-- 3. Notes: match the text against every template text in every locale
CREATE TEMP TABLE note_match ON COMMIT DROP AS
SELECT a.finding_code, a.entity_type_name, nt.note_template_id, nt.note_key, ntt.locale_code
  FROM accepted a
  JOIN note_template_text ntt ON replace(ntt.template_text, '{entity}', a.entity_value) = a.note
  JOIN note_template nt       ON nt.note_template_id = ntt.note_template_id;

-- Inserting a low_confidence note sets the finding's reliability to 'low' (trigger)
INSERT INTO finding_note (finding_id, note_template_id)
SELECT f.finding_id, m.note_template_id
  FROM note_match m
  JOIN finding f ON f.finding_code = m.finding_code
ON CONFLICT (finding_id, note_template_id) DO NOTHING;

-- Parameter values implied by the matched text (docs/data_model_patterns.md).
-- value_code NULL = the finding's entity type; locale NULL = any locale.
INSERT INTO finding_note_parameter (finding_note_id, note_template_id, note_parameter_id, note_parameter_value_id)
SELECT fn.finding_note_id, fn.note_template_id, np.note_parameter_id, npv.note_parameter_value_id
  FROM note_match m
  JOIN (VALUES
         ('low_confidence',             'en', 'source_count', 'single'),  -- only the en text says "single source"
         ('registered_before_incident', NULL, 'lead_time',    '3 days'),
         ('beaconing',                  NULL, 'interval',     '300s'),
         ('leaked_chat_mention',        NULL, 'count',        'twice'),
         ('phishing_kit_config',        NULL, 'entity',       NULL),
         ('c2_range',                   NULL, 'entity',       NULL)
       ) AS implied (note_key, locale_code, parameter_key, value_code)
    ON implied.note_key = m.note_key AND (implied.locale_code IS NULL OR implied.locale_code = m.locale_code)
  JOIN finding f                ON f.finding_code = m.finding_code
  JOIN finding_note fn          ON fn.finding_id = f.finding_id AND fn.note_template_id = m.note_template_id
  JOIN note_parameter np        ON np.parameter_key = implied.parameter_key
  JOIN note_parameter_value npv ON npv.note_parameter_id = np.note_parameter_id
                               AND npv.value_code = coalesce(implied.value_code, m.entity_type_name)
ON CONFLICT (finding_note_id, note_parameter_id) DO NOTHING;

-- 4. Report (shown in `docker compose logs seed`)
\echo
\echo 'Rows not imported:'
SELECT ord AS "row", coalesce(finding_code, '?') AS finding, reject_reason AS reason
  FROM staged WHERE reject_reason IS NOT NULL ORDER BY ord;

\echo 'Notes not stored (no matching note template):'
SELECT a.finding_code AS finding, length(a.note) AS chars
  FROM accepted a
 WHERE a.note IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM note_match m WHERE m.finding_code = a.finding_code)
 ORDER BY a.ord;

\echo 'Entity types inferred from the value instead of the declared type:'
SELECT finding_code AS finding, declared_type AS declared, entity_type_name AS stored
  FROM accepted
 WHERE declared_type IS DISTINCT FROM entity_type_name
 ORDER BY ord;

SELECT (SELECT count(*) FROM raw_finding)        AS json_rows,
       (SELECT count(*) FROM accepted)           AS importable,
       (SELECT count(*) FROM finding)            AS findings_in_db,
       (SELECT count(*) FROM entity)             AS entities_in_db,
       (SELECT count(*) FROM investigation_case) AS cases_in_db,
       (SELECT count(*) FROM finding_note)       AS notes_in_db;

COMMIT;
