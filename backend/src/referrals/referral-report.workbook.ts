import ExcelJS from 'exceljs'
import type { ReferralWithDriver } from './referrals.repository'
import {
  adminVerdict,
  totalVerdict,
  driverAccounts,
  driverName,
  driverVerdict,
  executedJob,
  driverMatches,
  periodLabel,
  roleLabel,
  sentJob,
  sourceLabel,
  statusLabel,
  type DriverAccount,
  type JobRow,
  type ReferralReportScope,
} from './referral-report'

const MONEY = '#,##0'
/** The headline each sheet opens with — larger than its own title on purpose */
const TOTAL_SIZE = 18
const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14304F' } }
const STATE_COLORS: Record<JobRow['state'], string> = { paid: 'FF1E7B3C', open: 'FFC0392B', 'no-amount': 'FF8A8F98' }

const JOB_COLUMNS = [
  { header: 'Ամսաթիվ', width: 22 },
  { header: 'Որտեղից → Ուր', width: 36 },
  { header: 'Աղբյուր', width: 11 },
  { header: 'Պատվերի գումար, ֏', width: 16 },
  { header: 'Վճարելիք, ֏', width: 16 },
  { header: 'Կարգավիճակ', width: 22 },
]

function headerRow(sheet: ExcelJS.Worksheet, values: string[]): void {
  const row = sheet.addRow(values)
  row.height = 32
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  row.alignment = { wrapText: true, vertical: 'middle' }
  row.eachCell((cell) => (cell.fill = HEADER_FILL))
}

/** Printed or saved as PDF, the sheet fits one page wide */
function newSheet(workbook: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  return workbook.addWorksheet(name, {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
}

function title(sheet: ExcelJS.Worksheet, text: string, size = 14): void {
  sheet.addRow([text]).font = { bold: true, size }
}

function scopeRows(sheet: ExcelJS.Worksheet, scope: ReferralReportScope): void {
  sheet.addRow(['Ժամանակահատված', periodLabel(scope)])
  sheet.addRow(['Կարգավիճակ', statusLabel(scope)])
  const source = sourceLabel(scope)
  if (source) sheet.addRow(['Աղբյուր', source])
  const role = roleLabel(scope)
  if (role) sheet.addRow(['Միայն', role])
  sheet.addRow([])
}

function jobTable(sheet: ExcelJS.Worksheet, heading: string, dueLabel: string, jobs: JobRow[]): void {
  title(sheet, heading, 12)
  headerRow(sheet, JOB_COLUMNS.map((column, index) => (index === 4 ? dueLabel : column.header)))
  for (const job of jobs) {
    const row = sheet.addRow([job.sentAt, job.route, job.source, job.orderAmount, job.due, job.status])
    row.getCell(4).numFmt = MONEY
    row.getCell(5).numFmt = MONEY
    row.getCell(6).font = { bold: true, color: { argb: STATE_COLORS[job.state] } }
  }
  sheet.addRow([])
}

function moneyLine(sheet: ExcelJS.Worksheet, label: string, amount: number, bold = false): void {
  const row = sheet.addRow([label, '', '', '', amount])
  row.getCell(5).numFmt = MONEY
  row.font = { bold, size: bold ? 13 : 11 }
}

/** Unique, at most 31 characters, none of the characters Excel refuses in a sheet name */
function sheetName(name: string, taken: Set<string>): string {
  const base = name.replace(/[\\/*?:[\]]/g, ' ').trim().slice(0, 28) || 'Վարորդ'
  let candidate = base
  for (let n = 2; taken.has(candidate); n++) candidate = `${base} ${n}`
  taken.add(candidate)
  return candidate
}

/** One sheet per driver, written so it can be sent to him as it is */
function driverSheet(workbook: ExcelJS.Workbook, account: DriverAccount, scope: ReferralReportScope, taken: Set<string>): void {
  const sheet = newSheet(workbook, sheetName(driverName(account.driver), taken))
  sheet.columns = JOB_COLUMNS.map(({ width }) => ({ width }))
  title(sheet, driverName(account.driver), 16)
  sheet.addRow([account.driver.phone])
  sheet.addRow([])
  title(sheet, `Արդյունք՝ ${driverVerdict(account.owesAdmin, account.adminOwes)}`, TOTAL_SIZE)
  sheet.addRow([])
  scopeRows(sheet, scope)

  if (account.executed.length) {
    jobTable(sheet, 'Ադմինը ուղարկել է քեզ', 'Վճարելիք ադմինին, ֏', account.executed.map(executedJob))
  }
  if (account.sent.length) {
    jobTable(sheet, 'Դու ուղարկել ես ադմինին', 'Քո բաժինը, ֏', account.sent.map(sentJob))
  }

  if (account.executed.length) moneyLine(sheet, 'Դու պետք է վճարես ադմինին, ֏', account.owesAdmin)
  if (account.sent.length) moneyLine(sheet, 'Ադմինը պետք է վճարի քեզ, ֏', account.adminOwes)
  if (account.executed.length && account.sent.length) {
    sheet.addRow([])
    title(sheet, `Արդյունք՝ ${driverVerdict(account.owesAdmin, account.adminOwes)}`, 13)
  }
}

function summarySheet(workbook: ExcelJS.Workbook, accounts: DriverAccount[], scope: ReferralReportScope): void {
  const sheet = newSheet(workbook, 'Ամփոփում')
  sheet.columns = [{ width: 26 }, { width: 16 }, { width: 13 }, { width: 18 }, { width: 13 }, { width: 18 }, { width: 32 }]
  const owesAdmin = accounts.reduce((sum, account) => sum + account.owesAdmin, 0)
  const adminOwes = accounts.reduce((sum, account) => sum + account.adminOwes, 0)
  title(sheet, 'Փոխանցված պատվերներ', 16)
  sheet.addRow([])
  title(sheet, `Ընդամենը՝ ${totalVerdict(owesAdmin, adminOwes)}`, TOTAL_SIZE)
  sheet.addRow([])
  scopeRows(sheet, scope)
  headerRow(sheet, ['Վարորդ', 'Հեռախոս', 'Ադմինն ուղարկել է', 'Վարորդը պետք է վճարի, ֏', 'Վարորդն ուղարկել է', 'Ադմինը պետք է վճարի, ֏', 'Արդյունք'])
  for (const account of accounts) {
    const row = sheet.addRow([
      driverName(account.driver),
      account.driver.phone,
      account.executed.length,
      account.owesAdmin,
      account.sent.length,
      account.adminOwes,
      adminVerdict(account.owesAdmin, account.adminOwes),
    ])
    row.getCell(4).numFmt = MONEY
    row.getCell(6).numFmt = MONEY
  }
  const total = sheet.addRow(['Ընդամենը', '', '', owesAdmin, '', adminOwes, totalVerdict(owesAdmin, adminOwes)])
  total.font = { bold: true }
  total.getCell(4).numFmt = MONEY
  total.getCell(6).numFmt = MONEY
}

/**
 * The report as an .xlsx: a summary sheet, then one sheet per driver.
 * Referrals come oldest first; money left open is what «պետք է վճարի» means.
 */
export async function referralReportWorkbook(referrals: ReferralWithDriver[], scope: ReferralReportScope): Promise<Buffer> {
  const accounts = driverAccounts(referrals, scope.towTruckId, scope.search ? driverMatches(scope.search) : undefined, scope.status)
  const workbook = new ExcelJS.Workbook()
  // One driver's file is sent to him as it is: no summary sheet in front of his own
  if (scope.towTruckId === undefined && accounts.length !== 1) summarySheet(workbook, accounts, scope)
  const taken = new Set<string>(['Ամփոփում'])
  for (const account of accounts) driverSheet(workbook, account, scope, taken)
  if (workbook.worksheets.length === 0) title(newSheet(workbook, 'Դատարկ'), 'Այս ընտրությամբ պատվեր չկա')
  return Buffer.from(await workbook.xlsx.writeBuffer())
}
