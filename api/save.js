import {
  config,
  isConfigured,
  readDataFile,
  readJsonBody,
  savePath,
  sendJson,
  userFromRequest,
  validateBundle,
  writeDataFile,
} from './_lib.js';

/**
 * GET /api/save → { bundle, updatedAt } (bundle is null when the account has no save yet)
 * PUT /api/save   { bundle } → { updatedAt }
 * The save bundle includes the custom map list (RecordStore "BLTSCustomMaps"), so maps are committed with it.
 */
export default async function handler(req, res) {
  const cfg = config();
  if (!isConfigured(cfg)) {
    return sendJson(res, 503, { error: 'Server chưa cấu hình lưu trữ online (BOLAC_ACCOUNTS, GITHUB_TOKEN).' });
  }
  const user = userFromRequest(cfg, req);
  if (!user) return sendJson(res, 401, { error: 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.' });

  try {
    if (req.method === 'GET') {
      const file = await readDataFile(cfg, savePath(user));
      return sendJson(res, 200, { bundle: file?.json?.bundle ?? null, updatedAt: file?.json?.updatedAt ?? null });
    }
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const problem = validateBundle(body?.bundle);
      if (problem) return sendJson(res, 400, { error: problem });
      const updatedAt = new Date().toISOString();
      await writeDataFile(cfg, savePath(user), { user, updatedAt, bundle: body.bundle }, `save: ${user} ${updatedAt}`);
      return sendJson(res, 200, { updatedAt });
    }
    return sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('[cloud-save]', err);
    return sendJson(res, 502, { error: 'Không lưu/đọc được dữ liệu trên GitHub, thử lại sau.' });
  }
}
