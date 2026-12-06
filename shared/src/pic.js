// Chuẩn hoá trường PIC của 1 bước. Từ khi hỗ trợ NHIỀU người/1 bước, cột
// project_nodes.pic là text[] (mảng tên). Các hàm dưới quy mọi kiểu (mảng /
// chuỗi cũ / null) về mảng tên sạch, và ngược lại để hiển thị.

function toPicArray(value) {
  if (Array.isArray(value)) {
    return value.map((s) => String(s || '').trim()).filter(Boolean);
  }
  const s = String(value || '').trim();
  return s ? [s] : [];
}

// Ghép danh sách PIC để hiển thị / log ('' nếu chưa gán).
function picText(value, sep = ', ') {
  return toPicArray(value).join(sep);
}

// PIC đầu tiên (dùng khi cần 1 đại diện, vd phòng mặc định).
function firstPic(value) {
  return toPicArray(value)[0] || '';
}

// Nhãn PIC mặc định theo vai trò trưởng phòng (không phải tên người cụ thể), vd
// "Trưởng phòng RD". Quy ước dùng chung giữa workflow/report/identity/chatbot.
const LEADER_LABEL_PREFIX = 'Trưởng phòng ';
function leaderLabel(dept) {
  const d = String(dept || '').trim();
  return d ? `${LEADER_LABEL_PREFIX}${d}` : '';
}
function isLeaderLabel(pic) {
  return String(pic || '').trim().startsWith(LEADER_LABEL_PREFIX);
}
// "Trưởng phòng RD" -> "RD" ('' nếu không phải nhãn).
function deptFromLeaderLabel(pic) {
  const s = String(pic || '').trim();
  return s.startsWith(LEADER_LABEL_PREFIX) ? s.slice(LEADER_LABEL_PREFIX.length).trim() : '';
}

module.exports = {
  toPicArray,
  picText,
  firstPic,
  LEADER_LABEL_PREFIX,
  leaderLabel,
  isLeaderLabel,
  deptFromLeaderLabel,
};
