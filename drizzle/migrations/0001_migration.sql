ALTER TABLE public.sync_items ADD COLUMN changed_at timestamptz NOT NULL DEFAULT now();
CREATE OR REPLACE FUNCTION public.sync_items_touch() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END $$;
CREATE TRIGGER sync_items_touch BEFORE INSERT OR UPDATE ON public.sync_items FOR EACH ROW EXECUTE FUNCTION public.sync_items_touch();