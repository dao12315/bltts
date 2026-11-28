import { checkPassword, config, isConfigured, issueToken, readJsonBody, sendJson } from './_lib.js';

/** POST /api/login  { user, pass } → { user, token } */
export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const cfg = config();
  if (!isConfigured(cfg)) {
    return sendJson(res, 503, { error: 'Server chưa cấu hình lưu trữ online (BOLAC_ACCOUNTS, GITHUB_TOKEN).' });
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: 'Dữ liệu gửi lên không hợp lệ.' });
  }
  const user = typeof body?.user === 'string' ? body.user.trim() : '';
  const pass = typeof body?.pass === 'string' ? body.pass : '';
  if (!checkPassword(cfg, user, pass)) {
    return sendJson(res, 401, { error: 'Sai tài khoản hoặc mật khẩu.' });
  }
  return sendJson(res, 200, { user, token: issueToken(cfg, user) });
}
