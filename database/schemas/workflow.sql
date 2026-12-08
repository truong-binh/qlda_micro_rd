-- workflow_db — sở hữu bởi workflow-service (quy trình mẫu + các bước của dự án).
-- project_nodes.project_id là THAM CHIẾU LOGIC tới projects.id ở project_db (khác
-- database nên không có khoá ngoại). Tính nhất quán do saga của project-service
-- đảm bảo (tạo/nhân bản/xoá dự án có bù trừ).

CREATE TABLE public.master_nodes (
  id bigserial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  stage text NOT NULL,
  name text NOT NULL,
  dept text,
  default_duration integer NOT NULL,
  default_after text[] DEFAULT '{}'::text[],
  description text
);

CREATE TABLE public.project_nodes (
  id bigserial PRIMARY KEY,
  project_id bigint NOT NULL,
  node_id text NOT NULL,
  name text,
  status text NOT NULL DEFAULT 'Chưa làm'
    CONSTRAINT project_nodes_status_check
    CHECK (status IN ('Chưa làm', 'Đang làm', 'Đã xong', 'Tạm dừng', 'Bỏ qua')),
  pic text[] DEFAULT '{}'::text[],
  duration integer NOT NULL CONSTRAINT project_nodes_duration_check CHECK (duration >= 0),
  actual_date date,
  notes text,
  dept text,
  after text[] DEFAULT '{}'::text[],
  attachments jsonb,
  planned_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_nodes_project_node_key UNIQUE (project_id, node_id)
);
CREATE INDEX project_nodes_project_id_idx ON public.project_nodes (project_id);

CREATE FUNCTION public.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER project_nodes_touch_updated_at BEFORE UPDATE ON public.project_nodes
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
