
# AI Behavior Assessment Platform — MVP Plan

## Stack
- TanStack Start + React 19 + Tailwind v4 (existing template)
- Lovable Cloud (Supabase) for DB, auth, storage
- Lovable AI Gateway (`google/gemini-3-flash-preview`) for report generation
- Lovable Emails for notifications
- React Email templates + client-side PDF (jsPDF + html2canvas) with Recharts for score charts

## Database schema
- `profiles` — id (FK auth.users), email, full_name, created_at
- `user_roles` — (user_id, role enum: admin|user) — separate table per security rules; `has_role()` security-definer fn
- `question_categories` — id, name, description, sort_order
- `questions` — id, category_id, prompt, type (multiple_choice|likert|yes_no|short_text|long_text|scenario|behavioral|reflection), options jsonb, enabled, sort_order
- `questionnaires` — id, title, description, created_by, created_at (template definition)
- `questionnaire_questions` — questionnaire_id, question_id, sort_order (ordered snapshot)
- `assignments` — id, questionnaire_id, assigned_user_id, token (unique, random), status (waiting|in_progress|completed|expired), started_at, completed_at, expires_at
- `answers` — id, assignment_id, question_id, value jsonb, updated_at (unique per assignment+question, autosave via upsert)
- `reports` — id, assignment_id, ai_json jsonb (structured sections + scores), summary text, created_at
- `admin_invite_codes` — code, used_by, used_at (for admin signup)

All tables: RLS on, explicit GRANTs. Users can only read/write their own assignment/answers/reports; admins have full read via `has_role`.

## Roles / auth
- Email+password auth (Lovable Cloud).
- On signup: profile row auto-created via trigger. If signup includes valid `admin_invite_code`, insert `admin` into `user_roles`; otherwise `user`.
- Admin invite code seeded as secret (`ADMIN_INVITE_CODE`) verified by a server function before role insert.
- Managed `_authenticated` gate protects app; admin area additionally checks `has_role('admin')` via `beforeLoad`.

## Routes
- `/` — public landing with sign-in/up CTA
- `/auth` — login / signup (signup has optional admin code field)
- `/_authenticated/dashboard` — user home: "My Questionnaires" list
- `/_authenticated/assessment/$assignmentId` — question-by-question flow
- `/_authenticated/report/$assignmentId` — view report + download PDF
- `/_authenticated/admin` — admin dashboard (stats)
- `/_authenticated/admin/questions` — manage categories & questions (CRUD, reorder, enable/disable)
- `/_authenticated/admin/questionnaires` — build questionnaires (pick questions, order)
- `/_authenticated/admin/assignments` — assign to user, generate invite link, view status, reset expired, view reports
- `/_authenticated/admin/users` — list users
- `/invite/$token` — public: if signed in and token matches user, redirect to assessment; else prompt sign-in/up

## Server functions (all `createServerFn` with `requireSupabaseAuth`)
- `saveAnswer({ assignmentId, questionId, value })` — upsert, sets status → in_progress
- `finishAssessment({ assignmentId })` — lock (status=completed, expires now), trigger AI, insert report, queue email
- `generateReport({ assignmentId })` — admin-only re-run
- Admin CRUDs for categories/questions/questionnaires/assignments
- `createAssignment({ questionnaireId, userId })` — mints token, returns invite URL
- `resetAssignment({ assignmentId })` — admin re-open

## AI report
- Single call to Lovable AI Gateway with structured output (Zod schema via `Output.object`)
- Schema produces: executive_summary, personality_scores (category → 0-100), top_strengths[], main_weaknesses[], hidden_patterns[], blind_spots[], public_behavior, professional_analysis, emotional_analysis, improvement_plan (daily/weekly/monthly, exercises, resources), thirty_day_challenge (day → task), final_conclusion
- Loading screen polls report row until ready

## PDF report
- Rendered in-browser via jsPDF + html2canvas from a hidden printable component styled to match report page
- Includes cover, Recharts radar/bar of scores rasterized, all sections, 30-day plan, footer with assignment id + user name + date

## Emails (Lovable Emails)
- Scaffold templates once Cloud + email domain ready
- Templates: `assessment-assigned` (to user with invite link), `report-ready` (to user with dashboard link)
- Sent from the relevant server functions (createAssignment, finishAssessment)

## Admin dashboard stats
- Cards: total users, assignments by status, reports generated
- Aggregates from SQL views/queries

## UI
- Minimal, Linear/Notion-inspired: neutral surfaces, single accent, generous spacing, subtle motion
- Progress bar + one-question-at-a-time flow, Previous/Next, autosave indicator
- Loading animation on report generation with rotating status text

## Out of scope for v1
Voice, i18n, dark mode toggle, gamification, org accounts, historical comparison, sharing, Excel/CSV export.

## Build order
1. Enable Cloud, create schema + RLS + roles + admin-code signup
2. Auth pages + roles + `_authenticated` composition
3. Admin: categories, questions, questionnaires, assignments (invite link)
4. User dashboard + invite acceptance + question flow with autosave
5. Finish → AI generation server fn + report page
6. PDF export + charts
7. Email domain scaffold + notifications
8. Polish, admin stats
