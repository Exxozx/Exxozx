'use strict';
/*
 * Quick setup imports: menu or ingredients from a spreadsheet (CSV, Excel) – or a menu photo,
 * which the Muratab server reads with Claude. Everything is previewed before it is saved.
 */
const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
const TEMPLATES = {
  menu: 'name,category,price,description,ingredients\nChicken Machboos,Mains,45,Spiced rice with chicken,"Rice 0.2; Chicken 0.25"\nKarak Tea,Drinks,8,,\n',
  ingredients: 'name,unit,category,shelf life,quantity,barcode\nRice,kg,Dry Goods,365,40,6291000012345\nChicken,kg,Meat,3,12,\n',
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(t('Could not load the Excel reader – save the sheet as CSV and try again')));
    document.head.appendChild(s);
  });
}

/** Read a picked file into rows of { header: value }. */
async function readSheet(file) {
  if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
    await loadScript(XLSX_URL);
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
  }
  return api('POST', '/api/import/csv', { text: await file.text() });
}

function previewTable(rows) {
  const head = Object.keys(rows[0] || {}).slice(0, 6);
  return `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.slice(0, 6).map((r) => `<tr>${head.map((h) => `<td>${esc(r[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <span class="sub muted">${t('{n} rows found', { n: rows.length })}${rows.length > 6 ? ` · ${t('showing the first 6')}` : ''}</span>`;
}

/** kind: 'menu' | 'ingredients' */
function openImport(kind, { onDone } = {}) {
  let rows = null;
  const photo = kind === 'menu';
  const paint = () => {
    $('#modalForm').innerHTML = `<h2>${t(kind === 'menu' ? 'Import your menu' : 'Import your ingredients')}</h2>
      <p class="muted" style="margin:0">${t(kind === 'menu' ? 'Upload the spreadsheet you already have – Excel or CSV. Columns are found by name (English or Arabic): name, category, price, and optionally description and ingredients.' : 'Upload a spreadsheet with name, unit, category, shelf life, quantity on hand and barcode – only the name is required.')}</p>
      <div class="actions">
        <label class="btn primary">${t('Choose spreadsheet')}<input type="file" id="sheetFile" accept=".csv,.xlsx,.xls,.ods,text/csv" hidden></label>
        ${photo ? `<label class="btn">${t('Upload a menu photo')}<input type="file" id="photoFile" accept="image/png,image/jpeg,image/webp" hidden></label>` : ''}
        <button type="button" class="btn sm" id="showTpl">${t('See an example')}</button>
      </div>
      <div id="tpl" hidden><pre class="payload mono">${esc(TEMPLATES[kind])}</pre></div>
      ${rows ? previewTable(rows) : ''}
      ${rows && kind === 'menu' ? `<label class="check"><input type="checkbox" name="replace"> ${t('Replace the current menu (otherwise dishes are added or updated by name)')}</label>` : ''}
      ${kind === 'ingredients' && rows ? `<span class="sub muted">${t('Quantities are saved for {b}.', { b: esc(branchName(state.branchId)) })}</span>` : ''}
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary" ${rows ? '' : 'disabled'}>${t('Import')}</button></div>`;
    const form = $('#modalForm');
    $('#showTpl', form).addEventListener('click', () => { $('#tpl', form).hidden = !$('#tpl', form).hidden; });
    $('#sheetFile', form).addEventListener('change', async (e) => {
      try { rows = await readSheet(e.target.files[0]); if (!rows.length) throw new Error(t('That file has no rows')); paint(); } catch (err) { toast(err.message, true); }
    });
    $('#photoFile', form)?.addEventListener('change', async (e) => {
      try {
        toast(t('Reading the menu…'));
        const image = await resizeImage(e.target.files[0], { max: 2000, type: 'image/jpeg', limit: 4.5 * 1024 * 1024 });
        const r = await api('POST', '/api/import/menu-photo', { image });
        rows = r.rows;
        if (!rows.length) throw new Error(t('No dishes found in that photo'));
        paint();
      } catch (err) { toast(err.message, true); }
    });
  };
  modal('', async (d) => {
    const r = await api('POST', `/api/import/${kind}`, { rows, replace: d.replace === 'on', branchId: state.branchId });
    await refreshRefs();
    toast(t('{n} imported ({c} new, {u} updated)', { n: r.imported, c: r.created, u: r.updated }) + (r.withoutRecipe ? ` · ${t('{n} dishes still need a recipe', { n: r.withoutRecipe })}` : ''));
    onDone?.(r);
  }, { wide: true });
  paint();
}
