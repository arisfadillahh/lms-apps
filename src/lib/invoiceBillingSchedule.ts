export const MONTHLY_INVOICE_ISSUE_DAY = 15;
export const MONTHLY_INVOICE_DUE_DAY = 25;

const wibDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' });

export function wibDate(date = new Date()): string {
  return wibDateFormatter.format(date);
}

export function monthlyInvoiceDueDate(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${MONTHLY_INVOICE_DUE_DAY}`;
}
