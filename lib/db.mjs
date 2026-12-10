// The database: the showings the service has listed, the last seat map of each,
// the watches, and the notices for Kilo.
import { DatabaseSync } from "node:sqlite"

const SCHEMA = `
create table if not exists showings (
  id text primary key,          -- bw:..., vs:..., at:...
  json text not null,           -- cinema, film, version, date, time, hall, city, url
  starts_at text not null,      -- ISO time in +08:00
  updated_at text not null
);
create table if not exists maps (
  showing_id text primary key,
  json text not null,           -- rows, free, sold, wheel
  fetched_at text not null
);
create table if not exists watches (
  id integer primary key,
  showing_id text not null unique,
  size integer not null,        -- how many seats side by side
  note text not null default '',
  active integer not null default 1,
  armed integer not null default 1,  -- 1: tell Kilo the next time good seats are free
  failures integer not null default 0,
  last_error text,
  last_result text,             -- the last best block, as text
  last_checked text,
  created_at text not null
);
create table if not exists notices (
  id integer primary key,
  kind text not null,           -- seats, failing or ended
  watch_id integer not null,
  showing_id text not null,
  text text not null,
  at text not null,
  offered_at text,
  acked_at text
);
`

export function openDb(path) {
  const db = new DatabaseSync(path)
  db.exec("pragma journal_mode = wal; pragma busy_timeout = 5000;")
  db.exec(SCHEMA)
  return db
}
