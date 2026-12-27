-- 나든기술 게임: 계정, 기록, 랭킹
-- 표는 외부에서 직접 읽을 수 없는 game 스키마에 두고, 아래 public.game_* 함수로만 접근한다.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists game;
revoke all on schema game from public;

-- 아이디(accounts) 하나에 닉네임(players)을 5개까지 둔다. 기록과 진행은 닉네임에 붙는다.
create table game.accounts (
  id         uuid primary key default gen_random_uuid(),
  login_id   text not null unique check (login_id ~ '^[a-z0-9_]{4,20}$'),
  pw_hash    text not null,
  created_at timestamptz not null default now()
);
create table game.players (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid references game.accounts on delete cascade,   -- 비회원은 null. 브라우저마다 한 줄, 이름은 모두 noname
  nickname   text not null check (nickname ~ '^[가-힣A-Za-z0-9_]{2,10}$'),
  created_at timestamptz not null default now(),
  used_at    timestamptz not null default now()
);
create index players_account_idx on game.players (account_id);
create unique index players_nickname_key on game.players (lower(nickname)) where account_id is not null;

create table game.sessions (
  token_hash bytea primary key,
  player_id  uuid not null references game.players on delete cascade,
  expires_at timestamptz not null default now() + interval '180 days'
);
create index sessions_player_idx on game.sessions (player_id);

-- 게임별 단계. a 가 주 기록, b 는 동점일 때 비교(작을수록 좋음)
create table game.boards (
  game   text not null,
  stage  int  not null,
  a_desc boolean not null,
  a_min  bigint not null,
  a_max  bigint not null,
  b_max  int not null,
  primary key (game, stage)
);
insert into game.boards
  select 'drone-survey', s, false, 5, 5000, 86400000 from generate_series(0, 14) s
  union all select 'shoring',        s, true,  0,   1000,    10000 from generate_series(0, 4) s
  union all select 'retaining-wall', s, false, 100, 1000000, 0     from generate_series(0, 4) s
  union all select 'boring',         s, false, 500,  100000, 0     from generate_series(0, 2) s
  union all select 'earthwork',      s, true,  0,   20000,   0     from generate_series(0, 4) s
  union all select 'bridge',         s, false, 100, 10000000, 0    from generate_series(0, 5) s;

create table game.records (
  player_id   uuid not null references game.players on delete cascade,
  game        text not null,
  stage       int  not null,
  a           bigint not null,   -- 기부 점수는 int 범위를 넘을 수 있다
  b           int  not null,
  achieved_at timestamptz not null default now(),
  primary key (player_id, game, stage),
  foreign key (game, stage) references game.boards
);
create index records_board_idx on game.records (game, stage, a, b);

-- 비밀번호 대입과 대량 가입 막기
create table game.attempts (
  key text not null,
  at  timestamptz not null default now()
);
create index attempts_key_idx on game.attempts (key, at);

alter table game.accounts enable row level security;
alter table game.players  enable row level security;
alter table game.sessions enable row level security;
alter table game.boards   enable row level security;
alter table game.records  enable row level security;
alter table game.attempts enable row level security;

create function game.client_ip() returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
                  split_part(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ',', 1), '-')
$$;

create function game.hit(p_key text) returns void language sql volatile set search_path = '' as $$
  delete from game.attempts where at < now() - interval '1 day';
  insert into game.attempts (key) values (p_key);
$$;

create function game.hits(p_key text, p_span interval) returns int language sql stable set search_path = '' as $$
  select count(*)::int from game.attempts where key = p_key and at > now() - p_span
$$;

create function game.ip_key(p_kind text) returns text language sql stable set search_path = '' as $$
  select p_kind || ':' || encode(extensions.digest(game.client_ip(), 'sha256'), 'hex')
$$;

create function game.open_session(p_player uuid) returns text language plpgsql volatile set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from game.sessions where expires_at < now();
  insert into game.sessions (token_hash, player_id) values (extensions.digest(t, 'sha256'), p_player);
  return t;
end $$;

-- 진행 저장, 닉네임, 삭제는 회원만 한다. 기록과 랭킹은 비회원도 되므로 anyone_of 를 쓴다.
create function game.player_of(p_token text) returns uuid language sql stable set search_path = '' as $$
  select s.player_id from game.sessions s join game.players p on p.id = s.player_id
  where s.token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and s.expires_at > now() and p.account_id is not null
$$;
create function game.anyone_of(p_token text) returns uuid language sql stable set search_path = '' as $$
  select player_id from game.sessions
  where token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and expires_at > now()
$$;

-- 결과는 항상 json. 실패는 {"error": "코드"} 로 돌려준다(예외로 던지면 시도 횟수가 되돌려진다).
create function public.game_signup(p_id text, p_pw text, p_nick text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := lower(btrim(p_id)); v_nick text := btrim(p_nick); v_account uuid; v_player uuid; k text := game.ip_key('signup'); c text;
begin
  if v_id is null or v_id !~ '^[a-z0-9_]{4,20}$' then return json_build_object('error', 'bad_id'); end if;
  if p_pw is null or char_length(p_pw) < 4 or octet_length(p_pw) > 72 then return json_build_object('error', 'bad_pw'); end if;
  if v_nick is null or v_nick !~ '^[가-힣A-Za-z0-9_]{2,10}$' then return json_build_object('error', 'bad_nick'); end if;
  if lower(v_nick) = 'noname' then return json_build_object('error', 'nick_taken'); end if;   -- 비회원 이름
  if game.hits(k, interval '1 hour') >= 20 then return json_build_object('error', 'too_many'); end if;
  begin
    insert into game.accounts (login_id, pw_hash) values (v_id, extensions.crypt(p_pw, extensions.gen_salt('bf', 10))) returning id into v_account;
    insert into game.players (account_id, nickname) values (v_account, v_nick) returning id into v_player;
  exception when unique_violation then
    get stacked diagnostics c = constraint_name;
    return json_build_object('error', case when c = 'players_nickname_key' then 'nick_taken' else 'id_taken' end);
  end;
  perform game.hit(k);
  return json_build_object('token', game.open_session(v_player), 'nickname', v_nick, 'nicks', 1);
end $$;

create function public.game_login(p_id text, p_pw text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := lower(btrim(p_id)); v game.accounts; p game.players; k_id text := 'login:' || left(coalesce(v_id, ''), 20); k_ip text := game.ip_key('login');
begin
  if game.hits(k_id, interval '10 minutes') >= 10 or game.hits(k_ip, interval '10 minutes') >= 50 then
    return json_build_object('error', 'too_many');
  end if;
  select * into v from game.accounts where login_id = v_id;
  if v.id is null or octet_length(coalesce(p_pw, '')) > 72 or extensions.crypt(coalesce(p_pw, ''), v.pw_hash) <> v.pw_hash then
    perform game.hit(k_id); perform game.hit(k_ip);
    return json_build_object('error', 'bad_login');
  end if;
  select * into p from game.players where account_id = v.id order by used_at desc, created_at limit 1;
  return json_build_object('token', game.open_session(p.id), 'nickname', p.nickname,
    'nicks', (select count(*) from game.players where account_id = v.id));
end $$;

create function public.game_logout(p_token text) returns void
language sql volatile security definer set search_path = '' as $$
  delete from game.sessions where token_hash = extensions.digest(coalesce(p_token, ''), 'sha256')
$$;

create function game.rank_of(p_player uuid, p_game text, p_stage int) returns int language sql stable set search_path = '' as $$
  select 1 + count(*)::int
  from game.records r join game.boards d on d.game = r.game and d.stage = r.stage
  join game.records m on m.game = r.game and m.stage = r.stage and m.player_id = p_player
  where r.game = p_game and r.stage = p_stage and r.player_id <> p_player
    and (case when d.a_desc then -r.a else r.a end, r.b, r.achieved_at)
      < (case when d.a_desc then -m.a else m.a end, m.b, m.achieved_at)
$$;

create function game.valid_record(p_game text, p_stage int, p_a bigint, p_b int) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from game.boards where game = p_game and stage = p_stage and p_a between a_min and a_max and p_b between 0 and b_max)
$$;
-- 전보다 좋을 때만 바꾼다. 바꿨으면 true
create function game.put_record(p_player uuid, p_game text, p_stage int, p_a bigint, p_b int, p_at timestamptz) returns boolean
language plpgsql volatile set search_path = '' as $$
declare v_desc boolean; v_new boolean := false;
begin
  select a_desc into v_desc from game.boards where game = p_game and stage = p_stage;
  insert into game.records as r (player_id, game, stage, a, b, achieved_at) values (p_player, p_game, p_stage, p_a, p_b, p_at)
  on conflict (player_id, game, stage) do update set a = excluded.a, b = excluded.b, achieved_at = excluded.achieved_at
    where (case when v_desc then -excluded.a else excluded.a end, excluded.b)
        < (case when v_desc then -r.a else r.a end, r.b)
  returning true into v_new;
  return coalesce(v_new, false);
end $$;
create function game.my_record(p_player uuid, p_game text, p_stage int, p_new boolean) returns json language sql stable set search_path = '' as $$
  select json_build_object('is_best', p_new, 'rank', game.rank_of(p_player, p_game, p_stage), 'a', a, 'b', b)
  from game.records where player_id = p_player and game = p_game and stage = p_stage
$$;

create function public.game_submit(p_token text, p_game text, p_stage int, p_a bigint, p_b int) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); v_new boolean;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  if not game.valid_record(p_game, p_stage, p_a, p_b) then return json_build_object('error', 'bad_record'); end if;
  v_new := game.put_record(v_player, p_game, p_stage, p_a, p_b, now());
  return game.my_record(v_player, p_game, p_stage, v_new);
end $$;

create function public.game_ranking(p_game text, p_stage int, p_token text default null) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_player uuid := game.anyone_of(p_token); v_top json; v_me json;
begin
  select coalesce(json_agg(t order by t.rank), '[]') into v_top from (
    select row_number() over (order by case when d.a_desc then -r.a else r.a end, r.b, r.achieved_at) as rank,
           p.nickname, r.a, r.b, coalesce(r.player_id = v_player, false) as me
    from game.records r join game.boards d using (game, stage) join game.players p on p.id = r.player_id
    where r.game = p_game and r.stage = p_stage
    order by 1 limit 50) t;
  select json_build_object('rank', game.rank_of(v_player, p_game, p_stage), 'a', r.a, 'b', r.b) into v_me
    from game.records r where r.player_id = v_player and r.game = p_game and r.stage = p_stage;
  return json_build_object('top', v_top, 'me', v_me);
end $$;

create function public.game_me(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token);
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  return json_build_object(
    'nickname', (select nickname from game.players where id = v_player),
    'records', (select coalesce(json_agg(json_build_object('game', r.game, 'stage', r.stage, 'a', r.a, 'b', r.b,
                  'rank', game.rank_of(v_player, r.game, r.stage)) order by r.game, r.stage), '[]')
                from game.records r where r.player_id = v_player));
end $$;

create function public.game_delete(p_token text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token);
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  delete from game.accounts where id = (select account_id from game.players where id = v_player);
  return json_build_object('ok', true);
end $$;

revoke all on all functions in schema game from public;
revoke all on function public.game_signup(text, text, text), public.game_login(text, text), public.game_logout(text),
  public.game_submit(text, text, int, bigint, int), public.game_ranking(text, int, text), public.game_me(text), public.game_delete(text) from public;
grant execute on function public.game_signup(text, text, text), public.game_login(text, text), public.game_logout(text),
  public.game_submit(text, text, int, bigint, int), public.game_ranking(text, int, text), public.game_me(text), public.game_delete(text) to anon;

-- 플레이 횟수(비회원 포함, 날짜별 합계만 저장)와 인기 게임
create table game.plays (
  game text not null,
  day  date not null default (now() at time zone 'Asia/Seoul')::date,
  n    int  not null default 0,
  primary key (game, day)
);
alter table game.plays enable row level security;

-- 한 곳에서 새로고침으로 부풀리지 못하게 게임마다 시간당 10회까지만 센다.
create function public.game_play(p_game text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare k text;
begin
  if not exists (select 1 from game.boards where game = p_game) then return; end if;
  k := game.ip_key('play:' || p_game);
  if game.hits(k, interval '1 hour') >= 10 then return; end if;
  perform game.hit(k);
  insert into game.plays as p (game, n) values (p_game, 1) on conflict (game, day) do update set n = p.n + 1;
end $$;

-- 최근 30일 플레이 20회 이상인 게임 중 위 2개
create function public.game_popular() returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(game), '[]') from (
    select game from game.plays where day > (now() at time zone 'Asia/Seoul')::date - 30
    group by game having sum(n) >= 20 order by sum(n) desc, game limit 2) t
$$;

revoke all on function public.game_play(text), public.game_popular() from public;
grant execute on function public.game_play(text), public.game_popular() to anon;

-- 광고 보고 온 영주: a = 용광로 레벨(31~35 는 불의 수정 1~5단계), b = 플레이 시간(초)
insert into game.boards values
  ('snow-lord', 0, true,  2,   35,               100000000),
  ('snow-lord', 1, false, 300, 100000000,        0),   -- 엔딩까지 걸린 플레이 시간(초, 짧을수록 좋음)
  ('snow-lord', 2, true,  1,   9007199254740991, 0);   -- 한 게임의 누적 연맹 기부 점수

-- 붕어빵타이쿤: 한 판(1일째부터 게임오버까지)의 매출 합계(원)와 최대 콤보. b = 며칠째
insert into game.boards values
  ('bungeo', 0, true, 1, 10000000000, 100000),
  ('bungeo', 1, true, 1, 1000000,     100000),
  ('bungeo', 3, true, 1, 1000000,     0),   -- 무한 경쟁(2분) 수익
  ('bungeo', 2, true, 1, 50,          0);   -- 어디서 시작했든 가장 높이 깬 단계(1~50). 동점이면 먼저 깬 사람이 위

-- 비닐 타이쿤: 한 판의 누적 매출(만원, b = 며칠째)과 버틴 날
insert into game.boards values
  ('vinyl', 0, true, 1, 100000000, 100000),
  ('vinyl', 1, true, 1, 100000,    0);

-- 젖소 목장 게임: 0~2 는 난이도(쉬움, 보통, 하드코어)별 번 돈(만원, b = 버틴 초), 3~5 는 난이도별 엔딩까지 걸린 시간(초, 짧을수록 좋음)
insert into game.boards
  select 'milk', s, true, 1, 100000000, 100000 from generate_series(0, 2) s
  union all select 'milk', s, false, 60, 100000, 0 from generate_series(3, 5) s;
-- 6~8: 엔딩이 '모든 아이템 5성'으로 바뀐 뒤의 난이도별 엔딩 시간(초). 0~5 는 그전 조건의 기록이라 섞지 않는다
insert into game.boards select 'milk', s, false, 60, 100000, 0 from generate_series(6, 8) s;
-- 9~11: 엔딩에 9칸 목장이 들어간 뒤의 난이도별 엔딩 시간(초). 6~8 은 5성 아이템만으로 엔딩이던 때의 기록
insert into game.boards select 'milk', s, false, 60, 100000, 0 from generate_series(9, 11) s;
-- 12~13: 보통을 빼고 엔딩이 소 9마리, 모든 아이템, 20억 원으로 바뀐 뒤의 쉬움, 하드코어 엔딩 시간(초)
insert into game.boards select 'milk', s, false, 60, 100000, 0 from generate_series(12, 13) s;

-- 이어하기 저장. slot 은 게임 이름, 'best' 는 단계별 최고 등급 모음.
-- tag 는 저장할 때마다 브라우저가 새로 만드는 표시로, 다른 기기의 저장을 모르고 덮어쓰는 것을 막는다.
create table game.saves (
  player_id  uuid not null references game.players on delete cascade,
  slot       text not null check (slot in ('best', 'snow-lord', 'bungeo')),
  data       text not null check (octet_length(data) <= 1500000),
  tag        text not null check (char_length(tag) between 8 and 40),
  updated_at timestamptz not null default now(),
  primary key (player_id, slot)
);
alter table game.saves enable row level security;

create function public.game_load(p_token text, p_slot text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); s game.saves;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  select * into s from game.saves where player_id = v_player and slot = p_slot;
  return json_build_object('tag', s.tag, 'data', s.data);
end $$;

-- p_base 가 지금 저장된 tag 와 다르면 저장하지 않고 conflict 를 돌려준다.
create function public.game_save(p_token text, p_slot text, p_data text, p_tag text, p_base text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); v_tag text;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  if p_slot not in ('best', 'snow-lord', 'bungeo') or p_data is null or octet_length(p_data) > 1500000
     or p_tag is null or char_length(p_tag) not between 8 and 40 then
    return json_build_object('error', 'bad_save');
  end if;
  if p_base is null then
    insert into game.saves (player_id, slot, data, tag) values (v_player, p_slot, p_data, p_tag) on conflict do nothing;
  else
    update game.saves set data = p_data, tag = p_tag, updated_at = now()
      where player_id = v_player and slot = p_slot and tag = p_base;
  end if;
  if found then return json_build_object('ok', true); end if;
  select tag into v_tag from game.saves where player_id = v_player and slot = p_slot;
  return json_build_object('error', 'conflict', 'tag', v_tag);
end $$;

revoke all on function public.game_load(text, text), public.game_save(text, text, text, text, text) from public;
grant execute on function public.game_load(text, text), public.game_save(text, text, text, text, text) to anon;

-- 게임 화면에 띄우는 랭킹: 여러 단계의 위 5명과 내 순위를 한 번에
create function public.game_live(p_game text, p_stages int[], p_token text default null) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_player uuid := game.anyone_of(p_token);
begin
  return (select coalesce(json_agg(json_build_object('stage', d.stage,
      'top', (select coalesce(json_agg(json_build_object('nickname', p.nickname, 'a', t.a, 'me', coalesce(t.player_id = v_player, false)) order by t.n), '[]')
              from (select r.player_id, r.a, row_number() over (order by case when d.a_desc then -r.a else r.a end, r.b, r.achieved_at) n
                    from game.records r where r.game = d.game and r.stage = d.stage order by n limit 5) t
              join game.players p on p.id = t.player_id),
      'me', (select json_build_object('rank', game.rank_of(v_player, d.game, d.stage), 'a', r.a)
             from game.records r where r.player_id = v_player and r.game = d.game and r.stage = d.stage)) order by d.stage), '[]')
    from game.boards d where d.game = p_game and d.stage = any (p_stages));
end $$;
revoke all on function public.game_live(text, int[], text) from public;
grant execute on function public.game_live(text, int[], text) to anon;

-- 내 아이디의 닉네임 목록. 고를 때 알아보게 진행이 있는 두 게임의 기록을 함께 준다.
create function public.game_nicks(p_token text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token);
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  return json_build_object('nicks', (select json_agg(json_build_object('nickname', p.nickname, 'me', p.id = v_player,
      'lord', (select json_object_agg(r.stage, r.a) from game.records r where r.player_id = p.id and r.game = 'snow-lord'),
      'bungeo', (select json_object_agg(r.stage, r.a) from game.records r where r.player_id = p.id and r.game = 'bungeo')) order by p.created_at)
    from game.players p where p.account_id = (select account_id from game.players where id = v_player)));
end $$;

create function public.game_nick_add(p_token text, p_nick text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); v_nick text := btrim(p_nick); v_account uuid; v_new uuid;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  if v_nick is null or v_nick !~ '^[가-힣A-Za-z0-9_]{2,10}$' then return json_build_object('error', 'bad_nick'); end if;
  if lower(v_nick) = 'noname' then return json_build_object('error', 'nick_taken'); end if;   -- 비회원 이름
  select account_id into v_account from game.players where id = v_player;
  perform 1 from game.accounts where id = v_account for update;   -- 동시에 눌러도 5개를 넘지 않게
  if (select count(*) from game.players where account_id = v_account) >= 5 then return json_build_object('error', 'nick_limit'); end if;
  begin
    insert into game.players (account_id, nickname) values (v_account, v_nick) returning id into v_new;
  exception when unique_violation then
    return json_build_object('error', 'nick_taken');
  end;
  return json_build_object('token', game.open_session(v_new), 'nickname', v_nick,
    'nicks', (select count(*) from game.players where account_id = v_account));
end $$;

-- 같은 아이디의 다른 닉네임으로 바꾼다. 닉네임마다 token 이 달라서 늦게 도착한 저장이 다른 닉네임에 들어가지 않는다.
create function public.game_switch(p_token text, p_nick text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); p game.players;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  select * into p from game.players
    where nickname = p_nick and account_id = (select account_id from game.players where id = v_player);
  if p.id is null then return json_build_object('error', 'bad_nick'); end if;
  update game.players set used_at = now() where id = p.id;
  delete from game.sessions where token_hash = extensions.digest(p_token, 'sha256');
  return json_build_object('token', game.open_session(p.id), 'nickname', p.nickname,
    'nicks', (select count(*) from game.players where account_id = p.account_id));
end $$;

revoke all on function public.game_nicks(text), public.game_nick_add(text, text), public.game_switch(text, text) from public;
grant execute on function public.game_nicks(text), public.game_nick_add(text, text), public.game_switch(text, text) to anon;

-- p_guest 가 없거나 모르는 값이면 새 비회원을 만들고 token 을 함께 돌려준다.
-- 랭킹을 채우지 못하게 한 곳(IP)에서 하루 5개 브라우저까지만 만든다. 이미 만든 브라우저는 계속 기록할 수 있다.
create function public.game_guest_submit(p_guest text, p_game text, p_stage int, p_a bigint, p_b int) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid; k text; t text; v_new boolean; v json;
begin
  if not game.valid_record(p_game, p_stage, p_a, p_b) then return json_build_object('error', 'bad_record'); end if;
  select p.id into v_player from game.players p where p.id = game.anyone_of(p_guest) and p.account_id is null;
  if v_player is null then
    k := game.ip_key('guest');
    if game.hits(k, interval '1 day') >= 5 then return json_build_object('error', 'too_many'); end if;
    perform game.hit(k);
    insert into game.players (account_id, nickname) values (null, 'noname') returning id into v_player;
    t := game.open_session(v_player);
    update game.sessions set expires_at = now() + interval '10 years' where player_id = v_player;
  end if;
  v_new := game.put_record(v_player, p_game, p_stage, p_a, p_b, now());
  v := game.my_record(v_player, p_game, p_stage, v_new);
  return case when t is null then v else (v::jsonb || jsonb_build_object('token', t))::json end;
end $$;

-- 비회원으로 올린 기록을 로그인한 닉네임으로 옮긴다(더 좋은 쪽만 남김). p_game 이 있으면 그 게임만.
create function public.game_claim(p_token text, p_guest text, p_game text default null) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); v_guest uuid; r game.records;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  select id into v_guest from game.players where id = game.anyone_of(p_guest) and account_id is null for update;
  for r in delete from game.records where player_id = v_guest and (p_game is null or game = p_game) returning * loop
    perform game.put_record(v_player, r.game, r.stage, r.a, r.b, r.achieved_at);
  end loop;
  if p_game is null then delete from game.players where id = v_guest; end if;
  return json_build_object('ok', true);
end $$;
revoke all on all functions in schema game from public;
revoke all on function public.game_guest_submit(text, text, int, bigint, int), public.game_claim(text, text, text) from public;
grant execute on function public.game_guest_submit(text, text, int, bigint, int), public.game_claim(text, text, text) to anon;
