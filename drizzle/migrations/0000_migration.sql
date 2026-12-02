CREATE TABLE public.sync_items (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  key text NOT NULL,
  value text,
  deleted boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sync_items TO authenticated;
GRANT ALL ON public.sync_items TO service_role;
ALTER TABLE public.sync_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own rows" ON public.sync_items FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE INDEX sync_items_user_updated ON public.sync_items (user_id, updated_at);