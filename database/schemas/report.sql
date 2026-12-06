-- report_db — sở hữu bởi report-service (nhật ký nhắc việc / báo cáo đã gửi).
-- UNIQUE (project_id, node_id, kind, dedup_key) là chốt chặn CHỐNG GỬI TRÙNG:
-- cùng 1 thông báo chỉ được ghi (và gửi) 1 lần dù sự kiện bị nhận lại nhiều lần.

CREATE TABLE public.sent_reminders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id bigint NOT NULL,
  node_id text NOT NULL,
  kind text NOT NULL,
  dedup_key text NOT NULL,
  pic text,
  email text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sent_reminders_dedup_key UNIQUE (project_id, node_id, kind, dedup_key)
);
CREATE INDEX sent_reminders_sent_at_idx ON public.sent_reminders (sent_at DESC);
