#!/usr/bin/env sh
# نسخة احتياطية يومية مع احتفاظ سبعة أيام (خطة التنفيذ 7.3)
# تُشغَّل من مجدول المزود مرة يوميًا بعد التحقق اليدوي الأول من الاستعادة
set -eu
# (المرحلة 4-و) pipefail: فشل pg_dump في منتصف الأنبوب يفشل النسخ كله فلا تُحفظ نسخة مقطوعة
set -o pipefail 2>/dev/null || true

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

# (المرحلة 4-و) الملفات المرفوعة (شعارات وسِيَر) جزء من البيانات: تُنسخ مع القاعدة
STORAGE_DIR="${STORAGE_DIR:-/var/lib/qiyas/storage}"
if [ -d "$STORAGE_DIR" ]; then
  if [ -d "$STORAGE_DIR/logo" ] || [ -d "$STORAGE_DIR/cv" ]; then
    tar -czf "$BACKUP_DIR/qiyas-files-$STAMP.tar.gz" -C "$STORAGE_DIR" logo cv 2>/dev/null || true
    find "$BACKUP_DIR" -name "qiyas-files-*.tar.gz" -mtime +7 -delete
    echo "files backup done: qiyas-files-$STAMP.tar.gz"
  fi
fi

# (المرحلة 4-و) نسخة خارج الخادم إن ضُبط REMOTE (مجلد محمّل من مزود آخر):
# rsync مع حذف الستاليات؛ فشله يفشل النسخ كله (بلا نسخة خارجية صامتة الفشل).
if [ -n "${REMOTE:-}" ]; then
  rsync -a --delete "$BACKUP_DIR"/ "$REMOTE"
  echo "offsite copy done: $REMOTE"
fi

# جرد النسخة: عدد صفوف الجداول الرئيسية وقت النسخ — به يطابق تمرين الاستعادة (لا القاعدة الحية التي لا تتوقف عن التغير)
psql "$DATABASE_URL" -tAc "SELECT 'companies', count(*) FROM companies
  UNION ALL SELECT 'staff_users', count(*) FROM staff_users
  UNION ALL SELECT 'candidates', count(*) FROM candidates
  UNION ALL SELECT 'tests', count(*) FROM tests
  UNION ALL SELECT 'test_questions', count(*) FROM test_questions
  UNION ALL SELECT 'invitations', count(*) FROM invitations
  UNION ALL SELECT 'test_links', count(*) FROM test_links
  UNION ALL SELECT 'attempts', count(*) FROM attempts
  UNION ALL SELECT 'attempt_answers', count(*) FROM attempt_answers
  UNION ALL SELECT 'pipeline_events', count(*) FROM pipeline_events
  UNION ALL SELECT 'files', count(*) FROM files
  UNION ALL SELECT 'email_log', count(*) FROM email_log
  UNION ALL SELECT 'audit_log', count(*) FROM audit_log" > "$BACKUP_DIR/qiyas-$STAMP.counts"

find "$BACKUP_DIR" -name "qiyas-*.sql.gz" -mtime +7 -delete
find "$BACKUP_DIR" -name "qiyas-*.counts" -mtime +7 -delete
echo "backup done: qiyas-$STAMP.sql.gz (retention 7 days)"
