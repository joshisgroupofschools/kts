// A strict stand-in for the Google services. Like the real Sheets, a cell that is
// not set to text turns 007 into 7 and a date text into a Date.
import crypto from 'node:crypto';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const signed = (buffer) => [...buffer].map((v) => (v > 127 ? v - 256 : v));
class Sheet {
  rows = []; text = new Set();
  constructor(convert) { this.convert = convert; }
  cell(value, r, c) {
    if (value instanceof Date || typeof value !== 'string') return value ?? '';
    if (this.text.has(`${r},${c}`) || !this.convert) return value;
    if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
    if (/^\d{4}-\d\d-\d\d/.test(value)) return new Date(value);
    return value;
  }
  getDataRange() { return { getValues: () => (this.rows.length ? this.rows.map((row) => [...row]) : [['']]) }; }
  getLastColumn() { return this.rows[0]?.length || 0; }
  getLastRow() { return this.rows.length; }
  getRange(row, column, count = 1, width = 1) {
    const range = {
      getValues: () => Array.from({ length: count }, (_, r) => Array.from({ length: width }, (_, c) => this.rows[row - 1 + r]?.[column - 1 + c] ?? '')),
      setNumberFormat: (format) => { for (let r = 0; r < count; r++) for (let c = 0; c < width; c++) format === '@' && this.text.add(`${row - 1 + r},${column - 1 + c}`); return range; },
      setValues: (values) => { if (values.length !== count || values.some((v) => v.length !== width)) throw new Error('Wrong range size'); values.forEach((line, r) => { this.rows[row - 1 + r] ||= []; line.forEach((v, c) => { this.rows[row - 1 + r][column - 1 + c] = this.cell(v, row - 1 + r, column - 1 + c); }); }); return range; },
      setValue: (v) => range.setValues([[v]]), setFontWeight: () => range, setBackground: () => range, clearContent: () => range,
    };
    return range;
  }
  appendRow(row) { const r = this.rows.length; this.rows.push(row.map((v, c) => this.cell(v, r, c))); }
  deleteRow(row) { this.rows.splice(row - 1, 1); }
  setFrozenRows() {}
}

export function googleApp({ file, change = (s) => s, properties = {}, convert = false }) {
  const book = { tabs: new Map(), getSheetByName: (n) => book.tabs.get(n) || null, insertSheet: (n) => { const s = new Sheet(convert); book.tabs.set(n, s); return s; } };
  const props = new Map(Object.entries(properties)), cache = new Map(), quiet = { log() {}, error() {} };
  let held = false;
  const lock = { tryLock: () => { if (held) return false; held = true; return true; }, releaseLock: () => { held = false; } };
  let mine = false;
  const userLock = { tryLock: () => { if (mine) return false; mine = true; return true; }, releaseLock: () => { mine = false; } };
  const html = (body) => ({ kind: 'html', body, getContent: () => body, setTitle() { return this; } });
  const context = {
    console: quiet,
    SpreadsheetApp: { openById: (id) => { if (!id) throw new Error('No sheet'); return book; }, flush() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (body) => ({ kind: 'text', getContent: () => body, setMimeType() { return this; } }) },
    HtmlService: { createHtmlOutput: html },
    LockService: { getScriptLock: () => lock, getUserLock: () => userLock },
    CacheService: { getScriptCache: () => {
      const get = (k) => { const v = cache.get(k); return v && v.until > Date.now() ? v.text : null; };
      const put = (k, text, s = 600) => { if (Buffer.byteLength(text) > 100000) throw new Error('Argument too large'); cache.set(k, { text: String(text), until: Date.now() + s * 1000 }); };
      return { get, put, remove: (k) => cache.delete(k), getAll: (ks) => Object.fromEntries(ks.filter((k) => get(k) !== null).map((k) => [k, get(k)])), putAll: (o, s) => Object.entries(o).forEach(([k, v]) => put(k, v, s)) };
    } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    Session: { getActiveUser: () => ({ getEmail: () => '' }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256', SHA_512: 'sha512' }, Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(),
      computeDigest: (kind, value) => signed(crypto.createHash(kind).update(value).digest()),
      computeHmacSha256Signature: (value, key) => signed(crypto.createHmac('sha256', key).update(value).digest()),
      base64EncodeWebSafe: (value) => Buffer.from(value).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: (value) => signed(Buffer.from(value, 'base64url')),
      newBlob: (value) => ({ getDataAsString: () => Buffer.from(value.map((v) => v & 255)).toString() }),
      formatDate: (date, zone, format) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map((x) => [x.type, x.value])); return format.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute); },
    },
  };
  vm.runInNewContext(change(readFileSync(file, 'utf8')), context);
  return { context, book, props, cache };
}
