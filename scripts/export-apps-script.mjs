import { readFile, writeFile } from 'node:fs/promises';

const sourcePath = new URL('../src/utils/googleSheetsScript.ts', import.meta.url);
const backendPath = new URL('../apps-script/Code.gs', import.meta.url);
const source = await readFile(sourcePath, 'utf8');
const code = await readFile(backendPath, 'utf8');
const startMarker = 'export const GOOGLE_APPS_SCRIPT_CODE = `';
const start = source.indexOf(startMarker);
const end = source.lastIndexOf('`;');

if (start < 0 || end < 0 || end <= start) {
  throw new Error('Unable to locate GOOGLE_APPS_SCRIPT_CODE template.');
}

// Code.gs is the deployed backend source of truth. Escape its contents so the
// in-app copy/paste setup guide always contains the same version.
const templateBody = code
  .replaceAll('\\', '\\\\')
  .replaceAll('`', '\\`')
  .replaceAll('${', '\\${');
const updatedSource = source.slice(0, start + startMarker.length) + templateBody + source.slice(end);
await writeFile(sourcePath, updatedSource, 'utf8');
