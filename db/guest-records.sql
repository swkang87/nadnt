begin;
-- 비회원 기록: 로그인하지 않은 브라우저 하나가 account_id 가 없는 players 한 줄이고, 이름은 모두 noname 이다.
alter table game.players alter column account_id drop not null;
drop index game.players_nickname_key;
create unique index players_nickname_key on game.players (lower(nickname)) where account_id is not null;

-- 진행 저장, 닉네임, 삭제는 회원만 한다. 기록과 랭킹은 비회원도 되므로 anyone_of 를 쓴다.
create or replace function game.player_of(p_token text) returns uuid language sql stable set search_path = '' as $$
  select s.player_id from game.sessions s join game.players p on p.id = s.player_id
  where s.token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and s.expires_at > now() and p.account_id is not null
$$;
create function game.anyone_of(p_token text) returns uuid language sql stable set search_path = '' as $$
  select player_id from game.sessions
  where token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and expires_at > now()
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

create or replace function public.game_submit(p_token text, p_game text, p_stage int, p_a bigint, p_b int) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare v_player uuid := game.player_of(p_token); v_new boolean;
begin
  if v_player is null then return json_build_object('error', 'no_session'); end if;
  if not game.valid_record(p_game, p_stage, p_a, p_b) then return json_build_object('error', 'bad_record'); end if;
  v_new := game.put_record(v_player, p_game, p_stage, p_a, p_b, now());
  return game.my_record(v_player, p_game, p_stage, v_new);
end $$;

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

create or replace function public.game_ranking(p_game text, p_stage int, p_token text default null) returns json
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
create or replace function public.game_live(p_game text, p_stages int[], p_token text default null) returns json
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
create or replace function public.game_signup(p_id text, p_pw text, p_nick text) returns json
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
create or replace function public.game_nick_add(p_token text, p_nick text) returns json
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
revoke all on all functions in schema game from public;
revoke all on function public.game_guest_submit(text, text, int, bigint, int), public.game_claim(text, text, text) from public;
grant execute on function public.game_guest_submit(text, text, int, bigint, int), public.game_claim(text, text, text) to anon;
commit;
