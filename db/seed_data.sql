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

-- Seed data: locale
INSERT INTO locale (locale_code, locale_name)
VALUES
    ('en', 'English'),
    ('et', 'Estonian')
ON CONFLICT (locale_code) DO NOTHING;

-- Seed data: note_template
INSERT INTO note_template (note_key)
VALUES
    ('low_confidence'),
    ('registered_before_incident'),
    ('beaconing'),
    ('phishing_kit_config'),
    ('c2_range'),
    ('leaked_chat_mention'),
    ('reused_password_hash'),
    ('same_paste'),
    ('phishing_campaign_flag'),
    ('same_ip_message'),
    ('encrypted_file_on_server'),
    ('night_logins')
ON CONFLICT (note_key) DO NOTHING;

-- Seed data: note_template_text
INSERT INTO note_template_text (note_template_id, locale_code, template_text)
SELECT nt.note_template_id, v.locale_code, v.template_text
  FROM (VALUES
    ('low_confidence',             'en', 'Low confidence, single source.'),
    ('low_confidence',             'et', 'Allikas on ebakindel, vajab kontrolli.'),
    ('registered_before_incident', 'en', 'Registered three days before the incident.'),
    ('registered_before_incident', 'et', 'Domeen registreeriti kolm päeva enne rünnakut.'),
    ('beaconing',                  'en', 'Observed beaconing every 300s.'),
    ('beaconing',                  'et', 'Täheldati majakasignaali iga 300 s järel.'),
    ('phishing_kit_config',        'en', 'Seen in phishing kit config for {entity}.'),
    ('phishing_kit_config',        'et', 'Leitud õngitsuskomplekti seadistusest: {entity}.'),
    ('c2_range',                   'en', '{entity} resolved to known C2 range.'),
    ('c2_range',                   'et', '{entity} lahendus teadaolevasse C2-vahemikku.'),
    ('leaked_chat_mention',        'en', 'Mentioned twice in leaked chat export.'),
    ('leaked_chat_mention',        'et', 'Mainitud kaks korda lekkinud vestluse ekspordis.'),
    ('reused_password_hash',       'en', 'Linked to reused password hash.'),
    ('reused_password_hash',       'et', 'Seotud korduvkasutatud parooliräsiga.'),
    ('same_paste',                 'en', 'Appears in the same paste as another case entity.'),
    ('same_paste',                 'et', 'Esineb samas kleebises teise juhtumi olemiga.'),
    ('phishing_campaign_flag',     'en', 'User was flagged in a phishing campaign.'),
    ('phishing_campaign_flag',     'et', 'Kasutaja märgiti õngitsuskampaanias.'),
    ('same_ip_message',            'en', 'The message was sent from one and the same IP address.'),
    ('same_ip_message',            'et', 'Sõnum saadeti ühelt ja samalt IP-aadressilt.'),
    ('encrypted_file_on_server',   'en', 'An encrypted file was found on the server.'),
    ('encrypted_file_on_server',   'et', 'Šifreeritud fail leiti serverist.'),
    ('night_logins',               'en', 'The log showed repeated logins at night.'),
    ('night_logins',               'et', 'Žurnaal näitas korduvaid sisselogimisi öösel.')
  ) AS v (note_key, locale_code, template_text)
  JOIN note_template nt ON nt.note_key = v.note_key
ON CONFLICT (note_template_id, locale_code) DO NOTHING;

-- Seed data: note_parameter
INSERT INTO note_parameter (parameter_key)
VALUES
    ('entity'),
    ('interval'),
    ('lead_time'),
    ('count'),
    ('source_count')
ON CONFLICT (parameter_key) DO NOTHING;

-- Seed data: note_parameter_value (entity values link to entity_type)
INSERT INTO note_parameter_value (note_parameter_id, value_code, entity_type_id)
SELECT np.note_parameter_id, et.entity_type_name, et.entity_type_id
  FROM note_parameter np
 CROSS JOIN entity_type et
 WHERE np.parameter_key = 'entity'
ON CONFLICT (note_parameter_id, value_code) DO NOTHING;

INSERT INTO note_parameter_value (note_parameter_id, value_code)
SELECT np.note_parameter_id, v.value_code
  FROM (VALUES
    ('interval',     '300s'),
    ('lead_time',    '3 days'),
    ('count',        'twice'),
    ('source_count', 'single')
  ) AS v (parameter_key, value_code)
  JOIN note_parameter np ON np.parameter_key = v.parameter_key
ON CONFLICT (note_parameter_id, value_code) DO NOTHING;

-- Seed data: note_template_parameter
-- source_count is optional: either 'single' or absent ("none")
INSERT INTO note_template_parameter (note_template_id, note_parameter_id, is_required)
SELECT nt.note_template_id, np.note_parameter_id, v.is_required
  FROM (VALUES
    ('low_confidence',             'source_count', false),
    ('registered_before_incident', 'lead_time',    true),
    ('beaconing',                  'interval',     true),
    ('phishing_kit_config',        'entity',       true),
    ('c2_range',                   'entity',       true),
    ('leaked_chat_mention',        'count',        true)
  ) AS v (note_key, parameter_key, is_required)
  JOIN note_template  nt ON nt.note_key = v.note_key
  JOIN note_parameter np ON np.parameter_key = v.parameter_key
ON CONFLICT (note_template_id, note_parameter_id) DO NOTHING;
