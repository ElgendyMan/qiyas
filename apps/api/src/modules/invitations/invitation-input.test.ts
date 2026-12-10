import { describe, expect, it } from "vitest";
import { ERROR_CODES, MAX_INVITATION_BATCH } from "@qiyas/contracts";
import { collectInvitationEmails, isEmail, normalizeEmail, parseEmailList } from "./invitation-input.js";

/** خطأ مجال: الحالة والكود والتفاصيل — كما يراها العميل. */
function rejection(run: () => unknown): { code: string; details: Record<string, unknown> } {
  try {
    run();
  } catch (error) {
    const domain = error as { code?: string; details?: Record<string, unknown> };
    expect(domain.code).toBeTruthy();
    return { code: domain.code!, details: domain.details ?? {} };
  }
  throw new Error("كان يجب أن يُرفض الطلب");
}

describe("فحص صيغة البريد", () => {
  it("يقبل الصيغة المفروضة في قاعدة البيانات ويرفض ما يكسرها", () => {
    for (const good of ["sara@example.com", "a.b+c@sub.example.co", "x@y.z", "أحمد@example.com"]) expect(isEmail(good), good).toBe(true);
    for (const bad of ["", "sara", "sara@", "@example.com", "sara@example", "sara@example..com x", "a@b@c.com", "a b@example.com", "sara@example.com\n"]) {
      expect(isEmail(bad), bad).toBe(false);
    }
    expect(isEmail(`${"a".repeat(250)}@example.com`)).toBe(false);
  });

  it("التهذيب: فراغ طرفي وحروف صغيرة — والمتقدم نفسه بالبريد نفسه أياً كانت حالة أحرفه", () => {
    expect(normalizeEmail("  Sara.Ali@Example.COM \n")).toBe("sara.ali@example.com");
  });
});

describe("قراءة ملف CSV", () => {
  it("عمود email بالاسم في أي موضع، وتخطي صف العناوين", () => {
    const parsed = parseEmailList('name,email,city\nسارة,sara@example.com,الرياض\n"علي، محمد",ali@example.com,جدة\n');
    expect(parsed.column).toBe(1);
    expect(parsed.skippedHeader).toBe(true);
    expect(parsed.values).toEqual(["sara@example.com", "ali@example.com"]);
  });

  it("بلا صف عناوين: العمود الأكثر احتواءً على بريد هو عمود البريد", () => {
    const parsed = parseEmailList("سارة,sara@example.com,الرياض\nعلي,ali@example.com,جدة\n");
    expect(parsed).toEqual({ column: 1, skippedHeader: false, values: ["sara@example.com", "ali@example.com"] });
  });

  it("عمود واحد لكل بريد: سطر بريد بلا @ عنوان يُتخطى، وسطر بريد وحده بيانات", () => {
    expect(parseEmailList("Email\na@example.com\nb@example.com\n")).toEqual({ column: 0, skippedHeader: true, values: ["a@example.com", "b@example.com"] });
    expect(parseEmailList("a@example.com\nb@example.com")).toEqual({ column: 0, skippedHeader: false, values: ["a@example.com", "b@example.com"] });
    expect(parseEmailList("someone@example.com")).toEqual({ column: 0, skippedHeader: false, values: ["someone@example.com"] });
  });

  it("العنوان العربي والفاصل «;» من إعدادات إكسل العربية، وعلامة ترتيب البايتات في أول الملف", () => {
    const parsed = parseEmailList("\uFEFFالاسم;البريد الإلكتروني;المدينة\nسارة;sara@example.com;الرياض\n");
    expect(parsed).toEqual({ column: 1, skippedHeader: true, values: ["sara@example.com"] });
  });

  it("الأسطر الفارغة تُهمل، ونهاية ملف بلا سطر جديد، والملف الفارغ بلا قيم", () => {
    expect(parseEmailList("a@example.com\n\nb@example.com").values).toEqual(["a@example.com", "b@example.com"]);
    expect(parseEmailList("   \n\n")).toEqual({ column: 0, skippedHeader: false, values: [] });
  });

  it("حقل مقتبس بفواصل وسطر جديد وعلامات اقتباس مزدوجة", () => {
    const parsed = parseEmailList('name,email\n"ali, mohamed",ali@example.com\n"multi\nline",b@example.com\n"say ""hi""",c@example.com\n');
    expect(parsed.values).toEqual(["ali@example.com", "b@example.com", "c@example.com"]);
  });
});

describe("جمع بريد الدفعة", () => {
  it("لصق نصي: تهذيب ودمج التكرار داخل الدفعة (لا مكرر ولا رسالة ثانية للبريد نفسه)", () => {
    expect(collectInvitationEmails({ emails: [" Sara@Example.com ", "sara@example.com", "Ali@Example.com"] })).toEqual({
      emails: ["sara@example.com", "ali@example.com"],
      field: "emails",
    });
  });

  it("ملف CSV يمر بالمسار نفسه", () => {
    expect(collectInvitationEmails({ csv_text: "email\nA@Example.com\n" })).toEqual({ emails: ["a@example.com"], field: "csv_text" });
  });

  it("ما زاد عن 200 يُرفض كله بإرشاد التقسيم، قبل فحص الصياغة", () => {
    const emails = Array.from({ length: MAX_INVITATION_BATCH + 1 }, (_, index) => `p${index}@example.com`);
    const outcome = rejection(() => collectInvitationEmails({ emails }));
    expect(outcome.code).toBe("BATCH_TOO_LARGE");
    expect(outcome.details).toEqual({ max: 200, received: 201 });
    // والمئتان بالضبط مقبولتان
    expect(collectInvitationEmails({ emails: emails.slice(0, 200) }).emails).toHaveLength(200);
  });

  it("بريد واحد غير صالح يرفض الدفعة كلها برسالة عند الحقل — لا يُرسل شيء", () => {
    const outcome = rejection(() => collectInvitationEmails({ emails: ["sara@example.com", "not-an-email", "x@y@z"] }));
    expect(outcome.code).toBe("VALIDATION");
    expect(outcome.details.fields).toEqual(["emails"]);
    const issues = outcome.details.field_errors as Array<{ field: string; message_ar: string; message_en: string }>;
    expect(issues[0].field).toBe("emails");
    expect(issues[0].message_ar).toContain("not-an-email");
    expect(issues[0].message_en).toContain("x@y@z");
    expect(outcome.details.invalid).toEqual(["not-an-email", "x@y@z"]);
  });

  it("قائمة فارغة أو ملف بلا بريد: رسالة عند الحقل", () => {
    expect(rejection(() => collectInvitationEmails({ emails: ["", "  "] })).details.fields).toEqual(["emails"]);
    const csv = rejection(() => collectInvitationEmails({ csv_text: "email\n" }));
    expect(csv.details.fields).toEqual(["csv_text"]);
    expect((csv.details.field_errors as Array<{ message_ar: string }>)[0].message_ar).toContain("بريد");
  });
});
