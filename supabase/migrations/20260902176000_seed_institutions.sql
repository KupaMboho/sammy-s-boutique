-- ---------------------------------------------------------------------------
-- Phase 1.5 — seed the institutions, groups and faculty colours from §3.
--
-- Reference data, not business data: this is the published list of South
-- African universities and the faculty colours printed on the supplier's sheet.
-- It is not seeded *transactional* data, so CLAUDE.md rule 1 is not in play —
-- but nothing here is inferred either. Every row below appears verbatim in the
-- brief.
--
-- Deliberately NOT seeded, and why:
--
--   * Group membership for UKZN, UNIVEN and NMU. The sheet header reads "KZN,
--     UV, NMV" and reading those as UKZN, UNIVEN and NMU is an inference — "UV"
--     could be Vaal, "NMV" could be the old NMMU. Those three are left
--     ungrouped until confirmed (§11.1).
--   * Every price. Blocked on whether the sheet is cost or retail (§11.6) and
--     on VAT treatment (§11.5). Seeding a price that turns out to be a supplier
--     cost would undercharge every customer.
--   * Faculty colours for institutions not listed in §3.7, and regalia specs
--     for institutions not in §3.8. Empty is correct where the data is unknown.
-- ---------------------------------------------------------------------------

insert into public.institution_price_groups (code, name, description) values
  ('GROUP_A',   'Price group A',      'UNISA, UJ, Wits, UP, UFS, NWU — per supplier sheet'),
  ('GROUP_B',   'Price group B',      'TUT, DUT, UL and others — per supplier sheet; three members unconfirmed'),
  ('COLLEGES',  'Colleges',           'Private colleges — belts and sets'),
  ('PRESCHOOL', 'Pre-schools',        'Pre-school gowns, caps and belts, with bulk tiers'),
  ('CHURCH',    'Churches',           'Church gowns; some lines negotiable')
on conflict (code) do nothing;

-- Shared across every branch: store_id NULL.
insert into public.institutions (store_id, name, short_name, type, payment_terms_days, is_active)
values
  (null, 'University of Cape Town',                     'UCT',     'traditional_university',   30, true),
  (null, 'University of the Witwatersrand',             'Wits',    'traditional_university',   30, true),
  (null, 'Stellenbosch University',                     'SU',      'traditional_university',   30, true),
  (null, 'University of Pretoria',                      'UP',      'traditional_university',   30, true),
  (null, 'University of the Free State',                'UFS',     'traditional_university',   30, true),
  (null, 'Rhodes University',                           'RU',      'traditional_university',   30, true),
  (null, 'University of Limpopo',                       'UL',      'traditional_university',   30, true),
  (null, 'University of Fort Hare',                     'UFH',     'traditional_university',   30, true),
  (null, 'North-West University',                       'NWU',     'traditional_university',   30, true),
  (null, 'University of KwaZulu-Natal',                 'UKZN',    'traditional_university',   30, true),
  (null, 'University of the Western Cape',              'UWC',     'traditional_university',   30, true),
  (null, 'Tshwane University of Technology',            'TUT',     'university_of_technology', 30, true),
  (null, 'Cape Peninsula University of Technology',     'CPUT',    'university_of_technology', 30, true),
  (null, 'Durban University of Technology',             'DUT',     'university_of_technology', 30, true),
  (null, 'Vaal University of Technology',               'VUT',     'university_of_technology', 30, true),
  (null, 'Central University of Technology',            'CUT',     'university_of_technology', 30, true),
  (null, 'Mangosuthu University of Technology',         'MUT',     'university_of_technology', 30, true),
  (null, 'University of South Africa',                  'UNISA',   'comprehensive_university', 30, true),
  (null, 'University of Johannesburg',                  'UJ',      'comprehensive_university', 30, true),
  (null, 'Nelson Mandela University',                   'NMU',     'comprehensive_university', 30, true),
  (null, 'Walter Sisulu University',                    'WSU',     'comprehensive_university', 30, true),
  (null, 'University of Venda',                         'UNIVEN',  'comprehensive_university', 30, true),
  (null, 'University of Zululand',                      'UNIZULU', 'comprehensive_university', 30, true),
  (null, 'Sol Plaatje University',                      'SPU',     'comprehensive_university', 30, true),
  (null, 'University of Mpumalanga',                    'UMP',     'comprehensive_university', 30, true),
  (null, 'Sefako Makgatho Health Sciences University',  'SMU',     'comprehensive_university', 30, true),
  (null, 'Vega School (The IIE)',                       null,      'private_college',          30, true),
  (null, 'Boston City Campus and Business College',     null,      'private_college',          30, true),
  (null, 'Damelin',                                     null,      'private_college',          30, true),
  (null, 'Rosebank College',                            null,      'private_college',          30, true),
  (null, 'Greenside Design Center',                     null,      'private_college',          30, true),
  (null, 'AFDA',                                        null,      'private_college',          30, true),
  (null, 'Red & Yellow Creative School of Business',    null,      'private_college',          30, true),
  (null, 'Varsity College (IIE)',                       null,      'private_college',          30, true),
  (null, 'CTI Education Group',                         null,      'private_college',          30, true),
  (null, 'Intec College',                               null,      'private_college',          30, true),
  (null, 'Lyceum College',                              null,      'private_college',          30, true),
  (null, 'MANCOSA',                                     null,      'private_college',          30, true),
  (null, 'Richfield',                                   null,      'private_college',          30, true),
  (null, 'Ekurhuleni College',                          null,      'private_college',          30, true)
on conflict do nothing;

-- Group membership, for the members the sheet names unambiguously.
update public.institutions i set price_group_id = g.id
from public.institution_price_groups g
where g.code = 'GROUP_A' and i.short_name in ('UNISA', 'UJ', 'Wits', 'UP', 'UFS', 'NWU');

update public.institutions i set price_group_id = g.id
from public.institution_price_groups g
where g.code = 'GROUP_B' and i.short_name in ('TUT', 'DUT', 'UL', 'UCT');

update public.institutions i set price_group_id = g.id
from public.institution_price_groups g
where g.code = 'COLLEGES' and i.type = 'private_college';

-- UKZN, UNIVEN and NMU are intentionally left ungrouped pending §11.1.
update public.institutions
set notes = 'Group membership unconfirmed — supplier sheet header reads "KZN"/"UV"/"NMV" (see OQ30).'
where short_name in ('UKZN', 'UNIVEN', 'NMU');

-- ---------------------------------------------------------------------------
-- Faculty colours, §3.7. Colour NAME only — no hex is invented.
-- ---------------------------------------------------------------------------
insert into public.faculties (institution_id, name, colour_name)
select i.id, f.name, f.colour
from public.institutions i
join (values
  ('NWU', 'Theology', 'Purple'), ('NWU', 'Engineering', 'Grey'), ('NWU', 'Commerce', 'Orange'),
  ('NWU', 'Health Science', 'Pink'), ('NWU', 'Natural Science', 'Green'), ('NWU', 'Humanities', 'Yellow'),
  ('NWU', 'Law', 'Red'), ('NWU', 'Education', 'Royal Blue'),

  ('UCT', 'Science', 'Purple'), ('UCT', 'Engineering', 'Green'), ('UCT', 'Commerce', 'Yellow'),
  ('UCT', 'Health Science', 'Red'), ('UCT', 'Law', 'Old Gold'), ('UCT', 'Social Sciences (Humanities)', 'Royal Blue'),

  ('UJ', 'Humanities', 'Adonis Blue (sky blue)'), ('UJ', 'Engineering', 'White'),
  ('UJ', 'Economic & Management Science (EMS)', 'Royal Blue'), ('UJ', 'Health Science', 'Purple'),
  ('UJ', 'Science', 'Old Gold (mustard)'), ('UJ', 'Arts', 'Silver'), ('UJ', 'Law', 'Red'),
  ('UJ', 'Education', 'Honeybird Blue'),

  ('UP', 'Humanities', 'Orange'), ('UP', 'Natural and Agricultural Sciences', 'Green (bottle green)'),
  ('UP', 'Law', 'Scarlet (red)'), ('UP', 'Theology', 'Purple'),
  ('UP', 'Economic and Management Sciences', 'Dark blue'), ('UP', 'Veterinary Science', 'Salmon (pink)'),
  ('UP', 'Education', 'Old gold'), ('UP', 'Health Sciences', 'Peacock blue (sky blue)'),
  ('UP', 'Engineering, Built Environment and Information Technology', 'Turquoise'),

  ('TUT', 'Engineering & the Built Environment', 'Sage Green'),
  ('TUT', 'Management Science', 'Stewart Blue (dark royal blue)'),
  ('TUT', 'Science', 'Adonis Blue (sky blue)'),
  ('TUT', 'Information and Communication Technology', 'Dove Grey'),
  ('TUT', 'Arts', 'Union Jack Red'), ('TUT', 'Humanities', 'Maroon'),
  ('TUT', 'Economic Sciences', 'Buttercup')
) as f(short_name, name, colour) on f.short_name = i.short_name
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Regalia specifications, §3.8. Prose, stored as given.
-- ---------------------------------------------------------------------------
insert into public.institution_regalia_specs (institution_id, academic_level, spec_text, source)
select i.id, s.level, s.spec, 'JME/The Gown Factory sheet, 2026'
from public.institutions i
join (values
  ('UCT', null, 'Degree gown: Oxford black. Mortarboard: black with black binding, black tassel. Degree hood: black body, continuous 20 mm ribbon on top, white lining. Honours hood: black, two continuous 20 mm ribbons, white lining. PhD gown: red Oxford gown, black velvet bonnet. PhD hood: red degree style, black lining.'),
  ('UJ',  null, 'Uses both Oxford and Cambridge gowns (black). Cap with an orange tassel. Diploma hood: black body, V-shaped college colour front. Advanced diploma hood: black body, V-shaped college front with black stripe. Degree hood: simple-shaped black with college-colour Petersham ribbon (UNISA style). Honours hood: degree hood with 1 mm black line on the black body.'),
  ('UP',  null, 'Bachelor''s: black Cambridge gown; flat square black beret, tassel in faculty colour; grey hood with 7,5 cm edging in faculty colour. BDiv/BEd: as bachelor''s, hood with 2 cm edge in base material. Diplomas & certificates: black Cambridge gown; flat square black beret with black tassel; 12 cm wide hood band in cashmere in faculty colours, V-form neck piece with 5 cm grey strip in the centre. Honours: black Cambridge gown; beret tassel in faculty colour; hood as bachelor''s hemmed with a 2 cm band of base material. Master''s: black Cambridge gown; beret tassel in faculty colour; black hood lined in faculty colour with 7,5 cm border in faculty colour. Doctorate: ruby Cambridge gown with 15 cm band in faculty colour on the front panel; ruby Utrecht beret with tassel in faculty colour; maroon Oxford-model hood lined in faculty colour with 7,5 cm border in faculty colour.'),
  ('TUT', null, 'Oxford and Cambridge gowns.'),
  ('Wits', null, 'Oxford gowns only. Bachelors'' and masters'' gowns follow the Oxford MA pattern (black). PhD gown is plain scarlet, London pattern, open sleeves, sleeve button on cord in white. Hood colours follow the British Colour Council Standard Colour Dictionary (1934 and 1951 ed.); black is 220 and is omitted from descriptions. Edging is 6 cm wide, a narrow stripe 2 cm, bordering cord 34 mm diameter. Per-qualification hood specifications are held as separate rows.')
) as s(short_name, level, spec) on s.short_name = i.short_name
on conflict do nothing;
