/** رسالة خطأ عند الحقل نفسه — يقرأها قارئ الشاشة فور ظهورها (الرفض يكون عند الحقل: US-C4 وUS-C7).
 * id اختياري: يربطها الحقل بـaria-describedby فتعرف التقنيات المساعدة مصدرَ الرسالة. */
export function FieldError({ message, id }: { message?: string; id?: string }) {
  if (!message) return null;
  return (
    <span role="alert" id={id} className="mt-1 block text-xs text-red-700">
      {message}
    </span>
  );
}
