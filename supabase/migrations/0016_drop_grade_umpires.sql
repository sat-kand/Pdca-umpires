-- The per-grade umpire count (None, 1 or 2) and the "juniors need umpires" switch are gone: every grade shows on
-- Allocate and the officer ticks the grades that need umpires in Select grades. Remove the settings they left on
-- each association. Safe to run at any time, and more than once; the app no longer reads either key.
update associations
set config = config - 'gradeUmpires' - 'juniorsUmpired'
where config ? 'gradeUmpires' or config ? 'juniorsUmpired';
