-- Первичная миграция. Применять один раз в выбранном проекте Supabase.
-- Не создаёт пользователей/строки списков и не отправляет письма.
-- Намеренно без IF NOT EXISTS: несовпадающая существующая схема не скрывается.
begin;

create table public.user_states (
  user_id uuid primary key references auth.users(id),
  state jsonb not null,
  revision bigint not null default 1
    constraint user_states_revision_positive check (revision > 0),

  -- Только базовая форма JSON. Содержимое коллекций также проверяет клиент.
  constraint valid_state_shape check ((
    jsonb_typeof(state) = 'object'
    and state ?& array['version', 'selection', 'shopping', 'favorites']
    and state->'version' = '1'::jsonb
    and jsonb_typeof(state->'selection') = 'object'
    and jsonb_typeof(state->'shopping') = 'object'
    and jsonb_typeof(state->'favorites') = 'array'
  ) is true)
);

-- INVOKER: функция не повышает права и не обращается к другим таблицам.
create function public.advance_user_state_revision()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' then
    NEW.revision := 1;
  else
    NEW.revision := OLD.revision + 1;
  end if;
  return NEW;
end;
$$;

revoke all on function public.advance_user_state_revision()
from public, anon, authenticated;

create trigger user_state_revision
before insert or update on public.user_states
for each row execute function public.advance_user_state_revision();

alter table public.user_states enable row level security;

-- Не полагаться на автоматические права новой таблицы в конкретном проекте.
revoke all on table public.user_states from public, anon, authenticated;

grant select, delete on table public.user_states to authenticated;
grant insert (user_id, state) on table public.user_states to authenticated;
grant update (state) on table public.user_states to authenticated;

create policy "Read own state"
on public.user_states for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Create own state"
on public.user_states for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Update own state"
on public.user_states for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Delete own state"
on public.user_states for delete to authenticated
using ((select auth.uid()) = user_id);

-- Будущий клиент: UPDATE state WHERE user_id = текущий UID AND revision = прочитанная
-- revision, с возвратом строки. Ноль строк не считать успешным сохранением.
-- Сам триггер не требует от клиента условия revision и не заменяет его.
commit;
