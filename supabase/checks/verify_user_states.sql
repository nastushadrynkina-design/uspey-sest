-- Только чтение системных каталогов. Ни строки, ни настройки не изменяются.
-- Выполнено через панель 11 декабря 2026: 13 проверок и общий итог PASS.
-- Повторено 13 декабря при аудите: 13 проверок и общий итог PASS, без чтения списков.
-- Это проверка метаданных. Она не доказывает API-изоляцию и не заменяет тесты А/Б/гостя.
with target as (select to_regclass('public.user_states') as id),
cols as (select array_agg(attname::text || ':' || format_type(atttypid,atttypmod) || ':' || attnotnull::text order by attnum) as definition from pg_attribute, target where attrelid=target.id and attnum>0 and not attisdropped),
cons as (select * from pg_constraint where conrelid=(select id from target)),
trg as (select t.*,p.prosecdef,p.proconfig,p.prosrc from pg_trigger t join pg_proc p on p.oid=t.tgfoid where tgrelid=(select id from target) and not tgisinternal),
pol as (select *,regexp_replace(lower(coalesce(qual,'')),'[[:space:]()]','','g') as q,regexp_replace(lower(coalesce(with_check,'')),'[[:space:]()]','','g') as w from pg_policies where schemaname='public' and tablename='user_states'),
checks(label,ok) as (
 select 'Таблица и включённый RLS',exists(select 1 from pg_class where oid=(select id from target) and relkind='r' and relrowsecurity)
 union all select 'Три столбца, типы и NOT NULL',(select definition=array['user_id:uuid:true','state:jsonb:true','revision:bigint:true'] from cols)
 union all select 'DEFAULT revision = 1',exists(select 1 from pg_attrdef d join pg_attribute a on a.attrelid=d.adrelid and a.attnum=d.adnum where d.adrelid=(select id from target) and a.attname='revision' and pg_get_expr(d.adbin,d.adrelid)='1')
 union all select 'Первичный ключ user_id',exists(select 1 from cons where contype='p' and convalidated and pg_get_constraintdef(oid)='PRIMARY KEY (user_id)')
 union all select 'Связь user_id с auth.users',exists(select 1 from cons where contype='f' and convalidated and confrelid=to_regclass('auth.users') and pg_get_constraintdef(oid)='FOREIGN KEY (user_id) REFERENCES auth.users(id)')
 union all select 'Ограничения JSON и revision',(select count(*)=2 and bool_and(convalidated) from cons where contype='c' and conname in ('valid_state_shape','user_states_revision_positive'))
 union all select 'Триггер revision включён',(select count(*)=1 and bool_and(tgname='user_state_revision' and tgenabled='O' and tgtype=23 and tgfoid=to_regprocedure('public.advance_user_state_revision()')) from trg)
 union all select 'Функция без повышения прав, search_path пуст',(select count(*)=1 and bool_and(not prosecdef and proconfig=array['search_path=""'] and prosrc like '%NEW.revision := 1;%' and prosrc like '%NEW.revision := OLD.revision + 1;%') from trg)
 union all select 'Функция недоступна клиенту',not has_function_privilege('anon',to_regprocedure('public.advance_user_state_revision()'),'EXECUTE') and not has_function_privilege('authenticated',to_regprocedure('public.advance_user_state_revision()'),'EXECUTE')
 union all select 'Права SELECT / INSERT / UPDATE по столбцам',bool_and(has_column_privilege(r::name,(select id from target),c,'SELECT')=(r='authenticated') and has_column_privilege(r::name,(select id from target),c,'INSERT')=(r='authenticated' and c in ('user_id','state')) and has_column_privilege(r::name,(select id from target),c,'UPDATE')=(r='authenticated' and c='state')) from (values('anon'),('authenticated')) roles(r) cross join (values('user_id'),('state'),('revision')) columns(c)
 union all select 'DELETE свой; нет лишних прав',bool_and(has_table_privilege(r::name,(select id from target),'DELETE')=(r='authenticated') and not has_table_privilege(r::name,(select id from target),'TRUNCATE,TRIGGER') and not has_any_column_privilege(r::name,(select id from target),'REFERENCES') and has_schema_privilege(r::name,'public','USAGE')) from (values('anon'),('authenticated')) roles(r)
 union all select 'Четыре политики только authenticated',(select count(*)=4 and bool_and(roles=array['authenticated']::name[] and permissive='PERMISSIVE') and count(distinct cmd)=4 from pol)
 union all select 'Политики проверяют владельца',(select count(*)=4 and bool_and(case cmd when 'SELECT' then q='selectauth.uidasuid=user_id' and w='' when 'DELETE' then q='selectauth.uidasuid=user_id' and w='' when 'INSERT' then q='' and w='selectauth.uidasuid=user_id' when 'UPDATE' then q='selectauth.uidasuid=user_id' and w='selectauth.uidasuid=user_id' else false end) from pol)
)
select 0 as position,'ИТОГ: структура и права (не тест изоляции)' as check_name,case when bool_and(coalesce(ok,false)) then 'PASS' else 'FAIL — см. строки ниже' end as result from checks
union all select 1,label,case when coalesce(ok,false) then 'PASS' else 'FAIL' end from checks
order by position,check_name;
