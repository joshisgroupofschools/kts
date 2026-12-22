import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/utils/googleSheetsScript.ts', import.meta.url), 'utf8');
const deployed = await readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const marker = 'export const GOOGLE_APPS_SCRIPT_CODE = `';
const start = source.indexOf(marker);
const end = source.lastIndexOf('`;');

if (start < 0 || end <= start) throw new Error('Could not locate the in-app Apps Script copy.');

const embedded = Function(`return \`${source.slice(start + marker.length, end)}\`;`)();
// Template literals normalize source line endings to LF. Code.gs may be checked
// out with CRLF on Windows, so compare the actual script content consistently.
if (embedded !== deployed.replace(/\r\n/g, '\n')) {
  throw new Error('The Apps Script in the setup screen differs from apps-script/Code.gs. Run npm run export:apps-script to sync it.');
}

console.log('Apps Script deployment source and in-app setup copy are in sync.');
