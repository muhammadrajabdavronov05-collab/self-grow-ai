CREATE TABLE IF NOT EXISTS public.developer_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  simulator_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.developer_settings TO authenticated;
GRANT ALL ON public.developer_settings TO service_role;

ALTER TABLE public.developer_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage developer settings" ON public.developer_settings;
CREATE POLICY "Admins manage developer settings"
ON public.developer_settings FOR ALL TO authenticated
USING (private.has_role(auth.uid(), 'admin'))
WITH CHECK (private.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS update_developer_settings_updated_at ON public.developer_settings;
CREATE TRIGGER update_developer_settings_updated_at
BEFORE UPDATE ON public.developer_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.developer_settings (id, simulator_enabled) VALUES (1, false)
ON CONFLICT (id) DO NOTHING;