#!/usr/bin/env sh
# نسخة احتياطية يومية مع احتفاظ سبعة أيام (خطة التنفيذ 7.3)
# تُشغَّل من مجدول المزود مرة يوميًا بعد التحقق اليدوي الأول من الاستعادة
set -eu

BACKUP_DIR="${BACKUP_DIR:-/var/backups/qiyas}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"

pg_dump "$DATABASE_URL" | gzip > "$BACKUP_DIR/qiyas-$STAMP.sql.gz"

find "$BACKUP_DIR" -name "qiyas-*.sql.gz" -mtime +7 -delete
echo "backup done: qiyas-$STAMP.sql.gz (retention 7 days)"
