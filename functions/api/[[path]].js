// ============================================================
// 节目报备系统 · Cloudflare Pages Functions 版
// 位置:仓库 /functions/api/[[path]].js,部署后走同域 /api/*
// 绑定:Pages 项目 → Settings → Functions → KV namespace bindings
//       变量名必须叫 SIGNUP(命名空间在 R2/KV 页面自建)
// 可选环境变量(加密):ADMIN_PASS,不设则默认 Project-20261231
//
// 接口:
//   GET  /api/status        公开,是否已截止
//   GET  /api/mine?deviceId 公开,查本设备提交的记录
//   POST /api/submit        公开,新提交(带 deviceId)
//   PUT  /api/submit/:id    公开,仅本设备且未被驳回可改
//   GET  /api/list          管理端
//   POST /api/ban/:id       管理端,驳回/恢复
//   POST /api/toggle        管理端,开启/截止报备
//   DELETE /api/delete/:id  管理端,删除
//   GET  /api/log           管理端,操作日志
// 管理端鉴权: Authorization: Bearer <密码>,操作人: X-Admin-Id 头
// ============================================================

const TYPES = ['歌曲', '舞蹈', '小品', '相声', '乐器演奏', '朗诵', '魔术', '其他'];
const DEFAULT_PASS = 'Project-20261231';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Id',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function cleanStr(s, max) {
  return String(s ?? '').trim().slice(0, max);
}

function validate(d) {
  const title = cleanStr(d.title, 30);
  if (!title) return ['节目名称不能为空', null];

  let type = cleanStr(d.type, 10);
  if (!TYPES.includes(type)) return ['节目类型不合法', null];
  let typeOther = '';
  if (type === '其他') {
    typeOther = cleanStr(d.typeOther, 20);
    if (!typeOther) return ['请填写具体的节目类型', null];
  }

  let performers = Array.isArray(d.performers) ? d.performers : [];
  performers = [...new Set(performers.map(Number))].filter(n => Number.isInteger(n) && n >= 1 && n <= 46);
  if (performers.length === 0) return ['请至少选择一位表演者(学号 1-46)', null];

  const duration = Number(d.duration);
  if (!(duration >= 0.5 && duration <= 30)) return ['预期时长需在 0.5-30 分钟之间', null];

  const hasMaterial = d.hasMaterial === true || d.hasMaterial === 'yes';
  let materialDetail = '';
  if (hasMaterial) {
    materialDetail = cleanStr(d.materialDetail, 300);
    if (!materialDetail) return ['有素材时请填写素材说明或网盘链接', null];
  }

  const deviceId = cleanStr(d.deviceId, 64);
  if (!deviceId) return ['缺少设备标识', null];

  return [null, {
    title, type, typeOther, performers, duration, hasMaterial,
    materialDetail, deviceId,
    props: cleanStr(d.props, 200),
    note: cleanStr(d.note, 500),
  }];
}

async function addLog(env, admin, action, detail) {
  const k = 'log_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  await env.SIGNUP.put(k, JSON.stringify({ at: new Date().toISOString(), admin, action, detail }));
}

const ID_OK = /^[a-z0-9]+$/;

async function handleRequest(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const url = new URL(request.url);
  const pass = env.ADMIN_PASS || DEFAULT_PASS;
  const authed = request.headers.get('Authorization') === 'Bearer ' + pass;
  const admin = cleanStr(request.headers.get('X-Admin-Id'), 20) || '未知';

  // ---- 报备状态(公开) ----
  if (url.pathname === '/api/status' && request.method === 'GET') {
    const m = await env.SIGNUP.get('meta_closed', 'json');
    return json({ ok: true, closed: !!(m && m.closed) });
  }

  // ---- 本设备记录(公开,靠 deviceId) ----
  if (url.pathname === '/api/mine' && request.method === 'GET') {
    const dev = cleanStr(url.searchParams.get('deviceId'), 64);
    if (!dev) return json({ ok: false, error: '缺少设备标识' }, 400);
    const list = await env.SIGNUP.list({ prefix: 'sub_' });
    const items = (await Promise.all(list.keys.map(k => env.SIGNUP.get(k.name, 'json'))))
      .filter(v => v && v.deviceId === dev)
      .map(({ deviceId, ua, ...rest }) => rest)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return json({ ok: true, items });
  }

  // ---- 新提交 ----
  if (url.pathname === '/api/submit' && request.method === 'POST') {
    let d;
    try { d = await request.json(); } catch { return json({ ok: false, error: '请求格式错误' }, 400); }

    if (cleanStr(d.website, 100)) return json({ ok: true, id: 'spam-sink' });

    const meta = await env.SIGNUP.get('meta_closed', 'json');
    if (meta && meta.closed) return json({ ok: false, error: '报备已截止,无法提交新节目' }, 403);

    const [err, rec] = validate(d);
    if (err) return json({ ok: false, error: err }, 400);

    // 10 分钟内同名同阵容防重
    const existing = await env.SIGNUP.list({ prefix: 'sub_' });
    const now = Date.now();
    for (const k of existing.keys) {
      const v = await env.SIGNUP.get(k.name, 'json');
      if (v && now - new Date(v.createdAt).getTime() < 10 * 60 * 1000 &&
          v.title === rec.title &&
          JSON.stringify(v.performers) === JSON.stringify(rec.performers)) {
        return json({ ok: false, error: '这个节目刚刚已经报过了,请勿重复提交' }, 409);
      }
    }

    const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
    await env.SIGNUP.put('sub_' + id, JSON.stringify({
      id, createdAt: new Date().toISOString(), updatedAt: null,
      ua: cleanStr(request.headers.get('User-Agent'), 200),
      banned: false, bannedBy: null, ...rec,
    }));
    return json({ ok: true, id });
  }

  // ---- 修改(仅本设备,未被驳回) ----
  if (url.pathname.startsWith('/api/submit/') && request.method === 'PUT') {
    const id = url.pathname.split('/').pop();
    if (!ID_OK.test(id)) return json({ ok: false, error: '非法 ID' }, 400);
    const old = await env.SIGNUP.get('sub_' + id, 'json');
    if (!old) return json({ ok: false, error: '记录不存在' }, 404);

    let d;
    try { d = await request.json(); } catch { return json({ ok: false, error: '请求格式错误' }, 400); }

    if (cleanStr(d.deviceId, 64) !== old.deviceId) {
      return json({ ok: false, error: '只能修改本设备提交的节目' }, 403);
    }
    if (old.banned) return json({ ok: false, error: '该节目已被管理员驳回,无法修改' }, 403);

    const [err, rec] = validate(d);
    if (err) return json({ ok: false, error: err }, 400);

    await env.SIGNUP.put('sub_' + id, JSON.stringify({
      ...old, ...rec, updatedAt: new Date().toISOString(),
    }));
    return json({ ok: true, id });
  }

  // ---- 以下均需管理密码 ----
  if (url.pathname === '/api/list' && request.method === 'GET') {
    if (!authed) return json({ ok: false, error: '管理密码错误' }, 401);
    const list = await env.SIGNUP.list({ prefix: 'sub_' });
    const items = (await Promise.all(list.keys.map(k => env.SIGNUP.get(k.name, 'json'))))
      .filter(Boolean)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const meta = await env.SIGNUP.get('meta_closed', 'json');
    return json({ ok: true, items, closed: !!(meta && meta.closed) });
  }

  if (url.pathname.startsWith('/api/ban/') && request.method === 'POST') {
    if (!authed) return json({ ok: false, error: '管理密码错误' }, 401);
    const id = url.pathname.split('/').pop();
    if (!ID_OK.test(id)) return json({ ok: false, error: '非法 ID' }, 400);
    const old = await env.SIGNUP.get('sub_' + id, 'json');
    if (!old) return json({ ok: false, error: '记录不存在' }, 404);
    let d = {};
    try { d = await request.json(); } catch {}
    const banned = d.banned !== false;
    await env.SIGNUP.put('sub_' + id, JSON.stringify({
      ...old, banned, bannedBy: banned ? admin : null,
    }));
    await addLog(env, admin, banned ? '驳回' : '恢复', old.title);
    return json({ ok: true, banned });
  }

  if (url.pathname === '/api/toggle' && request.method === 'POST') {
    if (!authed) return json({ ok: false, error: '管理密码错误' }, 401);
    const cur = await env.SIGNUP.get('meta_closed', 'json');
    const closed = !(cur && cur.closed);
    await env.SIGNUP.put('meta_closed', JSON.stringify({ closed, by: admin, at: new Date().toISOString() }));
    await addLog(env, admin, closed ? '截止报备' : '重新开放', '');
    return json({ ok: true, closed });
  }

  if (url.pathname.startsWith('/api/delete/') && request.method === 'DELETE') {
    if (!authed) return json({ ok: false, error: '管理密码错误' }, 401);
    const id = url.pathname.split('/').pop();
    if (!ID_OK.test(id)) return json({ ok: false, error: '非法 ID' }, 400);
    const old = await env.SIGNUP.get('sub_' + id, 'json');
    if (old) await addLog(env, admin, '删除', old.title);
    await env.SIGNUP.delete('sub_' + id);
    return json({ ok: true });
  }

  if (url.pathname === '/api/log' && request.method === 'GET') {
    if (!authed) return json({ ok: false, error: '管理密码错误' }, 401);
    const list = await env.SIGNUP.list({ prefix: 'log_' });
    const items = (await Promise.all(list.keys.map(k => env.SIGNUP.get(k.name, 'json'))))
      .filter(Boolean)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 50);
    return json({ ok: true, items });
  }

  // ---- RTC 信令(P2P 控制/调参通道) ----
  if (url.pathname === '/api/rtc/offer' && request.method === 'POST') {
    let d; try { d = await request.json(); } catch { return json({ ok: false, error: '格式错误' }, 400); }
    const code = cleanStr(d.code, 8);
    if (!/^\d{4}$/.test(code) || typeof d.sdp !== 'string' || d.sdp.length > 20000) return json({ ok: false, error: '参数错误' }, 400);
    await env.SIGNUP.put('rtc_o_' + code, JSON.stringify({ sdp: d.sdp }), { expirationTtl: 3600 });
    await env.SIGNUP.delete('rtc_a_' + code);
    for (const r of ['host', 'ctrl', 'tune']) await env.SIGNUP.delete('rtc_c_' + code + '_' + r);
    return json({ ok: true });
  }
  if (url.pathname === '/api/rtc/answer' && request.method === 'POST') {
    let d; try { d = await request.json(); } catch { return json({ ok: false, error: '格式错误' }, 400); }
    const code = cleanStr(d.code, 8);
    if (!/^\d{4}$/.test(code) || typeof d.sdp !== 'string') return json({ ok: false, error: '参数错误' }, 400);
    await env.SIGNUP.put('rtc_a_' + code, JSON.stringify({ sdp: d.sdp }), { expirationTtl: 3600 });
    return json({ ok: true });
  }
  if (url.pathname === '/api/rtc/cand' && request.method === 'POST') {
    let d; try { d = await request.json(); } catch { return json({ ok: false, error: '格式错误' }, 400); }
    const code = cleanStr(d.code, 8), role = cleanStr(d.role, 5);
    if (!/^\d{4}$/.test(code) || !['host', 'ctrl', 'tune'].includes(role)) return json({ ok: false, error: '参数错误' }, 400);
    const key = 'rtc_c_' + code + '_' + role;
    const arr = (await env.SIGNUP.get(key, 'json')) || [];
    arr.push(d.cand);
    await env.SIGNUP.put(key, JSON.stringify(arr.slice(-50)), { expirationTtl: 3600 });
    return json({ ok: true });
  }
  if (url.pathname === '/api/rtc/cand' && request.method === 'GET') {
    const code = cleanStr(url.searchParams.get('code'), 8), from = cleanStr(url.searchParams.get('from'), 5);
    const key = 'rtc_c_' + code + '_' + from;
    const arr = (await env.SIGNUP.get(key, 'json')) || [];
    if (arr.length) await env.SIGNUP.delete(key);
    return json({ ok: true, items: arr });
  }
  if (url.pathname === '/api/rtc' && request.method === 'GET') {
    const code = cleanStr(url.searchParams.get('code'), 8);
    const want = url.searchParams.get('want') === 'answer' ? 'rtc_a_' : 'rtc_o_';
    const v = await env.SIGNUP.get(want + code, 'json');
    return json({ ok: true, found: !!v, sdp: v ? v.sdp : null });
  }

  // ---- 调参:读公开,写需密码 ----
  if (url.pathname === '/api/tune' && request.method === 'GET') {
    const t = await env.SIGNUP.get('meta_tune', 'json');
    return json({ ok: true, values: (t && t.values) || {} });
  }
  if (url.pathname === '/api/tune' && request.method === 'POST') {
    if (!authed) return json({ ok: false, error: '需要管理员密码' }, 401);
    let d; try { d = await request.json(); } catch { return json({ ok: false, error: '格式错误' }, 400); }
    const vals = {};
    for (const k of ['snowCount', 'snowSpeed', 'transMs', 'transBlur', 'autoDelay']) {
      const v = Number(d.values && d.values[k]);
      if (isFinite(v)) vals[k] = Math.max(0, Math.min(5000, v));
    }
    await env.SIGNUP.put('meta_tune', JSON.stringify({ values: vals, at: new Date().toISOString() }));
    return json({ ok: true });
  }

  return json({ ok: false, error: 'Not Found' }, 404);
}

export async function onRequest(context) {
  return handleRequest(context.request, context.env);
}
