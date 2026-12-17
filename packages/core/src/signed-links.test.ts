import { describe, expect, it } from "vitest";
import { fileLinkUrl, signFileLink, verifyFileLink } from "./signed-links.js";

const SECRET = "proof-secret";
const FILE = "6f0a2f1e-1111-4222-8333-444455556666";

describe("الروابط الموقعة", () => {
  it("الرابط الصحيح يعمل قبل انتهائه وينتهي بعد 15 دقيقة", () => {
    const now = Date.now();
    const { url, exp } = fileLinkUrl(SECRET, FILE, 15 * 60_000, now);
    expect(url).toContain(`/api/files/${FILE}?exp=${exp}&sig=`);
    const query = new URLSearchParams(url.split("?")[1]);
    expect(verifyFileLink(SECRET, FILE, query.get("exp"), query.get("sig"), now + 14 * 60_000)).toBe(true);
    expect(verifyFileLink(SECRET, FILE, query.get("exp"), query.get("sig"), now + 15 * 60_000 + 1)).toBe(false);
  });

  it("العبث بأي مركب يُرفض: التوقيع، أو الملف، أو وقت الانتهاء، أو السر", () => {
    const now = Date.now();
    const { sig } = signFileLink(SECRET, FILE, 60_000, now);
    expect(verifyFileLink(SECRET, FILE, now + 60_000, sig, now)).toBe(true);
    expect(verifyFileLink(SECRET, FILE, now + 60_000, `${sig.slice(0, -1)}${sig.at(-1) === "0" ? "1" : "0"}`, now)).toBe(false);
    expect(verifyFileLink(SECRET, "file-آخر", now + 60_000, sig, now)).toBe(false);
    expect(verifyFileLink("سر-آخر", FILE, now + 60_000, sig, now)).toBe(false);
    expect(verifyFileLink(SECRET, FILE, now - 1, sig, now)).toBe(false);
    expect(verifyFileLink(SECRET, FILE, "ليس رقمًا", sig, now)).toBe(false);
    // توقيع بطول التوقيع الصحيح لكن بمحارف متعددة البايتات: يُرفض ولا يرمي خطأ داخليًا
    expect(verifyFileLink(SECRET, FILE, now + 60_000, "ع".repeat(sig.length), now)).toBe(false);
    expect(verifyFileLink(SECRET, FILE, now + 60_000, ["a"], now)).toBe(false);
    expect(verifyFileLink(SECRET, FILE, now + 60_000, undefined, now)).toBe(false);
  });
});
