-- chatbot_db — sở hữu bởi chatbot-service (lịch sử chat, đánh giá câu trả lời, góp ý).

CREATE TABLE public.chat_history (
  chat_id text PRIMARY KEY,
  provider text NOT NULL,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.chatbot_feedback (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chat_id text NOT NULL,
  open_id text,
  pic_name text,
  question text NOT NULL,
  answer text NOT NULL,
  rating text,
  correction text,
  provider text,
  created_at timestamptz NOT NULL DEFAULT now(),
  rated_at timestamptz
);

CREATE TABLE public.chatbot_suggestions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chat_id text NOT NULL,
  open_id text,
  pic_name text,
  message text NOT NULL,
  handled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
