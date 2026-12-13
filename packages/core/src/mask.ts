/** تقنيع البريدات والأسماء قبل كتابتها في السجلات (المواصفات 9.2).
 * القاعدة: السجل لا يحوي بريدًا أو اسمًا صريحًا؛ ما يُطبع هو مقنَّع قابل على القراءة بلا هوية. */

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g;

function maskLocal(local: string): string {
  if (local.length <= 2) return `${local[0]}*`;
  return `${local[0]}${"*".repeat(Math.min(local.length - 2, 6))}${local[local.length - 1]}`;
}

function maskDomain(domain: string): string {
  const labels = domain.split(".");
  const tld = labels[labels.length - 1];
  const first = labels[0];
  const head = first.length <= 1 ? first : first[0] + "*".repeat(Math.min(first.length - 1, 5)) + first[first.length - 1];
  return [head, ...labels.slice(1, -1), tld].join(".");
}

/** بريد واحد مقنَّع: يبقى أول وآخر حرف من كل جزء، والوسط نجوم. */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return maskText(email);
  return `${maskLocal(email.slice(0, at))}@${maskDomain(email.slice(at + 1))}`;
}

/** أي نص (رسالة خطأ مثلًا) تُستبدل فيه كل البريدات بصورتها المقنَّعة.
 * (المرحلة 3) ورموز الدخول الطويلة (base64url ≥20 حرفًا: رموز apply/attempts/الدعوة/الاستعادة)
 * تُقنَّع كذلك — سجل الوصول أو الخطأ لا يحمل رمز دخول صالحًا. */
const TOKEN_RE = /[A-Za-z0-9_-]{20,}/g;
export function maskText(text: string): string {
  return text.replace(EMAIL_RE, (m) => maskEmail(m)).replace(TOKEN_RE, (m) => {
    if (m.length < 20) return m;
    return m.slice(0, 2) + "*".repeat(6) + m.slice(-2);
  });
}

/** اسم شخص مقنَّع: الحرف الأول ثم نقطتان، وبقية الاسم نجوم بطول الاسم. */
export function maskName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 1) return "*";
  return `${trimmed[0]}.${"*".repeat(Math.min(trimmed.length - 1, 8))}`;
}
