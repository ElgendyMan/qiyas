#!/usr/bin/env sh
# نسخة احتياطية يومية مع احتفاظ سبعة أيام (خطة التنفيذ 7.3)
# تُشغَّل من مجدول المزود مرة يوميًا بعد التحقق اليدوي الأول من الاستعادة
set -eu

# أدوات postgres من PATH، أو من توزيعة pgserver المضمّنة في بيئة الصندوق
if ! command -v pg_dump >/dev/null 2>&1; then
  for candidate in /home/z/.venv/lib/python*/site-packages/pgserver/pginstall/bin; do
    if [ -x "$candidate/pg_dump" ]; then PATH="$candidate:$PATH"; break; fi
  done
fi
command -v pg_dump >/dev/null 2>&1 || { echo "backup failed: pg_dump غير متاح"; exit 1; }

BACKUP_DIR="${BACKUP_DIR:-/var/backups/qiyas}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"

pg_dump "$DATABASE_URL" | gzip > "$BACKUP_DIR/qiyas-$STAMP.sql.gz"

find "$BACKUP_DIR" -name "qiyas-*.sql.gz" -mtime +7 -delete
echo "backup done: qiyas-$STAMP.sql.gz (retention 7 days)"
