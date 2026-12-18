import { describe, expect, it } from "vitest";
import {
  fetchBusinessId,
  imageDownloadUrl,
  imageNameFor,
  imageObjectPath,
  imageUploadUrl,
  imagesToDownload,
  isImageName,
  uploadSucceeded,
} from "./images";
import type { FetchLike } from "./supabase";

const CONFIG = { url: "https://demo.supabase.co/", key: "pk_test" };
const ID = "0193f2a4-7b1c-7d2e-9f00-1234567890ab";
const NAME = `${ID}.jpg`;
const BUSINESS = "0421ff9c-66a9-5944-af9b-f87030149297";

describe("picture names", () => {
  it("accepts only <uuid>.jpg", () => {
    expect(isImageName(NAME)).toBe(true);
    expect(isImageName(imageNameFor(ID.toUpperCase()))).toBe(true);
  });

  it("refuses anything that could reach another file or be served as something else", () => {
    for (const bad of [
      "../secrets.jpg",
      `${BUSINESS}/${NAME}`,
      `${ID}.html`,
      `${ID}.jpg?x=1`,
      `${ID}.JPG`,
      "",
      null,
      42,
    ]) {
      expect(isImageName(bad), String(bad)).toBe(false);
    }
  });

  it("builds the storage path and URLs from checked parts only", () => {
    const path = imageObjectPath(BUSINESS, NAME);
    expect(path).toBe(`${BUSINESS}/${NAME}`);
    expect(imageUploadUrl(CONFIG, path)).toBe(
      `https://demo.supabase.co/storage/v1/object/product-images/${path}`,
    );
    expect(imageDownloadUrl(CONFIG, path)).toBe(
      `https://demo.supabase.co/storage/v1/object/authenticated/product-images/${path}`,
    );
    expect(() => imageObjectPath("../other", NAME)).toThrow();
    expect(() => imageObjectPath(BUSINESS, "../x.jpg")).toThrow();
  });
});

describe("uploadSucceeded", () => {
  it("treats an already-stored name as done (a lost answer, retried)", () => {
    expect(uploadSucceeded(200, "{}")).toBe(true);
    expect(uploadSucceeded(409, '{"error":"Duplicate"}')).toBe(true);
    expect(uploadSucceeded(400, '{"message":"The resource already exists"}')).toBe(true);
  });
  it("keeps real failures for a retry", () => {
    expect(uploadSucceeded(403, '{"message":"new row violates row-level security policy"}')).toBe(
      false,
    );
    expect(uploadSucceeded(413, "too large")).toBe(false);
    expect(uploadSucceeded(500, "")).toBe(false);
  });
});

describe("imagesToDownload", () => {
  it("fetches valid, missing names once each, a few at a time", () => {
    const a = `${"a".repeat(8)}-aaaa-aaaa-aaaa-${"a".repeat(12)}.jpg`;
    const b = `${"b".repeat(8)}-bbbb-bbbb-bbbb-${"b".repeat(12)}.jpg`;
    const c = `${"c".repeat(8)}-cccc-cccc-cccc-${"c".repeat(12)}.jpg`;
    expect(imagesToDownload([a, null, b, a, "../x.jpg", c], new Set([b]))).toEqual([a, c]);
    expect(imagesToDownload([a, b, c], new Set(), 2)).toEqual([a, b]);
  });
});

describe("fetchBusinessId", () => {
  const fetchWith =
    (status: number, body: unknown): FetchLike =>
    async () => ({
      ok: status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

  it("reads the business from my_membership", async () => {
    expect(await fetchBusinessId(CONFIG, fetchWith(200, { business_id: BUSINESS }), "t")).toBe(
      BUSINESS,
    );
  });

  it("refuses a login with no business", async () => {
    await expect(
      fetchBusinessId(CONFIG, fetchWith(200, { business_id: null }), "t"),
    ).rejects.toThrow("no business");
    await expect(fetchBusinessId(CONFIG, fetchWith(401, {}), "t")).rejects.toThrow("401");
  });
});
