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
