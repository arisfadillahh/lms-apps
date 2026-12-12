import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { it } from 'vitest';

it('locks dated lessons, rejects cross-class and stale updates, and rolls back partial reflows', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
       create role authenticated;
       create role service_role;
       create table public.classes(id uuid primary key);
       create table public.class_blocks(id uuid primary key,class_id uuid);
      create table public.sessions(id uuid primary key,class_id uuid,date_time timestamptz,status text);
       create table public.lesson_templates(id uuid primary key,title text,is_archived boolean);
      create table public.ekskul_lessons(id uuid primary key);
      create table public.class_lessons(id uuid primary key,class_block_id uuid,lesson_template_id uuid,title text, order_index int,session_id uuid unique,unlock_at timestamptz,summary text,slide_url text,make_up_instructions text,coach_example_url text,coach_example_storage_path text);
    `);
    await db.exec(readFileSync('supabase/migrations/20261212120000_lesson_revisions.sql', 'utf8'));
    await db.exec(readFileSync('supabase/tests/lesson_revisions.sql', 'utf8'));
  } finally {
    await db.close();
  }
}, 20000);
