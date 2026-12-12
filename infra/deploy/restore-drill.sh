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
HOST="$(printf '%s' "$DATABASE_URL" | sed -n 's/.*host=\([^& ]*\).*/\1/p')"
[ -n "$HOST" ] || HOST=/tmp/qiyas-pgdata

LATEST="$(ls -1t "$BACKUP_DIR"/qiyas-*.sql.gz | head -1)"
[ -n "$LATEST" ] || { echo "[FAIL] لا نسخة احتياطية في $BACKUP_DIR"; exit 1; }
echo "[PASS] أحدث نسخة: $LATEST"

DRILL_URL="postgresql://postgres@/${DRILL_DATABASE}?host=${HOST}"
psql "$DATABASE_URL" -c "DROP DATABASE IF EXISTS $DRILL_DATABASE" >/dev/null
psql "$DATABASE_URL" -c "CREATE DATABASE $DRILL_DATABASE" >/dev/null
gunzip -c "$LATEST" | psql "$DRILL_URL" >/dev/null
echo "[PASS] استعادة النسخة إلى قاعدة الفحص $DRILL_DATABASE"

TABLES="companies staff_users candidates tests test_questions invitations test_links attempts attempt_answers pipeline_events files email_log audit_log"
for table in $TABLES; do
  LIVE="$(psql "$DATABASE_URL" -tAc "SELECT count(*) FROM $table")"
  DRILL="$(psql "$DRILL_URL" -tAc "SELECT count(*) FROM $table")"
  if [ "$LIVE" = "$DRILL" ]; then echo "[PASS] $table: $LIVE صفًا في القاعدتين"; else echo "[FAIL] $table: الأصل $LIVE والاستعادة $DRILL"; FAILED=1; fi
done

# فتح التطبيق على قاعدة الاستعادة: الخدمة عليها ونقطة الجاهزية تعمل
if [ "${SKIP_APP_ON_DRILL:-0}" != "1" ]; then
  PORT="${DRILL_PORT:-8090}" DATABASE_URL="$DRILL_URL" pnpm --filter @qiyas/api start >/tmp/qiyas-drill-api.log 2>&1 &
  DRILL_PID=$!
  for _ in $(seq 1 60); do
    curl -sf "http://localhost:${PORT}/readyz" >/dev/null 2>&1 && break
    sleep 1
  done
  if curl -sf "http://localhost:${PORT}/readyz" >/dev/null; then echo "[PASS] الخدمة تعمل على قاعدة الاستعادة ونقطة الجاهزية سليمة"; else echo "[FAIL] الخدمة لم تنهض على قاعدة الاستعادة"; FAILED=1; fi
  kill "$DRILL_PID" 2>/dev/null || true
fi

if [ "${FAILED:-0}" = "1" ]; then echo "نتيجة التمرين: فاشل"; exit 1; fi
echo "نتيجة التمرين: النسخة قابلة للاستعادة فعليًا — $(date -u +%FT%TZ)"
