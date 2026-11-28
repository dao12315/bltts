import {
  config,
  createAccount,
  hashPassword,
  HttpError,
  inviteAccepted,
  isConfigured,
  issueToken,
  normalizeUsername,
  NOT_CONFIGURED_MESSAGE,
  passwordProblem,
  readJsonBody,
  sendJson,
} from './_lib.js';

/**
 * POST /api/register  { user, pass, invite? } → { user, token }
 * Creates the account in Supabase and signs it in. When BOLAC_INVITE_CODE is set the matching code is required.
 */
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
  if (!inviteAccepted(cfg, body?.invite)) {
    return sendJson(res, 403, { error: 'Cần mã mời hợp lệ để đăng ký.', needInvite: true });
  }
  const user = normalizeUsername(body?.user);
  if (!user) {
    return sendJson(res, 400, { error: 'Tên tài khoản 3–32 ký tự, chỉ gồm chữ không dấu, số, "_" hoặc "-".' });
  }
  const problem = passwordProblem(body?.pass);
  if (problem) return sendJson(res, 400, { error: problem });
  try {
    await createAccount(cfg, user, await hashPassword(body.pass));
    return sendJson(res, 201, { user, token: issueToken(cfg, user) });
  } catch (err) {
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    console.error('[cloud-register]', err);
    return sendJson(res, 502, { error: 'Không tạo được tài khoản trên Supabase, thử lại sau.' });
  }
}
