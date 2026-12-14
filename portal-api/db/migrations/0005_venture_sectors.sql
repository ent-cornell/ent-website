-- Ventures for the public Student Ventures page. One category becomes up to three sectors from
-- a shorter list (VENTURE_SECTORS in lib/schema.js), most important first; status says whether
-- a venture is active, acquired or closed; and show_on_site lists it on entcornell.com through
-- GET /public/ventures.
alter table ventures
  add column sectors text[] not null default '{}',
  add column status text,
  add column show_on_site boolean not null default false;

-- Each old category becomes the sector closest to it, or none (Tech, Other): a member picks the
-- sectors that fit. Moving a value is no edit of the venture, so ventures_touch is off
-- meanwhile: versions and updatedAt stay as they were. An import of an older file translates
-- category the same way (lib/validate.js).
alter table ventures disable trigger ventures_touch;

update ventures
set sectors = array[sector]
from (values
  ('AI', 'AI'),
  ('Fintech', 'Fintech'),
  ('Health', 'Healthcare'),
  ('Hardware', 'Deeptech'),
  ('Education', 'Education'),
  ('Marketplace', 'Marketplaces'),
  ('Social Impact', 'Social impact'),
  ('Climate & Energy', 'Climate'),
  ('Media & Creative', 'Media'),
  ('Fashion', 'Consumer goods'),
  ('Food & Beverage', 'Consumer goods'),
  ('Retail', 'Consumer goods'),
  ('Consumer', 'Consumer apps'),
  ('Travel', 'Consumer apps'),
  ('Services', 'B2B')
) as map (category, sector)
where ventures.category = map.category;

alter table ventures enable trigger ventures_touch;

alter table ventures drop column category;
