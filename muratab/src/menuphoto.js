'use strict';
/**
 * Read a photo of a printed menu with Claude (server only – needs ANTHROPIC_API_KEY).
 * Returns spreadsheet-style rows that go through the same import as a CSV, so the owner
 * always reviews the result before anything is saved.
 */
const PROMPT = `This is a photo of a restaurant menu. List every dish you can read.
Reply with JSON only: an array of objects with keys "name", "category", "price" (number, no currency) and "description" (short, may be empty).
Keep dish names exactly as printed (Arabic or English). Use the menu's own section headings as categories. Skip drinks only if the menu has no prices for them.`;

function createMenuPhotoReader({ apiKey, model = 'claude-sonnet-5-5', fetchImpl = fetch } = {}) {
  if (!apiKey) return null;
  return async function readMenuPhoto(dataUrl) {
    const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(String(dataUrl || ''));
    if (!m) throw Object.assign(new Error('Upload a PNG, JPEG or WebP photo'), { status: 400 });
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }, { type: 'text', text: PROMPT }] }],
      }),
    });
    if (!res.ok) throw Object.assign(new Error(`Could not read the photo (${res.status})`), { status: 502 });
    const body = await res.json();
    const text = (body.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1);
    let rows;
    try { rows = JSON.parse(json); } catch { throw Object.assign(new Error('Could not find any dishes in that photo'), { status: 422 }); }
    return rows.filter((r) => r && r.name).map((r) => ({ name: String(r.name), category: String(r.category || ''), price: String(r.price ?? ''), description: String(r.description || '') }));
  };
}

module.exports = { createMenuPhotoReader, PROMPT };
