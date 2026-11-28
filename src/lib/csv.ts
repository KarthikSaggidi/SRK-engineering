import { AppError } from './errors';
export function parseCSV(text: string): Record<string, string>[] {
  if (text.length > 2_000_000) throw new AppError('CSV exceeds 2 MB.');
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ',' && !quoted) {
      row.push(value);
      value = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(value);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      value = '';
    } else value += c;
  }
  if (quoted) throw new AppError('CSV contains an unclosed quote.');
  row.push(value);
  if (row.some((v) => v.trim())) rows.push(row);
  const headers = rows.shift()?.map((v) => v.trim()) ?? [];
  if (!headers.includes('name') || new Set(headers).size !== headers.length)
    throw new AppError('CSV requires a unique name column and unique column headings.');
  if (rows.length > 1000) throw new AppError('Import at most 1,000 records at a time.');
  return rows.map((row, i) => {
    if (row.length !== headers.length)
      throw new AppError(`CSV row ${i + 2} has an incorrect number of columns.`);
    return Object.fromEntries(headers.map((key, j) => [key, row[j]]));
  });
}
