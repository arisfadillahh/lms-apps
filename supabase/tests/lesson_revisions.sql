-- Run on a disposable database after the migration, with isolated fixtures.
begin;
do $test$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); block uuid := gen_random_uuid();
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  l1 uuid := gen_random_uuid(); l2 uuid := gen_random_uuid(); template uuid := gen_random_uuid();
  d timestamptz := now()+interval '1 day'; plan jsonb; n int;
begin
  insert into public.classes(id) values(a),(b);
  insert into public.class_blocks(id,class_id) values(block,a);
  insert into public.sessions(id,class_id,date_time,status) values
    (s1,a,d,'SCHEDULED'),(s2,a,d+interval '7 days','SCHEDULED'),(other,b,d,'SCHEDULED');
  insert into public.lesson_templates(id,title,is_archived) values(template,'Original',false);
  insert into public.class_lessons(id,class_block_id,lesson_template_id,title,order_index,session_id)
    values(l1,block,template,'Part A',1,s1),(l2,block,template,'Part B',2,s2);
  update public.lesson_templates set title='Revised' where id=template;
  assert (select count(*) from public.lesson_revisions where source_id=template)=2;
  begin
    update public.class_lessons set title='Overwrite' where id=l1;
    assert false;
  exception when raise_exception then assert sqlerrm like 'Scheduled content%'; end;
  begin
    update public.class_lessons set session_id=other where id=l1;
    assert false;
  exception when raise_exception then assert sqlerrm like 'Lesson and session%'; end;
  plan := jsonb_build_array(
    jsonb_build_object('sid',s1,'at_time',d,'previous',l1,'lesson',l2,'title','Part B','template',template),
    jsonb_build_object('sid',s2,'at_time',d+interval '7 days','previous',l2,'lesson',l1,'title','Part A','template',template,
      'revision',jsonb_build_object('title','Revised'),'new_title','Revised'));
  begin
    perform public.apply_lesson_plan(a,jsonb_set(jsonb_set(plan,'{1,lesson}',to_jsonb(l2)),'{1,title}','"Part B"'));
    assert false;
  exception when raise_exception then assert sqlerrm='Incomplete plan'; end;
  assert (select session_id=s1 from public.class_lessons where id=l1);
  n:=public.apply_lesson_plan(a,plan);
  assert n=2;
  assert (select session_id=s2 and title='Revised' from public.class_lessons where id=l1);
  begin
    perform public.apply_lesson_plan(a,plan);
    assert false;
  exception when raise_exception then assert sqlerrm='Assignment changed'; end;
  update public.sessions set date_time=d+interval '1 hour' where id=s1;
  assert (select unlock_at=d+interval '1 hour' and session_id=s1 from public.class_lessons where id=l2);
  update public.sessions set status='COMPLETED' where id=s1;
  begin
    update public.class_lessons set session_id=null where id=l2;
    assert false;
  exception when raise_exception then assert sqlerrm='Completed lesson is locked'; end;
  assert not has_function_privilege('authenticated','public.apply_lesson_plan(uuid,jsonb)','execute');
  assert not has_table_privilege('anon','public.lesson_revisions','select');
end $test$;
rollback;
