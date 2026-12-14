// Fetch wrapper for the device REST API. 401 → reload so the browser shows its basic-auth prompt.
export async function api(path, body) {
  const init = { cache: 'no-store' };
  if (body !== undefined) {
    init.method = 'POST';
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  let r;
  try {
    r = await fetch(path, init);
  } catch {
    throw new Error('Device unreachable');
  }
  if (r.status === 401) {
    location.reload();
    throw new Error('Authentication required');
  }
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!r.ok || (data && data.ok === false)) {
    throw new Error((data && data.error) || `HTTP ${r.status}`);
  }
  return data;
}

export const get = (path) => api(path);
export const post = (path, body = {}) => api(path, body);

// Code library helpers.
export const saveCode = (body) => post('/api/codes', body);
export const testCode = (body) => post('/api/codes/send', body);
