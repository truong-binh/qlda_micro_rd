-- DỮ LIỆU MẪU CHO MÔI TRƯỜNG LOCAL/DOCKER (không phải dữ liệu thật của công ty).
-- Production lấy danh bạ PIC từ Lark (đồng bộ khi thành viên vào nhóm) và trang
-- Quản lý PIC. Các tài khoản dưới đây chỉ để đăng nhập thử bằng OTP ở chế độ DEV
-- (mã OTP in ra log của identity-service).
INSERT INTO public.pic_members (email, pic_name, dept, is_leader, lead_depts, open_id) VALUES
  ('truongphong.rd@example.com', 'Nguyễn Văn An',  'RD', true,  ARRAY['RD'], 'ou_demo_rd_lead'),
  ('pic.rd@example.com',         'Trần Thị Bình',  'RD', false, '{}',        'ou_demo_rd_pic'),
  ('truongphong.pp@example.com', 'Lê Văn Cường',   'PP', true,  ARRAY['PP'], 'ou_demo_pp_lead'),
  ('pic.pp@example.com',         'Phạm Thị Dung',  'PP', false, '{}',        'ou_demo_pp_pic'),
  ('truongphong.tk@example.com', 'Hoàng Văn Em',   'TK', true,  ARRAY['TK'], 'ou_demo_tk_lead'),
  ('pic.tk@example.com',         'Vũ Thị Giang',   'TK', false, '{}',        'ou_demo_tk_pic'),
  ('phapche@example.com',        'Đặng Thu Hà',    'PC', true,  ARRAY['PC'], 'ou_demo_pc_lead'),
  ('sale@example.com',           'Bùi Quang Huy',  'Sale', true, ARRAY['Sale'], 'ou_demo_sale_lead');
