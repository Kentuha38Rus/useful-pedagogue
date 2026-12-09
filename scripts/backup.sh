#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Корень проекта — папка, где лежит docker-compose.yml.
# Скрипт можно запускать из cron из любой директории.
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"

DB_NAME="${DB_NAME:-useful_pedagogue}"
DB_USER="${DB_USER:-pedagogue}"
BUCKET_NAME="${BUCKET_NAME:-juurnal-backup}"
BACKUP_DIR="${BACKUP_DIR:-/tmp}"
S3_ENDPOINT="${S3_ENDPOINT:-https://storage.yandexcloud.net}"
S3_PREFIX="${S3_PREFIX:-db_backups}"

# Иркутск: имена файлов и логи должны быть по местному времени,
# хотя cron на сервере работает в UTC.
export TZ="${TZ:-Asia/Irkutsk}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-ru-central1}"

if [ -f "$PROJECT_ROOT/.env.backup" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$PROJECT_ROOT/.env.backup"
  set +a
fi

SMTP_HOST="${SMTP_HOST:-smtp.yandex.ru}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_FROM="${SMTP_FROM:-${SMTP_USER:-}}"

LOG_DIR="$PROJECT_ROOT/logs"
LOG_FILE="$LOG_DIR/backup.log"
mkdir -p "$BACKUP_DIR" "$LOG_DIR"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

notify() {
  local status="$1"
  local file_name="${2:-}"
  local subject body

  if [ "$status" = "success" ]; then
    subject="✅  Бэкап БД ${file_name} успешно загружен"
    body="Бэкап БД ${file_name} успешно загружен в s3://${BUCKET_NAME}/${S3_PREFIX}/"
  else
    subject="❌  Ошибка бэкапа БД"
    body="Ошибка бэкапа БД. Проверьте лог: ${LOG_FILE}"
  fi

  # Основной канал в РФ — email. Telegram оставлен опционально:
  # если TG_TOKEN/TG_CHAT_ID заполнены, попытка будет, но при блокировке
  # она просто запишет предупреждение в лог.
  if [ -n "${SMTP_USER:-}" ] && [ -n "${SMTP_PASS:-}" ] && [ -n "${MAIL_TO:-}" ]; then
    local msg
    msg="$(mktemp)"
    {
      printf 'From: %s\n' "$SMTP_FROM"
      printf 'To: %s\n' "$MAIL_TO"
      printf 'Subject: %s\n' "$subject"
      printf 'Date: %s\n' "$(date -R)"
      printf 'MIME-Version: 1.0\n'
      printf 'Content-Type: text/plain; charset=UTF-8\n'
      printf '\n%s\n' "$body"
    } > "$msg"

    if ! curl --silent --show-error --max-time 30 \
      --url "smtps://${SMTP_HOST}:${SMTP_PORT}" --ssl-reqd \
      --user "${SMTP_USER}:${SMTP_PASS}" \
      --mail-from "$SMTP_FROM" --mail-rcpt "$MAIL_TO" \
      --upload-file "$msg"; then
      log "WARN: не удалось отправить email-уведомление"
    fi
    rm -f "$msg"
  fi

  if [ -n "${TG_TOKEN:-}" ] && [ -n "${TG_CHAT_ID:-}" ]; then
    if ! curl --silent --show-error --max-time 10 \
      --url "https://api.telegram.org/bot${TG_TOKEN}/sendMessage" \
      --data-urlencode "chat_id=${TG_CHAT_ID}" \
      --data-urlencode "text=${subject}" >/dev/null; then
      log "WARN: Telegram недоступен (блокировка/сеть); email остаётся основным каналом"
    fi
  fi

  if [ -z "${SMTP_USER:-}" ] && [ -z "${TG_TOKEN:-}" ]; then
    log "WARN: уведомления не настроены — заполните .env.backup"
  fi
}

on_error() {
  local code=$?
  log "ERROR: непредвиденная ошибка на строке ${1} (exit ${code})"
  notify "failure" || true
  exit "$code"
}
trap 'on_error $LINENO' ERR

log "=== start backup ==="
log "database=${DB_NAME}, user=${DB_USER}, bucket=${BUCKET_NAME}/${S3_PREFIX}"

for bin in docker gzip curl; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    log "ERROR: не найдена команда ${bin}"
    notify "failure" || true
    exit 1
  fi
done

if ! command -v aws >/dev/null 2>&1; then
  log "ERROR: AWS CLI не найден. Установите aws и настройте aws configure."
  notify "failure" || true
  exit 1
fi

TS="$(date +%Y-%m-%d_%H-%M-%S)"
FILENAME="backup_${TS}.sql.gz"
FILE="${BACKUP_DIR}/${FILENAME}"

if ! docker compose exec -T postgres pg_dump -U "$DB_USER" -d "$DB_NAME" | gzip > "$FILE"; then
  log "ERROR: pg_dump завершился с ошибкой"
  notify "failure" || true
  exit 1
fi

if [ ! -s "$FILE" ]; then
  log "ERROR: создан пустой файл дампа ${FILE}"
  notify "failure" || true
  exit 1
fi

SIZE="$(du -h "$FILE" | awk '{print $1}')"
log "dump created: ${FILE} (${SIZE})"

upload_to_s3() {
  if aws --endpoint-url "$S3_ENDPOINT" s3 cp "$FILE" \
    "s3://${BUCKET_NAME}/${S3_PREFIX}/${FILENAME}" \
    --storage-class COLD; then
    return 0
  fi

  # AWS CLI может не знать класс COLD (его нет в списке AWS).
  # Yandex Object Storage принимает COLD через S3 API — пробуем s3api.
  log "WARN: s3 cp с COLD не сработал, повторяю через s3api put-object"
  aws --endpoint-url "$S3_ENDPOINT" s3api put-object \
    --bucket "$BUCKET_NAME" \
    --key "${S3_PREFIX}/${FILENAME}" \
    --body "$FILE" \
    --content-type "application/gzip" \
    --storage-class COLD
}

if ! upload_to_s3; then
  log "ERROR: загрузка в S3 не удалась; файл оставлен для разбора: ${FILE}"
  notify "failure" || true
  exit 1
fi

log "uploaded: s3://${BUCKET_NAME}/${S3_PREFIX}/${FILENAME}"

rm -f "$FILE"
notify "success" "$FILENAME" || true
log "=== done ==="
