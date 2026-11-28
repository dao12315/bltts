import {
  config,
  findPasswordHash,
  isConfigured,
  issueToken,
  normalizeUsername,
  NOT_CONFIGURED_MESSAGE,
  readJsonBody,
  sendJson,
  verifyPassword,
} from './_lib.js';

/** POST /api/login  { user, pass } → { user, token } */
export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const cfg = config();
  if (!isConfigured(cfg)) return sendJson(res, 503, { error: NOT_CONFIGURED_MESSAGE });
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: 'Dữ liệu gửi lên không hợp lệ.' });
  }
  const user = normalizeUsername(body?.user);
  try {
    const stored = user ? await findPasswordHash(cfg, user) : null;
    if (!(await verifyPassword(body?.pass ?? '', stored)) || !user) {
      return sendJson(res, 401, { error: 'Sai tài khoản hoặc mật khẩu.' });
    }
    return sendJson(res, 200, { user, token: issueToken(cfg, user) });
  } catch (err) {
    console.error('[cloud-login]', err);
    return sendJson(res, 502, { error: 'Không kết nối được Supabase, thử lại sau.' });
  }
}
