/**
 * نسخ نص إلى الحافظة: واجهة الحافظة حيث تتوفر (ومن سياق آمن)، وإلا تحديد نص مؤقت وأمر النسخ القديم.
 * يعيد هل نجح النسخ؛ وعند الفشل يبقى الرابط ظاهرًا في الصفحة لينسخه المستخدم يدويًا.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // سيُجرَّب الطريق القديم
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.className = "fixed opacity-0";
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}
