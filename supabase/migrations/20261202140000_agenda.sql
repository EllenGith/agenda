-- Gedeelde agenda van Mama en Ellen.
-- De tabellen staan in een afgesloten schema. De app kan enkel via de twee
-- functies onderaan lezen en schrijven, en alleen met een geldige sleutel.

create schema prive;
revoke all on schema prive from public;

create table prive.sleutels (
  wie  text primary key check (wie in ('mama', 'ellen')),
  hash bytea not null unique            -- sha256 van de sleutel uit de link
);

-- Een bezet blok. Vakje 0 = 8:00, 1 = 8:30, ... 28 = 22:00 (enkel als einde).
create table prive.blokken (
  wie     text not null check (wie in ('mama', 'ellen')),
  dag     date not null,
  van     smallint not null check (van >= 0),
  tot     smallint not null check (tot <= 28),
  notitie text not null default '' check (length(notitie) <= 300),
  primary key (wie, dag, van),
  check (van < tot)
);
create index on prive.blokken (dag);

alter table prive.sleutels enable row level security;
alter table prive.blokken  enable row level security;

create function prive.wie_is(sleutel text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  select s.wie into r from prive.sleutels s
   where s.hash = sha256(convert_to(sleutel, 'UTF8'));
  if r is null then
    raise exception 'ongeldige sleutel' using errcode = '28000';
  end if;
  return r;
end $$;

create function public.agenda_lees(sleutel text, van_dag date, tot_dag date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ik text := prive.wie_is(sleutel);
begin
  return jsonb_build_object('wie', ik, 'blokken', coalesce((
    select jsonb_agg(jsonb_build_object(
      'wie', b.wie, 'dag', b.dag, 'van', b.van, 'tot', b.tot, 'notitie', b.notitie)
      order by b.dag, b.wie, b.van)
    from prive.blokken b
    where b.dag between van_dag and least(tot_dag, van_dag + 31)), '[]'::jsonb));
end $$;

-- Vervangt alle blokken van één dag, altijd in de eigen kolom:
-- wie je bent volgt uit de sleutel en kan niet meegegeven worden.
create function public.agenda_schrijf(sleutel text, op_dag date, nieuwe jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare ik text := prive.wie_is(sleutel);
begin
  if jsonb_typeof(nieuwe) is distinct from 'array' or jsonb_array_length(nieuwe) > 28 then
    raise exception 'ongeldige blokken' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(ik || op_dag::text));
  delete from prive.blokken b where b.wie = ik and b.dag = op_dag;
  insert into prive.blokken (wie, dag, van, tot, notitie)
    select ik, op_dag, x.van, x.tot, coalesce(x.notitie, '')
    from jsonb_to_recordset(nieuwe) as x(van smallint, tot smallint, notitie text);
  if exists (select 1 from prive.blokken a join prive.blokken b
               on a.wie = b.wie and a.dag = b.dag and a.van < b.van and a.tot > b.van
             where a.wie = ik and a.dag = op_dag) then
    raise exception 'blokken overlappen' using errcode = '22023';
  end if;
end $$;

revoke all on all functions in schema prive from public;
revoke all on function public.agenda_lees(text, date, date)      from public;
revoke all on function public.agenda_schrijf(text, date, jsonb)  from public;
grant execute on function public.agenda_lees(text, date, date)     to anon;
grant execute on function public.agenda_schrijf(text, date, jsonb) to anon;
