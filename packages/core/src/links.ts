/**
 * رابط صفحة في تطبيق الواجهة: الموقع ملف ثابت بتوجيه هاش، فرابط البريد يحمل الصفحة في الهاش.
 * والرمز في الهاش لا يُرسل مع طلبات الصفحة ولا يُكتب في سجلات الخادم (المواصفات 9.2).
 */
export function webUrl(webBaseUrl: string, pathAndQuery: string): string {
  return `${webBaseUrl.replace(/\/+$/, "")}/#/${pathAndQuery.replace(/^\/+/, "")}`;
}
