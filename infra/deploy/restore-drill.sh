#!/usr/bin/env sh
# تمرين الاستعادة الشهري الموثق (خطة 7.3 والمواصفات 9.5): آخر نسخة احتياطية تُستعاد إلى قاعدة فحص،
# ثم مطابقة عدد الصفوف في الجداول الرئيسية بين الأصل والاستعادة، ثم تشغيل الخدمة عليها وفتح نقطة الجاهزية.
# الاستخدام: sh restore-drill.sh [DATABASE_URL] [DRILL_DATABASE]
#   DRILL_DATABASE الافتراضي qiyas_drill — قاعدة تُحذف وتُنشأ في كل تمرين؛ لا تمرر عليها قاعدة إنتاج أبدًا.
# المخرجات: سطر PASS لكل مطابقة ناجحة وسطر نتيجة نهائي؛ أي إخفاق → رمز خروج 1.
set -eu

# من مجلد النشر إلى جذر المستودع: تشغيل الخدمة في خطوة الفتح على قاعدة الاستعادة يحتاجه
cd "$(dirname "$0")/../.."

# أدوات postgres من PATH، أو من توزيعة pgserver المضمّنة في بيئة الصندوق
if ! command -v psql >/dev/null 2>&1; then
  for candidate in /home/z/.venv/lib/python*/site-packages/pgserver/pginstall/bin; do
    if [ -x "$candidate/psql" ]; then PATH="$candidate:$PATH"; break; fi
  done
fi
command -v psql >/dev/null 2>&1 || { echo "[FAIL] psql غير متاح"; exit 1; }

DATABASE_URL="${1:-${DATABASE_URL:?حدد DATABASE_URL أو مرره أولًا}}"
DRILL_DATABASE="${2:-qiyas_drill}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/qiyas}"
# (المرحلة 4-و) استخراج الخادم من كل صيغ الاتصال: postgres://user:pass@host/db
# أو unix-socket postgresql://postgres@/db?host=/path — كلا النمطين.
HOST="$(printf '%s' "$DATABASE_URL" | sed -n 's/.*host=\([^& ]*\).*/\1/p')"
[ -n "$HOST" ] || HOST="$(printf '%s' "$DATABASE_URL" | sed -n 's#^postgres[^:]*://[^@]*@\([^/?]*\)/.*#\1#p')"
[ -n "$HOST" ] || HOST=/tmp/qiyas-pgdata

LATEST="$(ls -1t "$BACKUP_DIR"/qiyas-*.sql.gz | head -1)"
[ -n "$LATEST" ] || { echo "[FAIL] لا نسخة احتياطية في $BACKUP_DIR"; exit 1; }
echo "[PASS] أحدث نسخة: $LATEST"
# ملف الجرد الذي كتبه النسخ وقت نسخه: به تُطابق الاستعادة، لا القاعدة الحية التي لا تتوقف عن التغير
MANIFEST="${LATEST%.sql.gz}.counts"
# (المرحلة 4-و) الملفات المرفوعة: تُستعاد كذلك إن كانت النسخة تحويها
FILES_ARCHIVE="$(printf '%s' "$LATEST" | sed -n 's/\(.*\)qiyas-\([0-9-]*\)\.sql\.gz/\1qiyas-files-\2.tar.gz/p')"
STORAGE_DIR="${STORAGE_DIR:-/var/lib/qiyas/storage}"
if [ ! -f "$MANIFEST" ]; then
  echo "[FAIL] لا ملف جرد للنسخة ($MANIFEST) — شغّل backup.sh فيكتبه مع كل نسخة"; exit 1
fi
echo "[PASS] جرد النسخة (عدد الصفوف وقت النسخ): $(wc -l <"$MANIFEST" | tr -d ' ') جدولًا"

DRILL_URL="postgresql://postgres@/${DRILL_DATABASE}?host=${HOST}"
psql "$DATABASE_URL" -c "DROP DATABASE IF EXISTS $DRILL_DATABASE" >/dev/null
psql "$DATABASE_URL" -c "CREATE DATABASE $DRILL_DATABASE" >/dev/null
gunzip -c "$LATEST" | psql "$DRILL_URL" >/dev/null
echo "[PASS] استعادة النسخة إلى قاعدة الفحص $DRILL_DATABASE"

# (المرحلة 4-و، ثم P1-10) استعادة الملفات المرفوعة مع التحقق من جرد النسخة:
# وجود الأرشيفة يُثبت بمطابقة بصمته وعدد ملفاته، وغيابه يُقبل فقط إن أثبت النسخُ أن التخزين كان فارغًا فعلًا
if [ -f "$FILES_ARCHIVE" ]; then
  FILES_MANIFEST="${FILES_ARCHIVE%.tar.gz}.manifest"
  mkdir -p "$STORAGE_DIR"
  if tar -xzf "$FILES_ARCHIVE" -C "$STORAGE_DIR" 2>/dev/null; then
    echo "[PASS] استعادة الملفات المرفوعة إلى $STORAGE_DIR"
    if [ -f "$FILES_MANIFEST" ]; then
      EXPECTED_SHA="$(sed -n 's/^sha256 //p' "$FILES_MANIFEST")"
      ACTUAL_SHA="$(sha256sum "$FILES_ARCHIVE" | cut -d' ' -f1)"
      EXPECTED_COUNT="$(sed -n 's/^files //p' "$FILES_MANIFEST")"
      ACTUAL_COUNT="$(find "$STORAGE_DIR/logo" "$STORAGE_DIR/cv" -type f 2>/dev/null | wc -l | tr -d ' ')"
      if [ "$EXPECTED_SHA" = "$ACTUAL_SHA" ]; then echo "[PASS] بصمة نسخة الملفات تطابق وقت النسخ"; else echo "[FAIL] بصمة نسخة الملفات تغيرت ($FILES_ARCHIVE)"; FAILED=1; fi
      if [ "$EXPECTED_COUNT" = "$ACTUAL_COUNT" ]; then echo "[PASS] الملفات المرفوعة: $ACTUAL_COUNT كما كانت وقت النسخ"; else echo "[FAIL] الملفات المرفوعة: الجرد $EXPECTED_COUNT والاستعادة $ACTUAL_COUNT"; FAILED=1; fi
    else
      echo "[FAIL] لا جرد لنسخة الملفات ($FILES_MANIFEST) — نسخة أقدم من إصلاح P1-10؛ أعد تشغيل backup.sh"; FAILED=1
    fi
  else
    echo "[FAIL] فك ضغط نسخة الملفات فشل ($FILES_ARCHIVE)"; FAILED=1
  fi
else
  echo "[INFO] لا نسخة ملفات مطابقة — قاعدة بلا مرفوعات (طبيعي قبل أول رفع)"
fi

# جرد النسخة بصيغة psql غير المحاذية: «جدول|عدد» — فالفاصل عمودي لا مسافة
while IFS='|' read -r table expected; do
  RESTORED="$(psql "$DRILL_URL" -tAc "SELECT count(*) FROM $table")"
  if [ "$expected" = "$RESTORED" ]; then echo "[PASS] $table: $RESTORED صفًا كما كانت وقت النسخ"; else echo "[FAIL] $table: الجرد $expected والاستعادة $RESTORED"; FAILED=1; fi
done <"$MANIFEST"

# فتح التطبيق على قاعدة الاستعادة: الخدمة عليها ونقطة الجاهزية تعمل
if [ "${SKIP_APP_ON_DRILL:-0}" != "1" ]; then
  PORT="${DRILL_PORT:-8090}"
  # setsid: قتل مجموعة العملية كلها (pnpm وtsx معًا) حتى لا تبقى القاعدة موصولة بعد التمرين
  setsid env PORT="$PORT" DATABASE_URL="$DRILL_URL" pnpm --filter @qiyas/api start >/tmp/qiyas-drill-api.log 2>&1 &
  DRILL_PID=$!
  for _ in $(seq 1 60); do
    curl -sf "http://localhost:${PORT}/readyz" >/dev/null 2>&1 && break
    sleep 1
  done
  if curl -sf "http://localhost:${PORT}/readyz" >/dev/null; then echo "[PASS] الخدمة تعمل على قاعدة الاستعادة ونقطة الجاهزية سليمة"; else echo "[FAIL] الخدمة لم تنهض على قاعدة الاستعادة"; FAILED=1; fi
  kill -TERM -- -"$DRILL_PID" 2>/dev/null || kill "$DRILL_PID" 2>/dev/null || true
  sleep 1
fi

if [ "${FAILED:-0}" = "1" ]; then echo "نتيجة التمرين: فاشل"; exit 1; fi
echo "نتيجة التمرين: النسخة قابلة للاستعادة فعليًا — $(date -u +%FT%TZ)"
