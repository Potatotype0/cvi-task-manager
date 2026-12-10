-- 2026-12-10: move EVERY task to the trash (a clean start after testing).
--
-- Run in the Supabase SQL editor on the database you want to clear.
-- Nothing is deleted for good here: every task goes to the Trash page, where it can be
-- restored for 30 days, or deleted forever there with "Empty the trash"
-- (needs 0030_delete_forever.sql run first). Projects, people and accounts are not touched.

-- 1. How many tasks are about to go (look before you run step 2):
select count(*) as tasks_to_trash from public.tasks where deleted_at is null;

-- 2. Move them all to the trash:
update public.tasks
   set deleted_at = now(),
       deleted_by = (select id from public.profiles where role = 'admin' order by created_at limit 1)
 where deleted_at is null;

-- 3. Check: should be 0.
select count(*) as tasks_left from public.tasks where deleted_at is null;
