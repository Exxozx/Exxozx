'use strict';
/**
 * E-invoicing readiness for supplier (purchase) invoices.
 *
 * The UAE is moving to mandatory e-invoicing over Peppol: invoices travel as structured XML
 * in the PINT AE format through Accredited Service Providers (ASPs). Muratab keeps every
 * supplier invoice as structured data (TRNs, VAT, lines), matches it against the purchase
 * order and delivery (three-way match), and can read and write PINT AE-style UBL 2.1 XML.
 *
 * IMPORTANT: field choices follow the public PINT AE outline (UBL 2.1 Invoice). The exact
 * mandatory fields (reported as 51) and identifiers must be validated against the Ministry of
 * Finance specification and your ASP before going live. The XML code is isolated in this file.
 */
const { round } = require('./util');

const VAT_RATE = 5;
const CUSTOMIZATION_ID = 'urn:peppol:pint:billing-1@ae-1'; // check against the published PINT AE specification
const PROFILE_ID = 'urn:peppol:bis:billing';

const validTRN = (s) => /^\d{15}$/.test(String(s || '').replace(/\s/g, ''));
const cleanTRN = (s) => String(s || '').replace(/\s/g, '');

function totals(lines) {
  let net = 0;
  let vat = 0;
  for (const l of lines) {
    const ln = round(l.qty * l.unitPrice, 2);
    net += ln;
    vat += round((ln * (l.vatRate ?? VAT_RATE)) / 100, 2);
  }
  return { net: round(net, 2), vat: round(vat, 2), gross: round(net + vat, 2) };
}

/** Three-way match: invoice vs purchase order (ordered and received quantities, agreed prices). */
function match(invoice, po) {
  if (!po) return { status: 'unmatched', issues: [{ code: 'NO_PO', text: 'No purchase order linked' }] };
  const issues = [];
  if (po.status !== 'received') issues.push({ code: 'NOT_RECEIVED', text: 'Goods not marked as received yet' });
  const poLines = new Map(po.lines.map((l) => [l.ingredientId, l]));
  for (const l of invoice.lines) {
    const p = l.ingredientId ? poLines.get(l.ingredientId) : null;
    if (!p) { issues.push({ code: 'NOT_ON_PO', item: l.description, text: `${l.description}: not on the purchase order` }); continue; }
    if (Math.abs(l.qty - p.qty) > Math.max(0.01, p.qty * 0.02)) issues.push({ code: 'QTY', item: l.description, invoiced: l.qty, expected: p.qty, text: `${l.description}: invoiced ${l.qty}, ordered ${p.qty}` });
    if (Math.abs(l.unitPrice - p.unitPrice) > Math.max(0.01, p.unitPrice * 0.02)) issues.push({ code: 'PRICE', item: l.description, invoiced: l.unitPrice, expected: p.unitPrice, text: `${l.description}: invoiced ${l.unitPrice}, agreed ${p.unitPrice}` });
  }
  for (const p of po.lines) if (!invoice.lines.some((l) => l.ingredientId === p.ingredientId)) issues.push({ code: 'MISSING', item: p.ingredientId, text: `${p.ingredientId}: on the purchase order but not invoiced` });
  return { status: issues.length ? 'discrepancy' : 'matched', issues };
}

/** Checks a tax invoice needs before it can be approved (subset of the PINT AE rules). */
function validate(inv) {
  const errors = [];
  if (!inv.invoiceNumber) errors.push('Invoice number is missing');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inv.issueDate || '')) errors.push('Issue date is missing');
  if (!validTRN(inv.supplier?.trn)) errors.push("Supplier's TRN must be 15 digits");
  if (!validTRN(inv.buyer?.trn)) errors.push("Your restaurant's TRN must be 15 digits (add it in E-invoicing → Tax details)");
  if (!inv.lines?.length) errors.push('Invoice has no lines');
  const t = totals(inv.lines || []);
  if (inv.declaredTotal != null && Math.abs(inv.declaredTotal - t.gross) > 0.05) errors.push(`Invoice total ${inv.declaredTotal} does not add up (lines + VAT = ${t.gross})`);
  return errors;
}

// ---------- UBL 2.1 / PINT AE XML ----------
const x = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const amt = (n) => Number(n).toFixed(2);

function party(tag, p) {
  return `  <cac:${tag}>
    <cac:Party>
      <cbc:EndpointID schemeID="0235">${x(p.endpointId || p.trn)}</cbc:EndpointID>
      <cac:PartyName><cbc:Name>${x(p.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress><cbc:CityName>${x(p.city || '')}</cbc:CityName><cac:Country><cbc:IdentificationCode>AE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
      <cac:PartyTaxScheme><cbc:CompanyID>${x(p.trn)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>${x(p.legalName || p.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:${tag}>`;
}

function toUBL(inv) {
  const t = totals(inv.lines);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>${CUSTOMIZATION_ID}</cbc:CustomizationID>
  <cbc:ProfileID>${PROFILE_ID}</cbc:ProfileID>
  <cbc:ID>${x(inv.invoiceNumber)}</cbc:ID>
  <cbc:IssueDate>${x(inv.issueDate)}</cbc:IssueDate>
${inv.dueDate ? `  <cbc:DueDate>${x(inv.dueDate)}</cbc:DueDate>\n` : ''}  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${x(inv.currency || 'AED')}</cbc:DocumentCurrencyCode>
${inv.poNumber ? `  <cac:OrderReference><cbc:ID>${x(inv.poNumber)}</cbc:ID></cac:OrderReference>\n` : ''}${party('AccountingSupplierParty', inv.supplier)}
${party('AccountingCustomerParty', inv.buyer)}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.vat)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.net)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.vat)}</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${VAT_RATE}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.net)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.net)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.gross)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${x(inv.currency || 'AED')}">${amt(t.gross)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${inv.lines.map((l, i) => `  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${x(l.unitCode || 'C62')}">${l.qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${x(inv.currency || 'AED')}">${amt(l.qty * l.unitPrice)}</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>${x(l.description)}</cbc:Name>${l.ingredientId ? `<cac:SellersItemIdentification><cbc:ID>${x(l.ingredientId)}</cbc:ID></cac:SellersItemIdentification>` : ''}<cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${l.vatRate ?? VAT_RATE}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${x(inv.currency || 'AED')}">${l.unitPrice}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`).join('\n')}
</Invoice>
`;
}

/** Minimal XML reader (elements, attributes, text) – enough for UBL invoices, no external parser. */
function parseXml(src) {
  const root = { name: '#root', children: [], attrs: {}, text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/)?([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g;
  const unesc = (s) => s.replace(/&(lt|gt|amp|quot|apos);/g, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e]));
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[3]) {
      const name = m[3].replace(/^.*:/, ''); // drop namespace prefixes
      if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
      const attrs = {};
      for (const a of (m[4] || '').matchAll(/([\w.:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^.*:/, '')] = unesc(a[3] ?? a[4]);
      const el = { name, attrs, children: [], text: '' };
      top.children.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6] && m[0][0] !== '<') top.text += unesc(m[6]);
  }
  return root;
}
const kid = (el, ...path) => path.reduce((e, n) => e?.children.find((c) => c.name === n), el);
const kids = (el, n) => el?.children.filter((c) => c.name === n) || [];
const txt = (el, ...path) => kid(el, ...path)?.text.trim() || '';

function partyFrom(el) {
  const p = kid(el, 'Party');
  return {
    name: txt(p, 'PartyName', 'Name'), legalName: txt(p, 'PartyLegalEntity', 'RegistrationName'),
    trn: cleanTRN(txt(p, 'PartyTaxScheme', 'CompanyID')), endpointId: txt(p, 'EndpointID'), city: txt(p, 'PostalAddress', 'CityName'),
  };
}

/** Read a UBL 2.1 invoice (PINT AE or Peppol BIS) into Muratab's invoice shape. */
function fromUBL(xml) {
  const doc = kid(parseXml(String(xml)), 'Invoice');
  if (!doc) throw Object.assign(new Error('This is not a UBL invoice (no <Invoice> element)'), { status: 400 });
  const currency = txt(doc, 'DocumentCurrencyCode') || 'AED';
  return {
    invoiceNumber: txt(doc, 'ID'), issueDate: txt(doc, 'IssueDate'), dueDate: txt(doc, 'DueDate'), currency,
    customizationId: txt(doc, 'CustomizationID'), poNumber: txt(doc, 'OrderReference', 'ID'),
    supplier: partyFrom(kid(doc, 'AccountingSupplierParty')), buyer: partyFrom(kid(doc, 'AccountingCustomerParty')),
    lines: kids(doc, 'InvoiceLine').map((l) => ({
      description: txt(l, 'Item', 'Name'), ingredientId: txt(l, 'Item', 'SellersItemIdentification', 'ID') || null,
      qty: Number(txt(l, 'InvoicedQuantity')), unitCode: kid(l, 'InvoicedQuantity')?.attrs.unitCode || 'C62',
      unitPrice: Number(txt(l, 'Price', 'PriceAmount')), vatRate: Number(txt(l, 'Item', 'ClassifiedTaxCategory', 'Percent') || VAT_RATE),
    })),
    declaredTotal: Number(txt(doc, 'LegalMonetaryTotal', 'PayableAmount') || NaN) || null,
  };
}

/** Phases as announced publicly (check the Ministry of Finance for the latest). */
const TIMELINE = [
  { date: '2026-07-01', text: 'Pilot / voluntary phase' },
  { date: '2027-01-01', text: 'Mandatory for businesses with annual revenue of AED 50 million or more' },
  { date: '2027-03-31', text: 'Other businesses: appoint an Accredited Service Provider (reported deadline)' },
  { date: '2027-07-01', text: 'Mandatory for businesses under AED 50 million (reported)' },
];

const UNIT_CODES = { kg: 'KGM', g: 'GRM', L: 'LTR', ml: 'MLT', pcs: 'C62', dozen: 'DZN', case: 'CS', bottle: 'BO' };

module.exports = { VAT_RATE, CUSTOMIZATION_ID, validTRN, cleanTRN, totals, match, validate, toUBL, fromUBL, parseXml, TIMELINE, UNIT_CODES };
