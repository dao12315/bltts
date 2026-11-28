import {
  config,
  isConfigured,
  NOT_CONFIGURED_MESSAGE,
  readJsonBody,
  readSave,
  sendJson,
  userFromRequest,
  validateBundle,
  writeSave,
} from './_lib.js';

/**
 * GET /api/save → { bundle, updatedAt } (bundle is null when the account has no save yet)
 * PUT /api/save   { bundle } → { updatedAt }
 * The save bundle includes the custom map list (RecordStore "BLTSCustomMaps"), so maps are stored with it.
 */
export default async function handler(req, res) {
  const cfg = config();
  if (!isConfigured(cfg)) return sendJson(res, 503, { error: NOT_CONFIGURED_MESSAGE });
  const user = userFromRequest(cfg, req);
  if (!user) return sendJson(res, 401, { error: 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.' });

  try {
    if (req.method === 'GET') {
      const saved = await readSave(cfg, user);
      return sendJson(res, 200, { bundle: saved?.bundle ?? null, updatedAt: saved?.updatedAt ?? null });
    }
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const problem = validateBundle(body?.bundle);
      if (problem) return sendJson(res, 400, { error: problem });
      const updatedAt = new Date().toISOString();
      await writeSave(cfg, user, body.bundle, updatedAt);
      return sendJson(res, 200, { updatedAt });
    }
    return sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('[cloud-save]', err);
    return sendJson(res, 502, { error: 'Không lưu/đọc được dữ liệu trên Supabase, thử lại sau.' });
  }
}
