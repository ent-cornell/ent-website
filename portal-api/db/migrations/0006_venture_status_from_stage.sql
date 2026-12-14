-- 0005 added status (active, acquired or closed) to ventures but left it empty, while stage still
-- says acquired or closed for some of them. The public feed shows status and never stage, so
-- such a venture showed no status. It now takes that status, unless someone set one already.
-- Filling it in is no edit of the venture, so ventures_touch is off meanwhile: versions and
-- updatedAt stay as they were. An import of a file from before 0005 does the same
-- (lib/validate.js).
alter table ventures disable trigger ventures_touch;

update ventures set status = stage where status is null and stage in ('acquired', 'closed');

alter table ventures enable trigger ventures_touch;
