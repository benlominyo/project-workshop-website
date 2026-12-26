begin;
select plan(32);

select is_empty(
  $$ select oid::regclass from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity $$,
  'R1: every public table has row-level security');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'manager@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'stranger@example.com');
insert into public.managers values ('00000000-0000-0000-0000-0000000000a1');

-- Manager
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select ok(public.is_manager(), 'a listed account is a manager');
select lives_ok($$ insert into public.workers (name) values ('Test Worker') $$, 'a manager adds a worker');
select throws_ok($$ insert into public.workers (name) values (' ') $$, '23514', null, 'a blank worker name is refused');
select throws_ok($$ insert into public.workers (name) values ('Test Worker') $$, '23505',
  'duplicate key value violates unique constraint "workers_name_key"', 'a worker is listed once');
select lives_ok($$ insert into public.jobs (plate_number, worker_id) select 'ABC-1234', id from public.workers $$, 'a manager adds a job');
select lives_ok($$ insert into public.jobs (plate_number) values ('XYZ-5678') $$, 'a job needs no worker yet');
select matches((select job_card from public.jobs where plate_number = 'ABC-1234'), '^JC-20[0-9]{2}-[0-9]{3,}$', 'the database numbers the job card');
select is((select current_stage::text from public.jobs where plate_number = 'ABC-1234'), 'Intake', 'a new job starts in Intake');
select throws_ok($$ insert into public.jobs (plate_number) values ('abc 1234') $$, '23505',
  'duplicate key value violates unique constraint "one_open_job_per_plate"', 'R6: the same car cannot have two open jobs');
select throws_ok($$ insert into public.jobs (plate_number) values ('--') $$, '23514', null, 'a plate needs a letter or number');
select throws_ok($$ update public.jobs set current_stage = 'Painting' $$, '22P02', null, 'R5: an unknown stage is refused');
select throws_ok($$ insert into public.jobs (plate_number, tracking_code) values ('QRS-3456', '1') $$, '42501', null, 'R3: nobody can choose the tracking code of a new job');
select throws_ok($$ update public.jobs set tracking_code = 'x' $$, '42501', null, 'R3: nobody can change a tracking code');
select throws_ok($$ delete from public.jobs $$, '42501', null, 'jobs cannot be deleted');
select set_config('test.before', (select updated_at::text from public.jobs where plate_number = 'XYZ-5678'), true);
update public.jobs set current_stage = 'Collected' where plate_number = 'XYZ-5678';
select ok((select updated_at > current_setting('test.before')::timestamptz from public.jobs where plate_number = 'XYZ-5678'), 'R7: every change moves updated_at');
select lives_ok($$ insert into public.jobs (plate_number) values ('XYZ 5678') $$, 'a collected car can come back');

-- Signed in, but not a manager
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select is_empty('select * from public.jobs', 'R2: other accounts read no jobs');
select is_empty('select * from public.workers', 'R2: other accounts read no workers');
select throws_ok($$ insert into public.jobs (plate_number) values ('LMN-9012') $$, '42501', null, 'R2: other accounts add no jobs');
select throws_ok($$ insert into public.managers values ('00000000-0000-0000-0000-0000000000a2') $$, '42501', null, 'R2: nobody can make themselves a manager');
select throws_ok($$ insert into public.workers (name) values ('Second Worker') $$, '42501', null, 'R2: other accounts add no workers');
-- No filter on purpose: a filter would also apply the read rule and hide a gap.
update public.jobs set current_status = 'Changed';
update public.workers set active = false;
reset role;
select is_empty($$ select id from public.jobs where current_status = 'Changed' $$, 'R2: other accounts change no jobs');
select is_empty($$ select id from public.workers where not active $$, 'R2: other accounts change no workers');

-- Job card numbers past 999
select setval('public.job_card_number', 1000);
insert into public.jobs (plate_number) values ('LMN-9012');
select matches((select job_card from public.jobs where plate_number = 'LMN-9012'), '-1001$', 'job card 1001 is not cut short');
select matches((select tracking_code from public.jobs where plate_number = 'LMN-9012'), '^[0-9a-f]{12}$', 'R3: tracking codes are 12 random characters');
update public.jobs set tracking_code = 'a1b2c3d4e5f6' where plate_number = 'ABC-1234';
update public.jobs set tracking_code = 'b1b2c3d4e5f6' where plate_number = 'XYZ-5678';

-- Customer
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok('select * from public.jobs', '42501', null, 'R3: customers cannot read the jobs table');
select results_eq(
  $$ select job_card like 'JC-%', plate_number, current_status, current_stage::text, assigned_worker from public.track_job(' A1B2-c3d4-e5f6 ') $$,
  $$ values (true, 'ABC-1234', 'Vehicle received', 'Intake', 'Test Worker') $$,
  'R3: a code returns its own car, however it is typed');
select results_eq(
  $$ select plate_number, current_stage::text, assigned_worker from public.track_job('b1b2c3d4e5f6') $$,
  $$ values ('XYZ-5678', 'Collected', null::text) $$,
  'a code still works after collection, and with no worker');
select is_empty($$ select * from public.track_job('ABC-1234') $$, 'R3: a plate is not a key');
select is_empty($$ select * from public.track_job('') $$, 'R3: an empty code finds nothing');
select throws_ok('select public.is_manager()', '42501', null, 'customers cannot ask about managers');
reset role;

select * from finish();
rollback;
