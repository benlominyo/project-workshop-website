begin;
select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'manager@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'stranger@example.com');
insert into public.managers values ('00000000-0000-0000-0000-0000000000a1');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
insert into public.jobs (plate_number) values ('ABC-1234');
select lives_ok($$ insert into public.parts (name, unit) values ('Engine oil', 'litre') $$, 'a manager adds a part');
select throws_ok($$ insert into public.parts (name) values ('engine OIL') $$, '23505',
  'duplicate key value violates unique constraint "parts_name_key"', 'the same part cannot be listed twice, however it is typed');
select throws_ok($$ insert into public.parts (name, quantity) values ('Free stock', 9) $$, '42501', null, 'R8: stock cannot be set by hand');
select throws_ok($$ update public.parts set quantity = 9 $$, '42501', null, 'R8: stock cannot be changed by hand');

select lives_ok($$ insert into public.stock_moves (id, part_id, change) select '00000000-0000-0000-0000-0000000000b1', id, 5 from public.parts $$, 'a delivery is recorded');
select lives_ok($$ insert into public.stock_moves (id, part_id, job_id, change) select '00000000-0000-0000-0000-0000000000b2', p.id, j.id, -4.5 from public.parts p, public.jobs j $$, 'a part is used on a job');
select is((select quantity from public.parts), 0.50, 'R8: stock follows the log, with decimals');
select throws_ok($$ insert into public.stock_moves (id, part_id, change) select '00000000-0000-0000-0000-0000000000b3', id, -0.51 from public.parts $$, '23514',
  'new row for relation "parts" violates check constraint "enough_stock"', 'R8: stock cannot go below zero');
select throws_ok($$ insert into public.stock_moves (id, part_id, change) select '00000000-0000-0000-0000-0000000000b2', id, -0.1 from public.parts $$, '23505',
  'duplicate key value violates unique constraint "stock_moves_pkey"', 'R8: the same move sent twice counts once');
select throws_ok($$ insert into public.stock_moves (id, part_id, change) select '00000000-0000-0000-0000-0000000000b4', id, 0 from public.parts $$, '23514', null, 'a move of zero is refused');
select throws_ok($$ insert into public.stock_moves (id, part_id, change) select '00000000-0000-0000-0000-0000000000b5', id, 'NaN' from public.parts $$, '23514', null, 'a move that is not a number is refused');
select throws_ok($$ insert into public.stock_moves (id, part_id, change) values ('00000000-0000-0000-0000-0000000000b6', 0, 1) $$, '23503', null, 'an unknown part is refused');
select is((select quantity from public.parts), 0.50, 'refused moves leave the stock alone');
select throws_ok($$ insert into public.stock_moves (id, part_id, change, created_at) select '00000000-0000-0000-0000-0000000000b8', id, 1, '2020-01-01' from public.parts $$, '42501', null, 'R8: the time of a move cannot be made up');
select throws_ok($$ update public.stock_moves set change = 1 $$, '42501', null, 'R8: the log cannot be edited');
select throws_ok($$ delete from public.stock_moves $$, '42501', null, 'R8: the log cannot be deleted');

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select is_empty('select id from public.parts', 'R2: other accounts read no parts');
select is_empty('select id from public.stock_moves', 'R2: other accounts read no stock log');
update public.parts set name = 'Taken over';
select throws_ok($$ insert into public.parts (name) values ('Not allowed') $$, '42501', null, 'R2: other accounts cannot add a part');
select throws_ok($$ insert into public.stock_moves (id, part_id, change) values ('00000000-0000-0000-0000-0000000000b7', 0, 1) $$, '42501', null, 'R2: other accounts cannot record stock');
reset role;
set local role anon;
select throws_ok('select * from public.parts', '42501', null, 'R2: customers cannot read parts');
select throws_ok('select * from public.stock_moves', '42501', null, 'R2: customers cannot read the stock log');
reset role;

select is((select name from public.parts), 'Engine oil', 'R2: other accounts cannot rename a part');

select lives_ok('delete from public.jobs', 'the owner can delete an old job');
select is((select count(*)::int from public.stock_moves), 2, 'R8: the stock log keeps the lines of a deleted job');
update public.stock_moves set change = -4 where change = -4.5;
select is((select quantity from public.parts), 1.00, 'R8: stock follows when the owner corrects a line');
delete from public.stock_moves where change = -4;
select is((select quantity from public.parts), 5.00, 'R8: stock follows when the owner deletes a line');

select * from finish();
rollback;
