import { describe, expect, it } from "vitest";
import { safeImageDataUri } from "./html";

describe("safeImageDataUri", () => {
  it("accepts the data URIs the logo uploader produces", () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
    expect(safeImageDataUri(png)).toBe(png);
    expect(safeImageDataUri("data:image/jpeg;base64,/9j/4AAQSkZJRg")).not.toBeNull();
    expect(safeImageDataUri("data:image/webp;base64,UklGRhoAAABXRUJQ")).not.toBeNull();
  });

  it("treats absent or empty values as no logo", () => {
    expect(safeImageDataUri(null)).toBeNull();
    expect(safeImageDataUri(undefined)).toBeNull();
    expect(safeImageDataUri("")).toBeNull();
  });

  it("refuses a value that would break out of the src attribute", () => {
    // stores.logo_data_uri is plain text any manager can write through
    // PostgREST, and it is interpolated into src="…" on a receipt and on a
    // quotation the customer opens.
    expect(safeImageDataUri('data:image/png;base64,AAA" onerror="alert(1)')).toBeNull();
    expect(safeImageDataUri('" onload="alert(1)')).toBeNull();
    expect(safeImageDataUri("data:image/png;base64,AAA'><script>alert(1)</script>")).toBeNull();
  });

  it("refuses schemes that are not a data URI at all", () => {
    // javascript: is not markup, so escaping alone would never have caught it.
    expect(safeImageDataUri("javascript:alert(1)")).toBeNull();
    expect(safeImageDataUri("JAVASCRIPT:alert(1)")).toBeNull();
    expect(safeImageDataUri("vbscript:msgbox(1)")).toBeNull();
  });

  it("refuses a remote image, which would break offline printing", () => {
    // CLAUDE.md rule 10: a receipt must print with the network off. A remote
    // logo also tells whoever hosts it when and where a receipt was printed.
    expect(safeImageDataUri("https://example.com/logo.png")).toBeNull();
    expect(safeImageDataUri("//example.com/logo.png")).toBeNull();
  });

  it("refuses SVG, which is a document that can carry script", () => {
    expect(safeImageDataUri("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBeNull();
    expect(safeImageDataUri("data:image/svg+xml,<svg onload='alert(1)'/>")).toBeNull();
  });

  it("refuses a non-image data URI", () => {
    expect(safeImageDataUri("data:text/html;base64,PGgxPmhpPC9oMT4=")).toBeNull();
    expect(safeImageDataUri("data:application/javascript;base64,YWxlcnQoMSk=")).toBeNull();
  });

  it("refuses a base64 payload with characters outside the alphabet", () => {
    expect(safeImageDataUri("data:image/png;base64,AAA<BBB")).toBeNull();
  });
});
