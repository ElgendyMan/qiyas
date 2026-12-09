/** رسالة خطأ عند الحقل نفسه — يقرأها قارئ الشاشة فور ظهورها (الرفض يكون عند الحقل: US-C4 وUS-C7). */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span role="alert" className="mt-1 block text-xs text-red-700">
      {message}
    </span>
  );
}
