
ALTER TABLE public.questionnaires
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

UPDATE public.questionnaires SET assigned_to = created_by WHERE assigned_to IS NULL;

CREATE INDEX IF NOT EXISTS questionnaires_assigned_to_idx ON public.questionnaires(assigned_to);

DROP POLICY IF EXISTS "qn read auth" ON public.questionnaires;

CREATE POLICY "qn admin or owner read"
  ON public.questionnaires FOR SELECT
  TO authenticated
  USING (
    private.has_role(auth.uid(), 'admin'::app_role)
    OR assigned_to = auth.uid()
    OR created_by = auth.uid()
  );

CREATE POLICY "qn assignee update"
  ON public.questionnaires FOR UPDATE
  TO authenticated
  USING (assigned_to = auth.uid())
  WITH CHECK (assigned_to = auth.uid());

CREATE POLICY "assignee reads responses"
  ON public.responses FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.questionnaires q
    WHERE q.id = responses.questionnaire_id AND q.assigned_to = auth.uid()
  ));

CREATE POLICY "assignee reads aggregate report"
  ON public.aggregate_reports FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.questionnaires q
    WHERE q.id = aggregate_reports.questionnaire_id AND q.assigned_to = auth.uid()
  ));
