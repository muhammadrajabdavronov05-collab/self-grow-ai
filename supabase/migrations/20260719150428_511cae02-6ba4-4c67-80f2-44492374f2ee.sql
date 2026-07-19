
-- Roles
create type public.app_role as enum ('admin', 'user');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "profiles self read" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "profiles self update" on public.profiles for update to authenticated using (auth.uid() = id);
create policy "profiles self insert" on public.profiles for insert to authenticated with check (auth.uid() = id);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "roles self read" on public.user_roles for select to authenticated using (auth.uid() = user_id);

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create policy "admins read all roles" on public.user_roles for select to authenticated using (public.has_role(auth.uid(), 'admin'));
create policy "admins read all profiles" on public.profiles for select to authenticated using (public.has_role(auth.uid(), 'admin'));

-- Auto-create profile + default 'user' role on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.email))
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role)
  values (new.id, 'user')
  on conflict do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Question bank
create table public.question_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
grant select on public.question_categories to authenticated;
grant all on public.question_categories to service_role;
alter table public.question_categories enable row level security;
create policy "cats read auth" on public.question_categories for select to authenticated using (true);
create policy "cats admin write" on public.question_categories for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create type public.question_type as enum ('multiple_choice','likert','yes_no','short_text','long_text','scenario','behavioral','reflection');

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.question_categories(id) on delete set null,
  prompt text not null,
  type public.question_type not null,
  options jsonb not null default '[]'::jsonb,
  enabled boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
grant select on public.questions to authenticated;
grant all on public.questions to service_role;
alter table public.questions enable row level security;
create policy "questions read auth" on public.questions for select to authenticated using (true);
create policy "questions admin write" on public.questions for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Questionnaires
create table public.questionnaires (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
grant select on public.questionnaires to authenticated;
grant all on public.questionnaires to service_role;
alter table public.questionnaires enable row level security;
create policy "qn read auth" on public.questionnaires for select to authenticated using (true);
create policy "qn admin write" on public.questionnaires for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create table public.questionnaire_questions (
  id uuid primary key default gen_random_uuid(),
  questionnaire_id uuid not null references public.questionnaires(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  sort_order int not null default 0,
  unique (questionnaire_id, question_id)
);
grant select on public.questionnaire_questions to authenticated;
grant all on public.questionnaire_questions to service_role;
alter table public.questionnaire_questions enable row level security;
create policy "qq read auth" on public.questionnaire_questions for select to authenticated using (true);
create policy "qq admin write" on public.questionnaire_questions for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Assignments
create type public.assignment_status as enum ('waiting','in_progress','completed','expired');

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  questionnaire_id uuid not null references public.questionnaires(id) on delete cascade,
  assigned_user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  status public.assignment_status not null default 'waiting',
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
grant select, update on public.assignments to authenticated;
grant all on public.assignments to service_role;
alter table public.assignments enable row level security;
create policy "assign self read" on public.assignments for select to authenticated using (auth.uid() = assigned_user_id);
create policy "assign self update" on public.assignments for update to authenticated
  using (auth.uid() = assigned_user_id and status in ('waiting','in_progress'))
  with check (auth.uid() = assigned_user_id);
create policy "assign admin all" on public.assignments for all to authenticated
  using (public.has_role(auth.uid(),'admin')) with check (public.has_role(auth.uid(),'admin'));

-- Answers
create table public.answers (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  value jsonb,
  updated_at timestamptz not null default now(),
  unique (assignment_id, question_id)
);
grant select, insert, update, delete on public.answers to authenticated;
grant all on public.answers to service_role;
alter table public.answers enable row level security;
create policy "answers owner all" on public.answers for all to authenticated
  using (exists (select 1 from public.assignments a where a.id = assignment_id and a.assigned_user_id = auth.uid()))
  with check (exists (select 1 from public.assignments a where a.id = assignment_id and a.assigned_user_id = auth.uid() and a.status in ('waiting','in_progress')));
create policy "answers admin read" on public.answers for select to authenticated using (public.has_role(auth.uid(),'admin'));

-- Reports
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique references public.assignments(id) on delete cascade,
  ai_json jsonb not null,
  summary text,
  model text,
  created_at timestamptz not null default now()
);
grant select on public.reports to authenticated;
grant all on public.reports to service_role;
alter table public.reports enable row level security;
create policy "reports owner read" on public.reports for select to authenticated
  using (exists (select 1 from public.assignments a where a.id = assignment_id and a.assigned_user_id = auth.uid()));
create policy "reports admin read" on public.reports for select to authenticated using (public.has_role(auth.uid(),'admin'));
