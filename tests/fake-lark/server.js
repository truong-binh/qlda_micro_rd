// FAKE LARK — TEST DOUBLE / LARK GIẢ LẬP cho kiểm thử (docker-compose.test.yml) và demo offline
// (docker-compose.demo.yml). Giả lập các API Open Platform của Lark mà hệ thống gọi (lấy token,
// gửi tin nhắn, tra người dùng/phòng ban/nhóm) và GHI LẠI mọi tin nhắn hệ thống gửi đi.
//
// Chế độ demo có thêm giao diện "Lark giả lập" tại GET / : xem tin nhắn bot/nhắc việc gửi cho từng
// người, và đóng vai 1 nhân viên nhắn cho bot (gửi event về webhook THẬT của hệ thống qua gateway).
// KHÔNG dùng ở production; không thay thế nghiệp vụ của hệ thống.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 9999);
// Webhook thật của hệ thống (qua gateway) — chỉ cần cho giao diện demo.
const WEBHOOK_URL = process.env.GATEWAY_WEBHOOK_URL || '';
const VERIFY_TOKEN = process.env.LARK_VERIFY_TOKEN || '';
const REPORT_CHAT_ID = process.env.LARK_REPORT_CHAT_ID || 'oc_demo_group';

const messages = []; // tin hệ thống GỬI ĐI: { at, receive_id_type, receive_id, msg_type, content }
const inbound = []; // tin người dùng (giả lập) GỬI CHO BOT — chỉ để hiển thị, tách riêng khỏi `messages`
let delayMs = 0; // giả lập Lark chậm
let failSends = false; // giả lập Lark lỗi

// Danh bạ Lark giả lập (khớp database/schemas/identity.seed.sql).
const USERS = {
  ou_demo_rd_lead: { name: 'Nguyễn Văn An', email: 'truongphong.rd@example.com', department_ids: ['od_rd'], title: 'Trưởng phòng RD' },
  ou_demo_rd_pic: { name: 'Trần Thị Bình', email: 'pic.rd@example.com', department_ids: ['od_rd'], title: 'PIC RD' },
  ou_demo_pp_lead: { name: 'Lê Văn Cường', email: 'truongphong.pp@example.com', department_ids: ['od_pp'], title: 'Trưởng phòng PP' },
  ou_demo_pp_pic: { name: 'Phạm Thị Dung', email: 'pic.pp@example.com', department_ids: ['od_pp'], title: 'PIC PP' },
  ou_demo_tk_lead: { name: 'Hoàng Văn Em', email: 'truongphong.tk@example.com', department_ids: ['od_tk'], title: 'Trưởng phòng TK' },
  ou_demo_tk_pic: { name: 'Vũ Thị Giang', email: 'pic.tk@example.com', department_ids: ['od_tk'], title: 'PIC TK' },
  ou_demo_pc_lead: { name: 'Đặng Thu Hà', email: 'phapche@example.com', department_ids: ['od_pc'], title: 'Trưởng phòng Pháp chế' },
  ou_demo_sale_lead: { name: 'Bùi Quang Huy', email: 'sale@example.com', department_ids: ['od_sale'], title: 'Trưởng phòng Sale' },
  // Chưa có trong danh bạ hệ thống: dùng để demo "thành viên mới vào nhóm" và "người lạ nhắn bot".
  ou_new_member: { name: 'Đỗ Thị Hoa', email: 'new.member@example.com', mobile: '+84900000000', department_ids: ['od_rd'], title: 'Nhân viên mới RD', notInDirectory: true },
  ou_stranger: { name: 'Người ngoài', email: 'nguoi.ngoai@example.com', department_ids: [], title: 'Không thuộc dự án', notInDirectory: true },
};
const DEPTS = {
  od_rd: { name: 'RD', leader_user_id: 'ou_demo_rd_lead' },
  od_pp: { name: 'PP', leader_user_id: 'ou_demo_pp_lead' },
  od_tk: { name: 'TK', leader_user_id: 'ou_demo_tk_lead' },
  od_pc: { name: 'PC', leader_user_id: 'ou_demo_pc_lead' },
  od_sale: { name: 'Sale', leader_user_id: 'ou_demo_sale_lead' },
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

const p2pChatOf = (openId) => `oc_p2p_${openId}`;
let seq = 0;
const newEventId = (kind) => `demo-${kind}-${Date.now()}-${++seq}`;

// Gửi 1 event Lark (schema 2.0) tới webhook thật của hệ thống.
async function postToWebhook(payload) {
  if (!WEBHOOK_URL) throw new Error('Chưa cấu hình GATEWAY_WEBHOOK_URL (chỉ có ở chế độ demo)');
  const r = await fetch(WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: r.status, body };
}

const header = (eventType, kind) => ({ event_id: newEventId(kind), event_type: eventType, token: VERIFY_TOKEN, create_time: String(Date.now()) });

// ----- Giao diện demo: người dùng giả lập tương tác với bot -----
async function simulate(kind, body) {
  const openId = body.openId;
  if (!USERS[openId]) return { status: 400, body: { error: 'openId không có trong danh bạ Lark giả lập' } };
  if (kind === 'message') {
    const text = String(body.text || '').trim();
    if (!text) return { status: 400, body: { error: 'Thiếu nội dung' } };
    inbound.push({ at: new Date().toISOString(), from: openId, chat_id: p2pChatOf(openId), text });
    return postToWebhook({
      schema: '2.0',
      header: header('im.message.receive_v1', 'msg'),
      event: {
        sender: { sender_id: { open_id: openId }, sender_type: 'user' },
        message: { message_id: `om_in_${seq}`, chat_id: p2pChatOf(openId), chat_type: 'p2p', message_type: 'text', content: JSON.stringify({ text }) },
      },
    });
  }
  if (kind === 'menu') {
    inbound.push({ at: new Date().toISOString(), from: openId, chat_id: p2pChatOf(openId), text: '[Bấm menu bot: 💡 Góp ý]' });
    return postToWebhook({
      schema: '2.0',
      header: header('application.bot.menu_v6', 'menu'),
      event: { operator: { operator_id: { open_id: openId } }, event_key: 'suggestion' },
    });
  }
  if (kind === 'card') {
    inbound.push({ at: new Date().toISOString(), from: openId, chat_id: p2pChatOf(openId), text: `[Bấm nút: ${body.label || 'thẻ'}]` });
    const r = await postToWebhook({
      schema: '2.0',
      header: header('card.action.trigger', 'card'),
      event: { operator: { open_id: openId }, action: { value: body.value || {} }, context: { open_chat_id: p2pChatOf(openId) } },
    });
    const toast = r.body?.toast?.content;
    if (toast) inbound.push({ at: new Date().toISOString(), from: 'lark', chat_id: p2pChatOf(openId), text: `🔔 ${toast}` });
    return r;
  }
  if (kind === 'member-added') {
    inbound.push({ at: new Date().toISOString(), from: 'lark', chat_id: REPORT_CHAT_ID, text: `➕ ${USERS[openId].name} vừa được thêm vào nhóm` });
    return postToWebhook({
      schema: '2.0',
      header: header('im.chat.member.user.added_v1', 'add'),
      event: { chat_id: REPORT_CHAT_ID, users: [{ name: USERS[openId].name, user_id: { open_id: openId } }] },
    });
  }
  return { status: 404, body: { error: 'không hỗ trợ' } };
}

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', async () => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return send(res, 400, { error: 'JSON không hợp lệ' });
    }
    const p = url.pathname;

    // ----- Giao diện demo -----
    if ((p === '/' || p === '/index.html') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'console.html')));
    }
    if (p === '/__directory' && req.method === 'GET') {
      return send(res, 200, {
        users: Object.entries(USERS).map(([open_id, u]) => ({ open_id, ...u })),
        groupChatId: REPORT_CHAT_ID,
        webhookConfigured: Boolean(WEBHOOK_URL),
      });
    }
    if (p === '/__inbound' && req.method === 'GET') return send(res, 200, inbound);
    const sim = p.match(/^\/__simulate\/(message|menu|card|member-added)$/);
    if (sim && req.method === 'POST') {
      try {
        const r = await simulate(sim[1], body);
        return send(res, r.status >= 400 ? r.status : 200, { webhookStatus: r.status, response: r.body });
      } catch (err) {
        return send(res, 502, { error: err.message });
      }
    }

    // ----- API điều khiển cho bộ test -----
    if (p === '/__messages' && req.method === 'GET') return send(res, 200, messages);
    if (p === '/__messages' && req.method === 'DELETE') {
      messages.length = 0;
      inbound.length = 0;
      return send(res, 200, { ok: true });
    }
    if (p === '/__config' && req.method === 'POST') {
      if (body.delayMs !== undefined) delayMs = Number(body.delayMs) || 0;
      if (body.failSends !== undefined) failSends = Boolean(body.failSends);
      return send(res, 200, { delayMs, failSends });
    }
    if (p === '/health') return send(res, 200, { status: 'UP' });

    setTimeout(() => {
      // ----- API giả lập Lark -----
      if (p === '/open-apis/auth/v3/tenant_access_token/internal') {
        return send(res, 200, { code: 0, msg: 'ok', tenant_access_token: 't-fake-token', expire: 7200 });
      }
      if (p === '/open-apis/im/v1/messages' && req.method === 'POST') {
        if (req.headers.authorization !== 'Bearer t-fake-token') return send(res, 401, { code: 99991663, msg: 'invalid token' });
        if (failSends) return send(res, 500, { code: 1, msg: 'fake lark error' });
        messages.push({
          at: new Date().toISOString(),
          receive_id_type: url.searchParams.get('receive_id_type'),
          receive_id: body.receive_id,
          msg_type: body.msg_type,
          content: body.content,
        });
        return send(res, 200, { code: 0, msg: 'success', data: { message_id: `om_${messages.length}` } });
      }
      let m = p.match(/^\/open-apis\/contact\/v3\/users\/([^/]+)$/);
      if (m) {
        const u = USERS[m[1]];
        if (!u) return send(res, 200, { code: 41050, msg: 'user not found' });
        const { notInDirectory: _hidden, title: _title, ...pub } = u;
        return send(res, 200, { code: 0, data: { user: { open_id: m[1], ...pub } } });
      }
      m = p.match(/^\/open-apis\/contact\/v3\/departments\/([^/]+)$/);
      if (m) {
        const d = DEPTS[m[1]];
        if (!d) return send(res, 200, { code: 40003, msg: 'dept not found' });
        return send(res, 200, { code: 0, data: { department: { open_department_id: m[1], ...d } } });
      }
      if (p === '/open-apis/im/v1/chats') return send(res, 200, { code: 0, data: { items: [], has_more: false } });
      if (/^\/open-apis\/im\/v1\/chats\/[^/]+\/members$/.test(p)) {
        return send(res, 200, { code: 0, data: { items: [], has_more: false } });
      }
      return send(res, 404, { code: 404, msg: `fake-lark: không hỗ trợ ${req.method} ${p}` });
    }, delayMs);
  });
});

server.listen(PORT, () => console.log(`[fake-lark] listening on ${PORT}${WEBHOOK_URL ? ` — giao diện demo: http://localhost:${PORT}` : ''}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
