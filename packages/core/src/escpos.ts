import { formatZar } from "./money";
import type { ReceiptData, ReceiptStore } from "./receipt";

/**
 * A receipt as ESC/POS bytes, for a 58mm thermal printer.
 *
 * The HTML receipt is not a starting point for this. A thermal printer takes a
 * stream of characters and control bytes at a fixed column count — there is no
 * layout engine, no wrapping, no proportional font. Everything below is
 * therefore composed by counting characters, which is also why it is a pure
 * function in core with tests: the only way to be sure a line fits is to assert
 * that it does, and the alternative is finding out on paper in front of a
 * customer.
 *
 * Both receipts stay. The PDF still goes to WhatsApp and email; this one goes
 * to the printer on the counter.
 */

/** Font A on a 58mm head is 32 columns. 80mm would be 48 — the only difference. */
export const ESCPOS_58MM_COLUMNS = 32;

const ESC = 0x1b;
const GS = 0x1d;

const CMD = {
  init: [ESC, 0x40],
  alignLeft: [ESC, 0x61, 0],
  alignCentre: [ESC, 0x61, 1],
  boldOn: [ESC, 0x45, 1],
  boldOff: [ESC, 0x45, 0],
  /**
   * Double height only, not double width.
   *
   * GS ! 0x11 doubles both, which halves the line to 16 columns — and every
   * branch name here is longer than that, so "EBC GOWNS FLORIDA" printed as
   * "EBC GOWNS FLORID" with a lone "A" underneath. 0x01 is height alone: the
   * name still stands out, and the 32 columns the rest of this file counts in
   * stay true.
   */
  doubleOn: [GS, 0x21, 0x01],
  doubleOff: [GS, 0x21, 0x00],
  /**
   * Feed the paper clear of the tear bar. No cut command.
   *
   * The PT-210 has no cutter — its spec sheet says "Paper cut: By hands". It is
   * "ESC/POS compatible with order sets", which means it implements a subset,
   * and a GS V it does not know is at best ignored and at worst printed as
   * stray characters on the next receipt. Six lines is roughly the distance
   * from the head to the tear bar, so the last line of the total is readable
   * and tearable rather than still inside the machine.
   */
  feedToTear: [ESC, 0x64, 0x06],
} as const;

/**
 * Folds text to plain ASCII.
 *
 * Every product description in this catalogue contains an em-dash — "Degree
 * Gown — Polyester — Black" — and the interpunct and curly quotes appear in
 * others. A thermal printer in its default code page renders those as garbage
 * characters, so a receipt would come out peppered with junk where the
 * separators should be. Folded here rather than at the call site, because the
 * descriptions come from the catalogue and nobody typing one should have to
 * think about a printer.
 */
export function toPrinterAscii(value: string): string {
  return value
    .replace(/[—–‒‐]/g, "-")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, "*")
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    // Anything still outside printable ASCII would be a guess; a question mark
    // is at least visibly a missing character rather than a random glyph.
    .replace(/[^\x20-\x7E\n]/g, "?");
}

/** Wraps to the column count, breaking on spaces where it can. */
export function wrapToColumns(text: string, columns: number): string[] {
  const words = toPrinterAscii(text).split(/\s+/).filter((w) => w !== "");
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (current === "") {
      current = word;
    } else if (current.length + 1 + word.length <= columns) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
    // A single word longer than the paper is split rather than left to the
    // printer, which would wrap it at an arbitrary point or drop it.
    while (current.length > columns) {
      lines.push(current.slice(0, columns));
      current = current.slice(columns);
    }
  }
  if (current !== "") lines.push(current);
  return lines;
}

/**
 * A label on the left and a figure hard against the right margin.
 *
 * When the two cannot share a line the figure wins its own line, right
 * aligned — a total that wraps into the description is worse than one that
 * sits alone.
 */
export function columnLine(left: string, right: string, columns = ESCPOS_58MM_COLUMNS): string[] {
  const l = toPrinterAscii(left);
  const r = toPrinterAscii(right);
  if (l.length + 1 + r.length <= columns) {
    return [l + " ".repeat(columns - l.length - r.length) + r];
  }
  const wrapped = wrapToColumns(l, columns);
  return [...wrapped, r.padStart(columns)];
}


const RULE = "-".repeat(ESCPOS_58MM_COLUMNS);

class Builder {
  private readonly bytes: number[] = [];

  cmd(command: readonly number[]): this {
    this.bytes.push(...command);
    return this;
  }

  text(value: string): this {
    for (const ch of toPrinterAscii(value)) this.bytes.push(ch.charCodeAt(0));
    return this;
  }

  line(value = ""): this {
    return this.text(value).cmd([0x0a]);
  }

  lines(values: readonly string[]): this {
    for (const v of values) this.line(v);
    return this;
  }

  build(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/** "11 Sept 2026" — the same shape as the date on the header line. */
function dateOnly(date: Date): string {
  return date.toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function timestamp(date: Date): string {
  return date.toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * The printed receipt.
 *
 * Deliberately no logo. On a 58mm head a raster image is 384 dots wide, it
 * needs the PNG decoded and dithered to 1-bit, and it roughly doubles the time
 * the printer holds the counter — for a mark that comes out as grey mush at
 * that resolution. The trading name in double-height bold reads better and
 * costs nothing. The PDF receipt still carries the real logo.
 */
export function renderReceiptEscPos(data: ReceiptData, options: { reprint?: boolean } = {}): Uint8Array {
  const reprint = options.reprint === true;
  const { store } = data;
  const b = new Builder();

  b.cmd(CMD.init).cmd(CMD.alignCentre).cmd(CMD.boldOn).cmd(CMD.doubleOn);
  b.line(store.tradingName);
  b.cmd(CMD.doubleOff).cmd(CMD.boldOff);

  // Two lines, not five. The street, then where and how to reach it. Every
  // receipt paid for a line per field otherwise, which at 58mm and a few
  // hundred receipts a week is real paper for no added information.
  //
  // Not padded here: the printer is already in centre mode, so manual padding
  // would be centred again and the block would drift right. The plain-text
  // preview therefore shows it left-aligned, which is the honest
  // representation of bytes that carry no padding.
  const street = [store.addressLine1, store.addressLine2].filter((p): p is string => !!p).join(", ");
  const phone = store.phoneMobile ?? store.phoneLandline;
  // A visible separator, not two spaces: the wrapper collapses runs of
  // whitespace, so "Roodepoort 1710  065 500 8302" came out as one unbroken
  // string where the postal code ran into the phone number.
  const locality = [[store.city, store.postalCode].filter((p): p is string => !!p).join(" "), phone]
    .filter((p) => p !== "" && p !== null && p !== undefined)
    .join(" | ");
  if (street !== "") b.lines(wrapToColumns(street, ESCPOS_58MM_COLUMNS));
  if (locality !== "") b.lines(wrapToColumns(locality, ESCPOS_58MM_COLUMNS));
  if (store.isVatRegistered && store.vatNumber) b.line(`VAT ${store.vatNumber}`);

  const isRefund = data.kind === "refund";

  // Unmistakable, in the largest type the head can produce. A refund that
  // looked like a sale is the reason this exists.
  if (isRefund) {
    b.line();
    b.cmd(CMD.boldOn).cmd(CMD.doubleOn).line("REFUND").cmd(CMD.doubleOff).cmd(CMD.boldOff);
  }

  // Printed again at the bottom of the slip too, because a receipt is often
  // read from the total upwards.
  if (reprint) {
    b.line();
    b.cmd(CMD.boldOn).line("*** REPRINT ***").cmd(CMD.boldOff);
  }

  b.cmd(CMD.alignLeft).line().line(RULE);
  b.lines(columnLine(isRefund ? "Refund" : "Receipt", data.deviceReference));
  b.lines(columnLine("Date", timestamp(data.occurredAt)));
  b.lines(columnLine("Served by", data.cashierName));
  if (data.customer) b.lines(columnLine("Customer", data.customer.fullName));
  b.line(RULE);

  for (const line of data.lines) {
    b.lines(wrapToColumns(line.description, ESCPOS_58MM_COLUMNS));
    b.lines(columnLine(`  ${line.qty} x ${formatZar(line.unitPriceCents)}`, formatZar(line.lineTotalCents)));
  }

  b.line(RULE);
  b.lines(columnLine("Subtotal", formatZar(data.subtotalCents)));
  if (data.discountCents > 0) b.lines(columnLine("Discount", `-${formatZar(data.discountCents)}`));
  if (data.taxCents > 0) b.lines(columnLine("VAT", formatZar(data.taxCents)));
  if (data.hire && data.hire.depositTotalCents > 0) {
    b.lines(columnLine("Deposit held", formatZar(data.hire.depositTotalCents)));
  }

  b.cmd(CMD.boldOn);
  b.lines(columnLine(isRefund ? "REFUNDED" : "TOTAL", formatZar(data.totalCents)));
  b.cmd(CMD.boldOff);
  b.line(RULE);

  for (const payment of data.payments) {
    b.lines(columnLine(PAYMENT_LABEL[payment.method] ?? payment.method, formatZar(payment.amountCents)));
    if (payment.tenderedCents !== null && payment.tenderedCents !== undefined) {
      b.lines(columnLine("  Tendered", formatZar(payment.tenderedCents)));
    }
    if (payment.changeCents !== null && payment.changeCents !== undefined && payment.changeCents > 0) {
      b.lines(columnLine("  Change", formatZar(payment.changeCents)));
    }
  }

  if (data.hire) {
    b.line(RULE);
    b.line("HIRE");
    if (data.hire.collectionDate) {
      b.lines(columnLine("Collect on", dateOnly(data.hire.collectionDate)));
    }
    b.lines(columnLine("Due back", dateOnly(data.hire.dueDate)));
    b.lines(columnLine("Name", data.hire.customerName));
    b.lines(columnLine("Phone", data.hire.customerPhone));
  }

  b.line(RULE).cmd(CMD.alignCentre);
  if (store.receiptFooter) b.lines(wrapToColumns(store.receiptFooter, ESCPOS_58MM_COLUMNS));
  // Signed off by the shop that served them, not by the group. A customer at
  // THE GOWN FACTORY was served by THE GOWN FACTORY, and the branch name is
  // what they would ask for if they came back. Wrapped rather than assumed to
  // fit: "Thank you from EBC GOWNS FLORIDA" is exactly 32 characters, so the
  // longest branch name in the business sits right on the margin and anything
  // longer would silently overflow.
  b.lines(wrapToColumns(`Thank you from ${store.tradingName}`, ESCPOS_58MM_COLUMNS));
  // Again at the foot: a reprint handed over on its own must never be mistaken
  // for the original, or one sale can be evidenced by two slips.
  if (reprint) b.cmd(CMD.boldOn).line("*** REPRINT ***").cmd(CMD.boldOff);
  b.cmd(CMD.feedToTear);

  return b.build();
}

const PAYMENT_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  eft: "EFT",
  deposit_applied: "Deposit applied",
  account: "On account",
};

/** Exposed so the caller can show what will print without a printer attached. */
export function escPosToPlainText(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!;

    // Command lengths are not uniform: ESC @ is two bytes, ESC a n is three,
    // GS V m n is four. Skipping a fixed count ate the following command's
    // leading ESC and printed its parameter as text — a stray "a" above the
    // shop name, which is exactly the sort of thing that only shows up on
    // paper.
    if (byte === ESC) {
      const next = bytes[i + 1];
      i += next === 0x40 ? 1 : 2;
      continue;
    }
    if (byte === GS) {
      const next = bytes[i + 1];
      i += next === 0x56 ? 3 : 2;
      continue;
    }

    if (byte === 0x0a) out += "\n";
    else if (byte >= 0x20 && byte <= 0x7e) out += String.fromCharCode(byte);
  }
  return out;
}


export interface PaymentSlipData {
  readonly store: ReceiptStore;
  /** The order this money went against — how the customer finds it again. */
  readonly reference: string;
  readonly occurredAt: Date;
  readonly cashierName: string;
  readonly customerName: string | null;
  readonly method: string;
  /** What they handed over just now. */
  readonly amountCents: number;
  readonly previouslyPaidCents: number;
  readonly orderTotalCents: number;
  readonly balanceCents: number;
  /** Null when the order carries no date to be settled by. */
  readonly collectBy: Date | null;
}

/**
 * Proof that money was taken against an order, and what is left.
 *
 * Not a receipt for a sale, and deliberately shaped differently: nothing has
 * been sold, nothing has left the shop, and the money is still held rather
 * than earned. Printing a sale receipt here would tell a customer they had
 * bought something they cannot take home.
 *
 * What it has to answer is what a customer actually asks six weeks later —
 * how much have I paid, how much is left, and by when. The balance is the
 * largest thing on it for that reason.
 */
export function renderPaymentSlipEscPos(data: PaymentSlipData, options: { reprint?: boolean } = {}): Uint8Array {
  const { store } = data;
  const reprint = options.reprint === true;
  const b = new Builder();

  b.cmd(CMD.init).cmd(CMD.alignCentre).cmd(CMD.boldOn).cmd(CMD.doubleOn);
  b.lines(wrapToColumns(store.tradingName, ESCPOS_58MM_COLUMNS));
  b.cmd(CMD.doubleOff).cmd(CMD.boldOff);

  const street = [store.addressLine1, store.addressLine2].filter((p): p is string => !!p).join(", ");
  const phone = store.phoneMobile ?? store.phoneLandline;
  const locality = [[store.city, store.postalCode].filter((p): p is string => !!p).join(" "), phone]
    .filter((p) => p !== "" && p !== null && p !== undefined)
    .join(" | ");
  if (street !== "") b.lines(wrapToColumns(street, ESCPOS_58MM_COLUMNS));
  if (locality !== "") b.lines(wrapToColumns(locality, ESCPOS_58MM_COLUMNS));

  b.line();
  b.cmd(CMD.boldOn).cmd(CMD.doubleOn).line("PAYMENT").cmd(CMD.doubleOff).cmd(CMD.boldOff);
  if (reprint) b.cmd(CMD.boldOn).line("*** REPRINT ***").cmd(CMD.boldOff);

  b.cmd(CMD.alignLeft).line().line(RULE);
  b.lines(columnLine("Order", data.reference));
  b.lines(columnLine("Date", timestamp(data.occurredAt)));
  b.lines(columnLine("Served by", data.cashierName));
  if (data.customerName !== null) b.lines(columnLine("Customer", data.customerName));
  b.line(RULE);

  b.cmd(CMD.boldOn);
  b.lines(columnLine(`Paid today (${data.method})`, formatZar(data.amountCents)));
  b.cmd(CMD.boldOff);

  b.line(RULE);
  b.lines(columnLine("Order total", formatZar(data.orderTotalCents)));
  b.lines(columnLine("Paid before today", formatZar(data.previouslyPaidCents)));
  b.lines(columnLine("Paid in total", formatZar(data.previouslyPaidCents + data.amountCents)));
  b.line(RULE);

  // The question a customer comes back with. Given the largest type on the
  // slip, and named plainly when there is nothing left.
  b.cmd(CMD.boldOn);
  if (data.balanceCents <= 0) {
    b.lines(columnLine("PAID IN FULL", formatZar(0)));
  } else {
    b.lines(columnLine("STILL TO PAY", formatZar(data.balanceCents)));
  }
  b.cmd(CMD.boldOff);

  if (data.collectBy !== null && data.balanceCents > 0) {
    b.lines(columnLine("By", dateOnly(data.collectBy)));
  }
  if (data.balanceCents <= 0) {
    b.line();
    b.lines(wrapToColumns("Ready to collect. Bring this slip.", ESCPOS_58MM_COLUMNS));
  }

  b.line(RULE).cmd(CMD.alignCentre);
  b.lines(wrapToColumns(`Thank you from ${store.tradingName}`, ESCPOS_58MM_COLUMNS));
  if (reprint) b.cmd(CMD.boldOn).line("*** REPRINT ***").cmd(CMD.boldOff);
  b.cmd(CMD.feedToTear);

  return b.build();
}
