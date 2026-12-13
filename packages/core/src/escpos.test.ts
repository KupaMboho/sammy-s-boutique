import { describe, expect, it } from "vitest";
import { type ReceiptData, type ReceiptStore } from "./receipt";
import {
  ESCPOS_58MM_COLUMNS,
  columnLine,
  escPosToPlainText,
  renderPaymentSlipEscPos,
  renderReceiptEscPos,
  toPrinterAscii,
  wrapToColumns,
} from "./escpos";

function store(overrides: Partial<ReceiptStore> = {}): ReceiptStore {
  return {
    tradingName: "EBC GOWNS FLORIDA",
    addressLine1: "28 Goldman Street",
    addressLine2: "Florida",
    city: "Roodepoort",
    postalCode: "1710",
    phoneMobile: "065 500 8302",
    phoneLandline: "010 500 8302",
    email: "florida@ebcgowns.co.za",
    website: "www.ebcgowns.co.za",
    registrationNumber: null,
    vatNumber: null,
    isVatRegistered: false,
    logoDataUri: null,
    receiptFooter: null,
    ...overrides,
  };
}

function receipt(overrides: Partial<ReceiptData> = {}): ReceiptData {
  return {
    store: store(),
    deviceReference: "EBC-EBC01-260910-0001",
    serverInvoiceNo: null,
    occurredAt: new Date("2026-09-10T12:32:00Z"),
    cashierName: "Pamela",
    lines: [
      {
        description: "Degree Gown — Polyester — Degree — Black",
        qty: 1,
        unitPriceCents: 80_000,
        discountCents: 0,
        lineTotalCents: 80_000,
      },
    ],
    subtotalCents: 80_000,
    discountCents: 0,
    taxCents: 0,
    totalCents: 80_000,
    payments: [{ method: "cash", amountCents: 100_000, tenderedCents: 100_000, changeCents: 20_000 }],
    hire: null,
    ...overrides,
  };
}

describe("toPrinterAscii", () => {
  it("folds the em-dash every product description contains", () => {
    // "Degree Gown — Polyester" is what the catalogue actually stores. In the
    // printer's default code page an em-dash is not an em-dash.
    expect(toPrinterAscii("Degree Gown — Polyester")).toBe("Degree Gown - Polyester");
  });

  it("folds the other punctuation the app produces", () => {
    expect(toPrinterAscii("Belts · Standard")).toBe("Belts * Standard");
    expect(toPrinterAscii("Who’s ringing up?")).toBe("Who's ringing up?");
    expect(toPrinterAscii("“quoted”")).toBe('"quoted"');
    expect(toPrinterAscii("more…")).toBe("more...");
  });

  it("leaves plain ASCII and rand amounts alone", () => {
    expect(toPrinterAscii("R 280,00")).toBe("R 280,00");
  });

  it("replaces anything else visibly rather than emitting a random glyph", () => {
    expect(toPrinterAscii("Zoë")).toBe("Zo?");
  });
});

describe("wrapToColumns", () => {
  it("never exceeds the paper width", () => {
    for (const line of wrapToColumns("Degree Gown — Polyester — Degree — Black", ESCPOS_58MM_COLUMNS)) {
      expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
    }
  });

  it("breaks a word longer than the paper rather than leaving it to the printer", () => {
    const lines = wrapToColumns("A".repeat(70), ESCPOS_58MM_COLUMNS);
    expect(lines.every((l) => l.length <= ESCPOS_58MM_COLUMNS)).toBe(true);
    expect(lines.join("")).toBe("A".repeat(70));
  });
});

describe("columnLine", () => {
  it("puts the figure hard against the right margin", () => {
    const [line] = columnLine("Subtotal", "R 280,00");
    expect(line).toHaveLength(ESCPOS_58MM_COLUMNS);
    expect(line!.endsWith("R 280,00")).toBe(true);
    expect(line!.startsWith("Subtotal")).toBe(true);
  });

  it("gives the figure its own right-aligned line when they cannot share one", () => {
    // A total wrapped into the middle of a description is worse than one alone.
    const lines = columnLine("Degree Gown - Polyester - Degree - Black", "R 1 200,00");
    expect(lines.every((l) => l.length <= ESCPOS_58MM_COLUMNS)).toBe(true);
    expect(lines.at(-1)!.trimStart()).toBe("R 1 200,00");
    expect(lines.at(-1)).toHaveLength(ESCPOS_58MM_COLUMNS);
  });
});

describe("emphasis never narrows the line", () => {
  it("doubles height only, so 32 columns still hold", () => {
    // GS ! 0x11 doubles width too and halves the line to 16 columns. Every
    // branch name is longer than that: "EBC GOWNS FLORIDA" came off the
    // printer as "EBC GOWNS FLORID" with a lone "A" beneath it.
    const bytes = renderReceiptEscPos(receipt());
    for (let i = 0; i < bytes.length - 2; i++) {
      if (bytes[i] === 0x1d && bytes[i + 1] === 0x21) {
        // Width bits (0x10, 0x20, 0x30...) must never be set.
        expect((bytes[i + 2]! & 0xf0) === 0).toBe(true);
      }
    }
  });
});

describe("a refund says so on its face", () => {
  const refund = () => receipt({ kind: "refund" as const, deviceReference: "a1b2c3d4-REFUND" });

  it("announces REFUND, not Receipt", () => {
    // Money going out looked exactly like money coming in: "Receipt" at the
    // top, and the word REFUND buried in a line description.
    const text = escPosToPlainText(renderReceiptEscPos(refund()));
    expect(text).toContain("REFUND");
    expect(text).toContain("Refund           a1b2c3d4-REFUND".trimEnd().slice(0, 6));
    expect(text).toContain("REFUNDED");
    expect(text).not.toMatch(/^Receipt/m);
  });

  it("still says Receipt and TOTAL for a sale", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    expect(text).toMatch(/^Receipt/m);
    expect(text).toContain("TOTAL");
    expect(text).not.toContain("REFUNDED");
  });
});

describe("a reprint is distinguishable from the original", () => {
  it("marks the top and the foot", () => {
    // Read from the total upwards as often as from the top down, and a slip
    // handed over on its own must never pass as the original.
    const text = escPosToPlainText(renderReceiptEscPos(receipt(), { reprint: true }));
    expect(text.split("\n").filter((l) => l.includes("REPRINT"))).toHaveLength(2);
  });

  it("says nothing on an original", () => {
    expect(escPosToPlainText(renderReceiptEscPos(receipt()))).not.toContain("REPRINT");
  });
});

describe("the header is two lines, not five", () => {
  it("puts the street on one line and where-and-how-to-reach on the next", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    expect(text).toContain("28 Goldman Street, Florida");
    expect(text).toContain("Roodepoort 1710 | 065 500 8302");
  });

  it("survives a branch with almost no address on file", () => {
    const bare = store({ addressLine1: null, addressLine2: null, city: null, postalCode: null, phoneMobile: null, phoneLandline: null });
    const text = escPosToPlainText(renderReceiptEscPos(receipt({ store: bare })));
    expect(text.split("\n")[0]).toBe("EBC GOWNS FLORIDA");
    for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
  });
});

describe("renderReceiptEscPos", () => {
  it("initialises the printer, and feeds clear of the tear bar instead of cutting", () => {
    // The PT-210 has no cutter ("Paper cut: By hands") and implements only a
    // subset of ESC/POS, so a cut command it does not know would be ignored at
    // best and printed as stray characters at worst.
    const bytes = renderReceiptEscPos(receipt());
    expect([bytes[0], bytes[1]]).toEqual([0x1b, 0x40]);
    expect(Array.from(bytes.slice(-3))).toEqual([0x1b, 0x64, 0x06]);
    // No GS V anywhere in the stream.
    for (let i = 0; i < bytes.length - 1; i++) {
      expect(bytes[i] === 0x1d && bytes[i + 1] === 0x56).toBe(false);
    }
  });

  it("emits no byte a 58mm printer cannot render", () => {
    const bytes = renderReceiptEscPos(receipt());
    for (const byte of bytes) {
      const printable = byte >= 0x20 && byte <= 0x7e;
      const control = byte === 0x0a || byte === 0x1b || byte === 0x1d || byte <= 0x1f || byte === 0x42 || byte === 0x56;
      expect(printable || control).toBe(true);
    }
  });

  it("keeps every printed line within the paper width", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    for (const line of text.split("\n")) {
      expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
    }
  });

  it("does not leak a command parameter into the printed text", () => {
    // ESC a 1 centres; if the preview or the printer mis-reads the command
    // length, the "a" lands above the shop name as if it were text.
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    expect(text.split("\n")[0]).toBe("EBC GOWNS FLORIDA");
  });

  it("carries what a customer needs to recognise the sale", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    expect(text).toContain("EBC GOWNS FLORIDA");
    expect(text).toContain("EBC-EBC01-260910-0001");
    expect(text).toContain("Degree Gown - Polyester");
    expect(text).toContain("R 800,00");
    expect(text).toContain("TOTAL");
    expect(text).toContain("Pamela");
  });

  it("labels a reduction Discount, the word the till uses", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt({ discountCents: 5_000, totalCents: 75_000 })));
    expect(text).toContain("Discount");
    expect(text).not.toContain("Less");
  });

  it("shows cash tendered and the change given", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    expect(text).toContain("Tendered");
    expect(text).toContain("Change");
    expect(text).toContain("R 200,00");
  });

  it("omits change when none was given", () => {
    const text = escPosToPlainText(
      renderReceiptEscPos(
        receipt({ payments: [{ method: "card", amountCents: 80_000, tenderedCents: null, changeCents: null }] }),
      ),
    );
    expect(text).toContain("Card");
    expect(text).not.toContain("Change");
  });

  it("prints the collection date when the gown is fetched another day", () => {
    // A graduate pays in September for an October ceremony. Without this the
    // slip only said when to bring it back, never when to come and get it.
    const text = escPosToPlainText(
      renderReceiptEscPos(
        receipt({
          hire: {
            customerName: "Thabo Mokoena",
            customerPhone: "0821234567",
            collectionDate: new Date("2026-10-02T00:00:00Z"),
            dueDate: new Date("2026-10-07T00:00:00Z"),
            depositTotalCents: 25_000,
          },
        }),
      ),
    );
    expect(text).toContain("Collect on");
    expect(text).toContain("02 Oct 2026");
    expect(text).toContain("07 Oct 2026");
  });

  it("omits the collection line on a slip where nothing is being collected", () => {
    // A hire-return slip carries the hire block to show what was settled.
    const text = escPosToPlainText(
      renderReceiptEscPos(
        receipt({
          hire: {
            customerName: "Thabo Mokoena",
            customerPhone: "0821234567",
            dueDate: new Date("2026-09-16T00:00:00Z"),
            depositTotalCents: 25_000,
          },
        }),
      ),
    );
    expect(text).not.toContain("Collect on");
    expect(text).toContain("Due back");
  });

  it("prints the hire block with the due date when it is a hire", () => {
    const text = escPosToPlainText(
      renderReceiptEscPos(
        receipt({
          hire: {
            customerName: "Thabo Mokoena",
            customerPhone: "0821234567",
            dueDate: new Date("2026-09-16T00:00:00Z"),
            depositTotalCents: 25_000,
          },
        }),
      ),
    );
    expect(text).toContain("HIRE");
    // One date format on the slip: "16 Sept 2026", matching the header line,
    // not the locale's 2026/09/16.
    expect(text).toContain("16 Sept 2026");
    expect(text).not.toContain("2026/09/16");
    expect(text).toContain("Due back");
    expect(text).toContain("Thabo Mokoena");
    expect(text).toContain("Deposit held");
  });

  it("signs off with the branch that served the customer", () => {
    const text = escPosToPlainText(renderReceiptEscPos(receipt()));
    expect(text).toContain("Thank you from EBC GOWNS FLORIDA");
  });

  it("fits the sign-off for every branch, including the longest", () => {
    // "Thank you from EBC GOWNS FLORIDA" is exactly 32 columns — right on the
    // margin. A longer branch name must wrap rather than run off the paper.
    for (const name of ["EBC GOWNS FLORIDA", "THE GOWN FACTORY", "THE GOWN CENTRE", "THE GOWN LINK"]) {
      const text = escPosToPlainText(renderReceiptEscPos(receipt({ store: store({ tradingName: name }) })));
      expect(text).toContain(`Thank you from ${name}`.slice(0, ESCPOS_58MM_COLUMNS));
      for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
    }
  });

  it("wraps a sign-off too long for one line instead of losing it", () => {
    const long = "EBC GOWNS INTERNATIONAL HOLDINGS";
    const text = escPosToPlainText(renderReceiptEscPos(receipt({ store: store({ tradingName: long }) })));
    for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
    expect(text.replace(/\n/g, " ")).toContain("Thank you from EBC GOWNS");
  });

  it("keeps the long branch names inside the paper too", () => {
    for (const name of ["THE GOWN FACTORY", "THE GOWN CENTRE", "THE GOWN LINK", "EBC GOWNS FLORIDA"]) {
      const text = escPosToPlainText(renderReceiptEscPos(receipt({ store: store({ tradingName: name }) })));
      for (const line of text.split("\n")) {
        expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
      }
    }
  });
});

describe("a payment slip", () => {
  const slip = (overrides: Record<string, unknown> = {}) =>
    escPosToPlainText(
      renderPaymentSlipEscPos({
        store: store(),
        reference: "ORD-20260920-001",
        occurredAt: new Date("2026-09-20T12:32:00Z"),
        cashierName: "Pamela",
        customerName: "Thabo Mokoena",
        method: "cash",
        amountCents: 30_000,
        previouslyPaidCents: 50_000,
        orderTotalCents: 125_000,
        balanceCents: 45_000,
        collectBy: new Date("2026-12-19T00:00:00Z"),
        ...overrides,
      }),
    );

  it("answers what a customer comes back asking", () => {
    // How much have I paid, how much is left, and by when.
    const text = slip();
    expect(text).toContain("Paid today");
    expect(text).toContain("Paid in total");
    expect(text).toContain("STILL TO PAY");
    expect(text).toContain("19 Dec 2026");
    expect(text).toContain("ORD-20260920-001");
  });

  it("does not claim anything was sold", () => {
    // Nothing has left the shop and the money is still held. A sale receipt
    // here would tell a customer they had bought something they cannot take.
    const text = slip();
    expect(text).toContain("PAYMENT");
    expect(text).not.toContain("TOTAL ");
    expect(text).not.toContain("Change");
  });

  it("says so plainly once there is nothing left to pay", () => {
    const text = slip({ amountCents: 75_000, balanceCents: 0 });
    expect(text).toContain("PAID IN FULL");
    expect(text).toContain("Ready to collect");
    expect(text).not.toContain("STILL TO PAY");
  });

  it("drops the by-date once it is settled, since there is nothing to be late for", () => {
    expect(slip({ balanceCents: 0 })).not.toContain("19 Dec 2026");
  });

  it("marks a reprint at both ends", () => {
    const text = escPosToPlainText(
      renderPaymentSlipEscPos(
        {
          store: store(),
          reference: "ORD-1",
          occurredAt: new Date("2026-09-20T12:32:00Z"),
          cashierName: "Pamela",
          customerName: null,
          method: "cash",
          amountCents: 30_000,
          previouslyPaidCents: 0,
          orderTotalCents: 125_000,
          balanceCents: 95_000,
          collectBy: null,
        },
        { reprint: true },
      ),
    );
    expect(text.split("\n").filter((l) => l.includes("REPRINT"))).toHaveLength(2);
  });

  it("keeps every line inside the paper", () => {
    for (const line of slip().split("\n")) {
      expect(line.length).toBeLessThanOrEqual(ESCPOS_58MM_COLUMNS);
    }
  });
});
