/**
 * CSV export safety: spreadsheet-formula neutralising for free text, and a
 * Content-Disposition header that survives a non-Latin filename.
 *
 *   npx tsx scripts/test-csv-safety.ts
 */
import { csvDownloadHeaders, escapeCsvValue, neutralizeFormula } from '../lib/reports/csv'

let pass = 0,
  fail = 0
const check = (l: string, c: boolean, detail?: unknown) => {
  console.log(`${c ? '✓' : '✗ FAIL'}  ${l}`)
  if (!c && detail !== undefined) console.log('   ', detail)
  if (c) pass++
  else fail++
}

console.log('── neutralizeFormula ──')
for (const bad of ['=SUM(A1)', '+91 98765', '-1+1', '@cmd', '  =1+1', '\t=1', '\r=1', "=HYPERLINK(\"http://x\",\"y\")"]) {
  check(`prefixes ${JSON.stringify(bad)}`, neutralizeFormula(bad) === `'${bad}`)
}
for (const ok of ['Asha', 'Night shift', 'a=b', 'Mid-shift', 'call me @ 5', '', '₹ coffee', 'अनिल']) {
  check(`leaves ${JSON.stringify(ok)} alone`, neutralizeFormula(ok) === ok)
}
check('null and undefined pass through', neutralizeFormula(null) === null && neutralizeFormula(undefined) === undefined)
check('a guarded value is still CSV-quoted when it must be', escapeCsvValue(neutralizeFormula('=A,B')) === `"'=A,B"`)

console.log('\n── csvDownloadHeaders ──')
const plain = csvDownloadHeaders('roster-Main-2027-01-01-to-2027-01-07.csv')
check('an ASCII name is unchanged and has no filename*', plain['Content-Disposition'] === 'attachment; filename="roster-Main-2027-01-01-to-2027-01-07.csv"')

for (const name of ['roster-अनिल-शाखा-2027-01-01.csv', 'roster-上海-1.csv', 'roster-Café-1.csv', 'roster-😀-1.csv']) {
  let h: Record<string, string> | null = null
  let threw = false
  try {
    h = csvDownloadHeaders(name)
    new Response('x', { headers: h }) // throws on a non-Latin1 header value
  } catch {
    threw = true
  }
  const d = h?.['Content-Disposition'] ?? ''
  check(`${name}: Response builds without throwing`, !threw)
  check(`${name}: the header is pure printable ASCII`, /^[\x20-\x7e]+$/.test(d), d)
  check(`${name}: carries the UTF-8 name in filename*`, d.includes("filename*=UTF-8''") && decodeURIComponent(d.split("filename*=UTF-8''")[1]) === name, d)
}

const hostile = csvDownloadHeaders('a"b\c;d\r\nSet-Cookie: x=1.csv')
const hd = hostile['Content-Disposition']
check('quotes, backslashes, semicolons and CR/LF cannot break out of the header', !/[\r\n]/.test(hd) && (hd.match(/"/g) ?? []).length === 2 && !hd.slice(hd.indexOf('filename="') + 10, hd.lastIndexOf('"')).includes(';'), hd)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
