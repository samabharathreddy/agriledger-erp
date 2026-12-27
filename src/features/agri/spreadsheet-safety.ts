/** Spreadsheet formula/command injection guard for CSV exports. Keep real
 * numeric values as numbers; prefix suspicious user-entered text. */
export function safeCsvCell(value:unknown):string{
 const raw=value==null?"":String(value);
 const formula=typeof value!=="number"&&(/^[\s\u0000-\u001f\u007f\uFEFF]*[=+\-@＝＋－＠]/u.test(raw)||/^[\t\r\n\u0000]/u.test(raw));
 const safe=formula?"'"+raw:raw;
 return '"'+safe.replace(/"/g,'""')+'"';
}
