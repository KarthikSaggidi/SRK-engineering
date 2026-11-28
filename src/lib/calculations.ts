import Decimal from 'decimal.js';
import { AppError } from './errors';
import type { DocumentData, Totals } from '@/types/domain';
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const D = (n: string | number) => new Decimal(n || 0);
const m = (n: Decimal) => n.toFixed(2);
function discount(base: Decimal, type: string, value: string) {
  const result = type === 'PERCENT' ? base.times(D(value)).div(100) : D(value);
  if (result.isNegative() || result.gt(base))
    throw new AppError('Discount cannot exceed the eligible amount.');
  return result.toDecimalPlaces(2);
}
export function calculate(data: DocumentData, businessState: string): Totals {
  const rows = data.items.map((item) => {
    const gross = D(item.quantity).times(D(item.price)).toDecimalPlaces(2);
    const off = discount(gross, item.discountType, item.discount);
    const rate =
      data.gstMode === 'NON_GST' || data.invoiceType === 'Bill of Supply' || item.exempt
        ? D(0)
        : D(item.taxRate).plus(D(item.cessRate));
    const net = gross.minus(off);
    const taxable = (item.inclusive ? net.div(D(1).plus(rate.div(100))) : net).toDecimalPlaces(2);
    return { gross, off, taxable, item };
  });
  const base = rows.reduce((sum, r) => sum.plus(r.taxable), D(0));
  const invoiceOff = discount(base, data.discountType, data.discount);
  // Allocate whole paise by the largest remainder method. A final tiny line
  // must never absorb a negative remainder after rounding other allocations.
  const cents = invoiceOff.times(100);
  const shares = rows.map((r, index) => {
    const exact = base.eq(0) ? D(0) : cents.times(r.taxable).div(base);
    return { index, whole: exact.floor(), fraction: exact.minus(exact.floor()) };
  });
  let remainder = cents.minus(shares.reduce((s, r) => s.plus(r.whole), D(0))).toNumber();
  for (const share of [...shares].sort((a, b) => b.fraction.comparedTo(a.fraction))) {
    if (remainder <= 0) break;
    share.whole = share.whole.plus(1);
    remainder--;
  }
  let cgst = D(0),
    sgst = D(0),
    igst = D(0),
    cess = D(0);
  const interstate = businessState.trim().toLowerCase() !== data.placeOfSupply.trim().toLowerCase();
  function taxes(taxable: Decimal, rate: Decimal, cessRate: Decimal) {
    const tax = data.reverseCharge ? D(0) : taxable.times(rate).div(100).toDecimalPlaces(2);
    const c = data.reverseCharge ? D(0) : taxable.times(cessRate).div(100).toDecimalPlaces(2);
    if (interstate) igst = igst.plus(tax);
    else {
      const half = tax.div(2).toDecimalPlaces(2);
      cgst = cgst.plus(half);
      sgst = sgst.plus(tax.minus(half));
    }
    cess = cess.plus(c);
    return tax.plus(c);
  }
  const lines = rows.map((r, i) => {
    const allocation = shares[i].whole.div(100);
    const taxable = r.taxable.minus(allocation).toDecimalPlaces(2);
    const exempt =
      data.gstMode === 'NON_GST' || data.invoiceType === 'Bill of Supply' || r.item.exempt;
    const tax = taxes(
      taxable,
      exempt ? D(0) : D(r.item.taxRate),
      exempt ? D(0) : D(r.item.cessRate),
    );
    return {
      gross: m(r.gross),
      discount: m(r.off),
      taxable: m(taxable),
      tax: m(tax),
      total: m(taxable.plus(tax)),
    };
  });
  let charges = D(0);
  for (const c of data.charges) {
    const rate =
      data.gstMode === 'NON_GST' || data.invoiceType === 'Bill of Supply' ? D(0) : D(c.taxRate);
    const taxable = c.inclusive
      ? D(c.amount)
          .div(D(1).plus(rate.div(100)))
          .toDecimalPlaces(2)
      : D(c.amount);
    charges = charges.plus(taxable);
    taxes(taxable, rate, D(0));
  }
  const taxable = lines.reduce((s, r) => s.plus(r.taxable), D(0));
  const tax = cgst.plus(sgst).plus(igst).plus(cess);
  const total = taxable.plus(charges).plus(tax).plus(D(data.roundOff));
  if (total.lt(0)) throw new AppError('Document total cannot be negative.');
  return {
    gross: m(rows.reduce((s, r) => s.plus(r.gross), D(0))),
    itemDiscount: m(rows.reduce((s, r) => s.plus(r.off), D(0))),
    invoiceDiscount: m(invoiceOff),
    taxable: m(taxable),
    cgst: m(cgst),
    sgst: m(sgst),
    igst: m(igst),
    cess: m(cess),
    charges: m(charges),
    tax: m(tax),
    roundOff: m(D(data.roundOff)),
    total: m(total),
    lines,
  };
}
