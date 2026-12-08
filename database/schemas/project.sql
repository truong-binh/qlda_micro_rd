-- project_db — sở hữu bởi project-service (thông tin chung của dự án).

CREATE TABLE public.projects (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  type text NOT NULL,
  category text,
  product_group text,
  owner text,
  start_date date NOT NULL,
  -- Trạng thái DỰ ÁN (khác trạng thái từng bước) — như sql/project-status.sql cũ.
  status text NOT NULL DEFAULT 'Đang hoạt động'
    CONSTRAINT projects_status_check CHECK (status IN ('Đang hoạt động', 'Pending', 'Hoàn tất')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION public.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER projects_touch_updated_at BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
