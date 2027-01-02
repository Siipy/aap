// Photo and file storage in Dylan's own Amazon S3 bucket.
//   - The dashboard (dylanalcoy.com/admin) asks for a short-lived upload link, then the browser
//     sends the file straight to S3. The AWS keys never leave this function.
//   - gallery/  is public: photos and videos shown on the websites.
//   - clients/  is private: the client portal gets temporary links, and only for the files on the
//     project whose code was given.
//
// Deployed by .github/workflows/deploy-chat.yml with "Verify JWT" off, because clients
// have no login. Everything except the "gallery" action checks for an admin login itself.
//
// Secrets (Supabase > Edge Functions > Secrets), see S3-SETUP.md:
//   S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
//   S3_ENDPOINT  optional, only for testing against a local S3 server
import { AwsV4Signer } from 'npm:aws4fetch@1.0.20';

const env = (name: string) => (Deno.env.get(name) ?? '').trim();
const BUCKET = env('S3_BUCKET');
const REGION = env('S3_REGION');
const ACCESS_KEY = env('S3_ACCESS_KEY_ID');
const SECRET_KEY = env('S3_SECRET_ACCESS_KEY');
const SUPABASE_URL = env('SUPABASE_URL').replace(/\/$/, '');
const CONFIGURED = Boolean(BUCKET && REGION && ACCESS_KEY && SECRET_KEY);
const S3_BASE = env('S3_ENDPOINT')
  ? `${env('S3_ENDPOINT').replace(/\/$/, '')}/${BUCKET}/`
  : `https://${BUCKET}.s3.${REGION}.amazonaws.com/`;

const UPLOAD_SECONDS = 6 * 60 * 60;      // time to START an upload (or a retry); a slow one may run longer
const VIEW_SECONDS = 12 * 60 * 60;
const MAX_BYTES = 5 * 1024 ** 3;         // S3's limit for a single upload
const KEY_PATTERN = /^(gallery|clients\/[a-z0-9-]+)\/[a-z0-9][a-z0-9.-]*$/;

// Server key. Prefer the new-style secret key; the legacy service_role key stops working
// once legacy API keys are turned off.
function serverKey(): string {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}');
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === 'string' && key) return key;
  } catch { /* fall back below */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}
const SERVICE_KEY = serverKey();

const ALLOWED_ORIGINS = [
  'https://dylanalcoy.com',
  'https://www.dylanalcoy.com',
  'https://ascotphotography.uk',
  'https://www.ascotphotography.uk',
];

// ---------------- helpers ----------------
class UserError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function cors(origin: string | null): Record<string, string> {
  const ok = origin && (ALLOWED_ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return {
    'Access-Control-Allow-Origin': ok ? origin! : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
    Vary: 'Origin',
  };
}

async function db(path: string, init: RequestInit = {}) {
  const headers: Record<string, string> = { apikey: SERVICE_KEY, 'Content-Type': 'application/json' };
  if (SERVICE_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${SERVICE_KEY}`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// The same check the database uses for everything else in the dashboard, run as the caller.
async function isAdmin(req: Request): Promise<boolean> {
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer eyJ/.test(auth)) return false;           // publishable keys aren't logins
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey: req.headers.get('apikey') || SERVICE_KEY, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  });
  return res.ok && (await res.json()) === true;
}

// ---------------- S3 ----------------
const isKey = (v: unknown): v is string => typeof v === 'string' && KEY_PATTERN.test(v);
const isClientKey = (v: unknown): v is string => isKey(v) && v.startsWith('clients/');

const strictEncode = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const signingKeys = new Map<string, ArrayBuffer>();

async function signedUrl(method: string, key: string, seconds: number, query: Record<string, string> = {}, date = new Date()): Promise<string> {
  const url = new URL(S3_BASE + key);
  url.searchParams.set('X-Amz-Expires', String(seconds));
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const signed = await new AwsV4Signer({
    method, url: url.toString(), accessKeyId: ACCESS_KEY, secretAccessKey: SECRET_KEY, service: 's3', region: REGION,
    datetime: date.toISOString().replace(/[:-]|\.\d{3}/g, ''), signQuery: true, cache: signingKeys,
  }).sign();
  // Written out the way AWS spells it when checking the signature (a space is %20, not +).
  const params = [...signed.url.searchParams].map(([k, v]) => `${strictEncode(k)}=${strictEncode(v)}`).join('&');
  return `${signed.url.origin}${signed.url.pathname}?${params}`;
}

// Links are dated to the start of the hour, so opening the portal again within the hour
// gives the same links and the browser can reuse photos it already has.
function viewUrl(key: string, query: Record<string, string> = {}) {
  const hour = new Date();
  hour.setUTCMinutes(0, 0, 0);
  return signedUrl('GET', key, VIEW_SECONDS, query, hour);
}
function downloadUrl(key: string, name: string) {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return viewUrl(key, { 'response-content-disposition': `attachment; filename="${plain}"; filename*=UTF-8''${strictEncode(name)}` });
}

function newKey(folder: string, name: string): string {
  const dot = name.lastIndexOf('.');
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const stem = slug(dot > 0 ? name.slice(0, dot) : name).slice(0, 40) || 'file';
  const ext = dot > 0 ? slug(name.slice(dot + 1)).slice(0, 8) : '';
  return `${folder}/${crypto.randomUUID()}-${stem}${ext ? `.${ext}` : ''}`;
}

// ---------------- actions ----------------
// One file on a project, as the dashboard saves it in projects.delivery.
// Older photos have plain src/thumb links instead of S3 keys.
type DeliveryItem = {
  key?: string; webKey?: string | null; thumbKey?: string | null;
  kind?: string; name?: string; size?: number;
  title?: string; src?: string; thumb?: string | null;
};

async function clientGallery(code: unknown) {
  if (typeof code !== 'string' || !code.trim() || code.length > 40) throw new UserError('Code needed');
  const project = await db('rpc/get_project_by_code', { method: 'POST', body: JSON.stringify({ p_code: code }) });
  if (!project) throw new UserError('Project not found', 404);
  const delivery: DeliveryItem[] = Array.isArray(project.delivery) ? project.delivery : [];
  const items = await Promise.all(delivery.map(async (d) => {
    if (!d?.key) return d;
    if (!isClientKey(d.key)) return null;
    const view = isClientKey(d.webKey) ? d.webKey : d.key;
    return {
      title: d.title ?? '',
      kind: d.kind ?? 'file',
      name: d.name ?? 'file',
      size: d.size ?? 0,
      src: await viewUrl(view),
      thumb: isClientKey(d.thumbKey) ? await viewUrl(d.thumbKey) : null,
      download: await downloadUrl(d.key, d.name || 'file'),
    };
  }));
  return { items: items.filter(Boolean) };
}

async function uploadLink(body: Record<string, unknown>) {
  const { folder, project, name, size } = body;
  if (typeof name !== 'string' || !name.trim()) throw new UserError('File name needed');
  if (typeof size !== 'number' || size <= 0) throw new UserError(`"${name}" is empty`);
  if (size > MAX_BYTES) throw new UserError(`"${name}" is over 5 GB, which is the most S3 takes in one upload`);
  let path = 'gallery';
  if (folder === 'clients') {
    if (typeof project !== 'string' || !/^[a-z0-9-]{8,64}$/.test(project)) throw new UserError('Project needed');
    path = `clients/${project}`;
  } else if (folder !== 'gallery') {
    throw new UserError('Unknown folder');
  }
  const key = newKey(path, name);
  return { key, uploadUrl: await signedUrl('PUT', key, UPLOAD_SECONDS), publicUrl: folder === 'gallery' ? S3_BASE + key : null };
}

async function viewLinks(keys: unknown) {
  if (!Array.isArray(keys)) throw new UserError('Keys needed');
  const urls: Record<string, string> = {};
  for (const key of keys.filter(isKey)) urls[key] = await viewUrl(key);
  return { urls };
}

async function removeFiles(keys: unknown) {
  if (!Array.isArray(keys)) throw new UserError('Keys needed');
  const failed: string[] = [];
  await Promise.all(keys.filter(isKey).map(async (key) => {
    const res = await fetch(await signedUrl('DELETE', key, 300), { method: 'DELETE' });
    await res.body?.cancel();
    if (!res.ok) failed.push(key);
  }));
  return { failed };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);

  let body: Record<string, unknown> = {};
  try { body = (await req.json()) ?? {}; } catch { /* handled as an unknown action */ }

  try {
    if (body.action !== 'gallery' && !(await isAdmin(req))) return reply({ error: 'Not allowed' }, 401);
    if (body.action === 'status') {
      return reply({ configured: CONFIGURED, bucket: BUCKET, region: REGION, publicBase: CONFIGURED ? S3_BASE : null });
    }
    if (!CONFIGURED) return reply({ error: 'S3 is not set up yet' }, 503);
    switch (body.action) {
      case 'gallery': return reply(await clientGallery(body.code));
      case 'upload': return reply(await uploadLink(body));
      case 'view': return reply(await viewLinks(body.keys));
      case 'remove': return reply(await removeFiles(body.keys));
      default: return reply({ error: 'Unknown action' }, 400);
    }
  } catch (e) {
    if (e instanceof UserError) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: 'Something went wrong' }, 500);
  }
});
