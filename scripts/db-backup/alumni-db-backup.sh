#!/bin/bash
#
# IK ALUMNI の本番 DB を、手元の Mac に暗号化して取るスクリプト。
# 使い方と準備は scripts/db-backup/README.md を参照。
#
#   alumni-db-backup.sh setup              初回の準備（接続情報と鍵をキーチェーンに入れる）
#   alumni-db-backup.sh                    バックアップを1回取り、検査する
#   alumni-db-backup.sh try-restore [file] Mac の中の使い捨て DB に戻して件数を照合する
#
# 守っていること:
# - 暗号化前のダンプはファイルにしない（pg_dump から age へパイプで渡す）
# - DB のパスワードは、引数、環境変数、ファイルに載せない（標準入力で渡す）
# - データの中身は画面に出さない（表の名前と件数だけ）
#
# macOS 標準の bash 3.2 で動くように書いている。

set -u
set -o pipefail
umask 077
export LC_ALL=C
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

SERVICE="ik-alumni-db-backup"
BASE="${IK_ALUMNI_BACKUP_DIR:-$HOME/ik-alumni-backup}"
KEYCHAIN="${IK_ALUMNI_BACKUP_KEYCHAIN:-}"
DATA="$BASE/data"
LOCK="$BASE/.lock"
KEEP_DAYS=90
KEEP_MIN=4

# 検査で「入っていること」を必須にする表
MAIN_TABLES="public.users public.members public.accounts public.subscriptions
public.contacts public.goods_preorders public.goods_preorder_items
public.ticket_orders public.ticket_reservations public.ticket_seats
public.ticket_tickets drizzle.__drizzle_migrations"
# 0 件なら異常とみなす表
NON_EMPTY_TABLES="public.users public.members drizzle.__drizzle_migrations"

FINISHED=0
OWN_LOCK=0
PARTIAL=""
RESTORE_DIR=""
SOCK_DIR=""
PG_BIN=""

die() {
  echo "" >&2
  echo "理由: $1" >&2
  exit 1
}

cleanup() {
  trap '' INT TERM HUP
  [ -n "$PARTIAL" ] && rm -f "$PARTIAL"
  if [ -n "$RESTORE_DIR" ] && [ -d "$RESTORE_DIR" ]; then
    [ -f "$RESTORE_DIR/pg/postmaster.pid" ] &&
      "$PG_BIN/pg_ctl" -D "$RESTORE_DIR/pg" -m immediate -w stop >/dev/null 2>&1
    rm -rf "$RESTORE_DIR"
  fi
  [ -n "$SOCK_DIR" ] && rm -rf "$SOCK_DIR"
  [ "$OWN_LOCK" = 1 ] && rm -rf "$LOCK"
  if [ "$FINISHED" != 1 ]; then
    echo "==============================" >&2
    echo " 失敗（最後まで終わっていません）" >&2
    echo "==============================" >&2
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

kc_get() {
  local out
  out=$(security find-generic-password -s "$SERVICE" -a "$1" -w ${KEYCHAIN:+"$KEYCHAIN"} 2>/dev/null) || return 1
  printf '%s' "$out" | base64 -d
}

# 値を引数に載せないよう、security -i に標準入力で渡す（printf は bash の組み込み）
kc_set() {
  local hex
  hex=$(printf '%s' "$2" | base64 | tr -d '\n' | xxd -p | tr -d '\n')
  printf 'add-generic-password -U -s %s -a %s -X %s %s\n' "$SERVICE" "$1" "$hex" "$KEYCHAIN" |
    security -i >/dev/null 2>&1
  [ "$(kc_get "$1")" = "$2" ] || die "キーチェーンに保存できませんでした（項目: $1）"
}

prepare_dirs() {
  mkdir -p "$DATA" || die "保存先のフォルダを作れません"
  chmod 700 "$BASE" "$DATA" || die "保存先の権限を設定できません"
  local real
  real=$(cd "$DATA" && pwd -P) || die "保存先を確認できません"
  case "$real/" in
    */Library/Mobile\ Documents/* | */Library/CloudStorage/* | */Dropbox*/* | */Google\ Drive/* | */OneDrive*/* | "$HOME"/Desktop/* | "$HOME"/Documents/*)
      die "保存先がクラウド同期されるフォルダの中です。IK_ALUMNI_BACKUP_DIR を変えてください" ;;
  esac
  local dir="$real"
  while [ "$dir" != "/" ]; do
    [ -e "$dir/.git" ] && die "保存先が git のリポジトリの中です。リポジトリの外にしてください"
    dir=$(dirname "$dir")
  done
}

take_lock() {
  if ! mkdir "$LOCK" 2>/dev/null; then
    local pid
    pid=$(cat "$LOCK/pid" 2>/dev/null || true)
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      die "別のバックアップか復元が実行中です"
    fi
    rm -rf "$LOCK"
    mkdir "$LOCK" || die "ロックを取れません"
  fi
  OWN_LOCK=1
  echo $$ >"$LOCK/pid"
}

pg_major() {
  "$1/pg_dump" --version 2>/dev/null | sed -E 's/.* ([0-9]+)(\.[0-9]+.*)?$/\1/; s/^.*\) ([0-9]+).*/\1/'
}

pg_bin_candidates() {
  if [ -n "${IK_ALUMNI_BACKUP_PG_BINDIR:-}" ]; then
    echo "$IK_ALUMNI_BACKUP_PG_BINDIR"
    return
  fi
  local d
  for d in /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin /opt/homebrew/opt/libpq/bin /usr/local/opt/libpq/bin; do
    [ -x "$d/pg_dump" ] && echo "$d"
  done
}

# $1 以上で、いちばん近いバージョンの bin を返す。$2 があれば、そのコマンドを含むものに限る
find_pg_bin() {
  local d m best="" best_m=9999
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    [ -x "$d/${2:-pg_dump}" ] || continue
    m=$(pg_major "$d")
    case "$m" in '' | *[!0-9]*) continue ;; esac
    if [ "$m" -ge "$1" ] && [ "$m" -lt "$best_m" ]; then
      best="$d"
      best_m="$m"
    fi
  done <<EOF
$(pg_bin_candidates)
EOF
  [ -n "$best" ] && echo "$best"
}

require_age() {
  command -v age >/dev/null && command -v age-keygen >/dev/null ||
    die "age が入っていません。brew install age を実行してください"
}

# 子プロセスを端末から切り離して動かす。こうすると psql / pg_dump の -W が
# パスワードを端末ではなく標準入力から読む
DETACH='use POSIX qw(setsid);
pipe(my $r, my $w) or die "pipe: $!";
my $pid = fork; die "fork: $!" unless defined $pid;
if ($pid == 0) {
  close $r; open(STDERR, ">&", $w) or die "dup: $!";
  setsid(); exec { $ARGV[0] } @ARGV; die "exec: $!";
}
close $w;
$SIG{$_} = sub { kill "TERM", $pid } for qw(INT TERM HUP);
while (my $line = <$r>) {
  $line =~ s/^(?:Password: )+//;
  print STDERR $line if $line =~ /\S/;
}
while (waitpid($pid, 0) == -1) { last unless $!{EINTR}; }
exit(($? & 127) ? 128 + ($? & 127) : $? >> 8);'

with_password() {
  printf '%s\n' "$DB_PASSWORD" | /usr/bin/perl -e "$DETACH" "$@"
}

remote_sql() {
  with_password "$PG_BIN/psql" -X -W -v ON_ERROR_STOP=1 -At -c "$1"
}

decrypt() {
  printf '%s\n' "$IDENTITY" | age -d -i - "$1"
}

# 暗号化されたダンプを最後まで読み、「表の名前 件数」だけを出す
count_dump() {
  decrypt "$1" | "$PG_BIN/pg_restore" -f - | awk '
    !incopy && /^COPY .* FROM stdin;$/ { t = $2; n = 0; incopy = 1; next }
    incopy && $0 == "\\." { print t, n; incopy = 0; next }
    incopy { n++ }
    END { if (incopy) exit 3 }
  '
}

lookup() {
  awk -v t="$2" '$1 == t { print $2 }' "$1"
}

cmd_setup() {
  require_age
  [ -n "$(find_pg_bin 0)" ] || die "pg_dump が入っていません。brew install postgresql@17 を実行してください"
  prepare_dirs

  echo "1/2 接続先"
  echo "Supabase の画面の Connect から、Session pooler の接続文字列をコピーして貼り、Enter。"
  echo "（[YOUR-PASSWORD] のままでよい。貼っても画面には出ません）"
  local url rest user host port db
  IFS= read -rs url || die "入力がありません"
  echo ""
  case "$url" in
    postgresql://*@* | postgres://*@*) ;;
    *) die "postgresql:// で始まる接続文字列ではありません" ;;
  esac
  rest="${url#*://}"
  user="${rest%@*}"
  user="${user%%:*}"
  rest="${rest##*@}"
  url=""
  case "$rest" in */*) ;; *) die "接続文字列に DB 名がありません" ;; esac
  db="${rest#*/}"
  db="${db%%\?*}"
  rest="${rest%%/*}"
  case "$rest" in *:*) ;; *) die "接続文字列にポート番号がありません" ;; esac
  host="${rest%:*}"
  port="${rest##*:}"
  [ -n "$user" ] && [ -n "$host" ] && [ -n "$port" ] && [ -n "$db" ] || die "接続文字列を読み取れません"
  [ "$port" = 6543 ] && die "これは Transaction pooler（6543）です。Session pooler（5432）の方を貼ってください"

  echo "DB のパスワードを貼って Enter（画面には出ません）"
  local pw
  IFS= read -rs pw || die "入力がありません"
  echo ""
  [ -n "$pw" ] || die "パスワードが空です"

  kc_set host "$host"
  kc_set port "$port"
  kc_set user "$user"
  kc_set dbname "$db"
  kc_set password "$pw"
  pw=""
  echo "接続情報をキーチェーンに入れました。"

  echo ""
  echo "2/2 暗号化の鍵"
  if kc_get age-identity >/dev/null; then
    echo "鍵はすでにあります。そのまま使います（作り直すと過去のバックアップが開けなくなるため）。"
  else
    local key ans pasted
    echo "このバックアップ用の鍵の控えを、すでに持っていますか（Mac を買い替えたときなど）。"
    printf '持っているなら y、初めてなら n: '
    read -r ans || die "入力がありません"
    case "$ans" in
      y | Y)
        echo "控えてある AGE-SECRET-KEY-1... を貼って Enter（画面には出ません）"
        IFS= read -rs key || die "入力がありません"
        echo ""
        printf '%s\n' "$key" | age-keygen -y >/dev/null 2>&1 || die "鍵として読めません"
        ;;
      n | N)
        key=$(age-keygen 2>/dev/null | grep '^AGE-SECRET-KEY-') || die "鍵を作れません"
        printf '%s' "$key" | pbcopy || die "クリップボードに入れられません"
        echo "新しい鍵をクリップボードに入れました。"
        echo "パスワード管理ツールに新しい項目を作り、貼って保存してください。"
        echo "この控えがないと、Mac が壊れたときにバックアップを開けません。"
        echo "保存できたら、パスワード管理ツールからコピーし直して、ここに貼って Enter（画面には出ません）"
        IFS= read -rs pasted || die "入力がありません"
        echo ""
        printf '' | pbcopy
        [ "$pasted" = "$key" ] || die "貼られた値が、作った鍵と違います。鍵は保存していません。setup をもう一度実行してください（今回の控えは消してかまいません）"
        pasted=""
        ;;
      *) die "y か n で答えてください" ;;
    esac
    kc_set age-identity "$key"
    key=""
    echo "鍵をキーチェーンに入れました。"
  fi

  local self="$0"
  if [ ! "$self" -ef "$BASE/backup.sh" ]; then
    cp "$self" "$BASE/backup.sh" || die "スクリプトを保存先へ写せません"
  fi
  chmod 700 "$BASE/backup.sh"

  FINISHED=1
  echo ""
  echo "準備ができました。これからは、この1行でバックアップが取れます:"
  echo ""
  echo "  $BASE/backup.sh"
}

cmd_backup() {
  require_age
  prepare_dirs
  take_lock
  # 強制終了などで前回残ったものを片づける
  local stale
  for stale in "$DATA"/*.partial "$BASE"/.restore.*; do
    [ -e "$stale" ] || continue
    [ -f "$stale/pg/postmaster.pid" ] && kill -QUIT "$(head -n 1 "$stale/pg/postmaster.pid")" 2>/dev/null
    rm -rf "$stale"
  done

  local host port user db
  host=$(kc_get host) && port=$(kc_get port) && user=$(kc_get user) && db=$(kc_get dbname) &&
    DB_PASSWORD=$(kc_get password) && IDENTITY=$(kc_get age-identity) ||
    die "キーチェーンに準備がありません。先に setup を実行してください"

  echo "これから接続する先"
  echo "  ホスト   : $host:$port"
  echo "  ユーザー : $user"
  echo "  DB       : $db"
  printf 'IK ALUMNI の本番で合っていますか。合っていれば y と Enter: '
  local ans=""
  read -r ans || true
  case "$ans" in
    y | Y) ;;
    *) die "中止しました。接続も取得もしていません" ;;
  esac

  local v
  for v in $(env | sed -n 's/^\(PG[A-Z_]*\)=.*/\1/p'); do unset "$v"; done
  export PGHOST="$host" PGPORT="$port" PGUSER="$user" PGDATABASE="$db" PGCONNECT_TIMEOUT=15
  case "$host" in
    127.0.0.1 | localhost) export PGSSLMODE=disable ;;
    *) export PGSSLMODE=require ;;
  esac
  export PGGSSENCMODE=disable

  PG_BIN=$(find_pg_bin 0 psql) || die "psql が入っていません。brew install postgresql@17 を実行してください"
  local server_num server_major
  server_num=$(remote_sql "show server_version_num") || die "DB に接続できません（上のメッセージを参照。パスワードを変えた場合は setup をやり直す）"
  case "$server_num" in '' | *[!0-9]*) die "DB のバージョンを読めません" ;; esac
  server_major=$((server_num / 10000))
  PG_BIN=$(find_pg_bin "$server_major") ||
    die "DB は PostgreSQL $server_major ですが、合う pg_dump がありません。brew install postgresql@$server_major を実行してください"

  local is_alumni
  is_alumni=$(remote_sql "select to_regclass('public.members') is not null and to_regclass('public.ticket_orders') is not null") ||
    die "DB の中の表を確認できません"
  [ "$is_alumni" = t ] || die "接続先に members / ticket_orders がありません。IK ALUMNI の DB ではないようです"

  local other_schemas
  other_schemas=$(remote_sql "select coalesce(string_agg(distinct schemaname, ', '), '') from pg_tables
    where schemaname !~ '^pg_' and schemaname not in ('information_schema', 'public', 'drizzle',
      'auth', 'storage', 'realtime', '_realtime', 'vault', 'extensions', 'graphql', 'graphql_public',
      'pgbouncer', 'pgsodium', 'pgsodium_masks', 'net', 'cron', 'supabase_migrations', 'supabase_functions', '_analytics')") ||
    die "DB のスキーマ一覧を確認できません"

  local stamp final
  stamp=$(date +%Y%m%d-%H%M%S)
  final="$DATA/alumni-$stamp.dump.age"
  [ -e "$final" ] && die "同じ名前のファイルがすでにあります。1秒おいてやり直してください"
  PARTIAL="$final.partial"

  local recipient
  recipient=$(printf '%s\n' "$IDENTITY" | age-keygen -y) || die "キーチェーンの鍵を読めません"

  echo "取得しています..."
  with_password "$PG_BIN/pg_dump" -W --format=custom --schema=public --schema=drizzle |
    age -r "$recipient" >"$PARTIAL"
  local st=("${PIPESTATUS[@]}")
  [ "${st[0]}" = 0 ] || die "pg_dump が途中で失敗しました（上のメッセージを参照）"
  [ "${st[1]}" = 0 ] || die "暗号化に失敗しました（ディスクの空きも確認してください）"

  echo "検査しています..."
  local counts="$LOCK/counts"
  count_dump "$PARTIAL" >"$counts" || die "取ったファイルを復号して最後まで読めません"

  local t n
  for t in $MAIN_TABLES; do
    [ -n "$(lookup "$counts" "$t")" ] || die "取ったファイルに $t が入っていません"
  done
  for t in $NON_EMPTY_TABLES; do
    n=$(lookup "$counts" "$t")
    [ "$n" -gt 0 ] || die "$t が 0 件です。接続先かデータがおかしい可能性があります"
  done

  chmod 600 "$PARTIAL" || die "ファイルの権限を設定できません"
  mv -n "$PARTIAL" "$final"
  [ ! -e "$PARTIAL" ] && [ -s "$final" ] || die "ファイルを保存できません"
  PARTIAL=""

  # 古いものを消すのは、新しいものが検査に通って保存できた後だけ。新しい順に KEEP_MIN 個は残す
  local cutoff f d i=0 deleted=0
  cutoff=$(date -v-${KEEP_DAYS}d +%Y%m%d)
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    i=$((i + 1))
    [ "$i" -le "$KEEP_MIN" ] && continue
    d="${f#alumni-}"
    d="${d%%-*}"
    if [ "$d" -lt "$cutoff" ]; then
      rm -f "$DATA/$f" && deleted=$((deleted + 1))
    fi
  done <<EOF
$(ls "$DATA" | grep -E '^alumni-[0-9]{8}-[0-9]{6}\.dump\.age$' | sort -r)
EOF

  local bytes total
  bytes=$(stat -f %z "$final")
  total=$(wc -l <"$counts" | tr -d ' ')
  echo ""
  echo "=============================="
  echo " 成功  $(date '+%Y-%m-%d %H:%M')"
  echo "=============================="
  echo "ファイル : $final"
  echo "サイズ   : $(awk -v b="$bytes" 'BEGIN { printf "%.2f MB (%d bytes)", b / 1048576, b }')"
  echo "復号     : OK（最後まで読めた）"
  echo "表の数   : $total"
  echo "主な表と件数:"
  for t in $MAIN_TABLES; do
    printf '  %-30s %8s 件\n' "$t" "$(lookup "$counts" "$t")"
  done
  echo "${KEEP_DAYS}日より古くて消したもの: $deleted 個"
  if [ -n "$other_schemas" ]; then
    echo "注意: このバックアップに入っていないスキーマに表があります: $other_schemas"
  fi
  FINISHED=1
}

cmd_try_restore() {
  require_age
  prepare_dirs
  take_lock

  local file="${1:-}"
  if [ -z "$file" ]; then
    file=$(ls "$DATA" | grep -E '^alumni-[0-9]{8}-[0-9]{6}\.dump\.age$' | sort | tail -n 1)
    [ -n "$file" ] || die "$DATA にバックアップがありません"
    file="$DATA/$file"
  fi
  [ -f "$file" ] || die "ファイルがありません: $file"
  IDENTITY=$(kc_get age-identity) || die "キーチェーンに鍵がありません。先に setup を実行してください"

  PG_BIN=$(find_pg_bin 0 initdb) ||
    die "使い捨て DB を作る道具（initdb）がありません。brew install postgresql@17 を実行してください"
  local v
  for v in $(env | sed -n 's/^\(PG[A-Z_]*\)=.*/\1/p'); do unset "$v"; done

  echo "対象: $file"
  echo "使い捨て DB を作って戻しています（終わると、成否にかかわらず消します）..."
  RESTORE_DIR=$(mktemp -d "$BASE/.restore.XXXXXX") || die "作業フォルダを作れません"
  # ソケットのパスには長さの上限があるので、短い場所に置く
  SOCK_DIR=$(mktemp -d /tmp/ikab.XXXXXX) || die "作業フォルダを作れません"

  "$PG_BIN/initdb" -A trust -E UTF8 --no-locale -U restore -D "$RESTORE_DIR/pg" >/dev/null ||
    die "使い捨て DB を作れません"
  "$PG_BIN/pg_ctl" -D "$RESTORE_DIR/pg" -l "$RESTORE_DIR/server.log" -w \
    -o "-k $SOCK_DIR -c listen_addresses='' -c fsync=off" start >/dev/null ||
    die "使い捨て DB を起動できません"
  export PGHOST="$SOCK_DIR" PGUSER=restore PGDATABASE=postgres

  decrypt "$file" |
    "$PG_BIN/pg_restore" --clean --if-exists --no-owner --no-privileges --exit-on-error -d postgres
  local st=("${PIPESTATUS[@]}")
  [ "${st[1]}" = 0 ] || die "復元に失敗しました（上のメッセージを参照）"
  [ "${st[0]}" = 0 ] || die "復号に失敗しました（鍵が違うか、ファイルが壊れています）"

  local expected="$LOCK/expected" actual="$LOCK/actual"
  count_dump "$file" | sort >"$expected" || die "ファイルの件数を数えられません"
  "$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -At -F ' ' >"$actual.raw" <<'SQL' || die "復元した DB の件数を数えられません"
select format('select %L, count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename)
from pg_tables where schemaname in ('public', 'drizzle') \gexec
SQL
  sort "$actual.raw" >"$actual"

  echo ""
  echo "主な表と件数（復元した DB）:"
  local t
  for t in $MAIN_TABLES; do
    printf '  %-30s %8s 件\n' "$t" "$(lookup "$actual" "$t")"
  done
  if ! cmp -s "$expected" "$actual"; then
    echo "ファイルと違う表（< ファイル、> 復元した DB）:" >&2
    diff "$expected" "$actual" >&2
    die "復元した件数が、ファイルの件数と合いません"
  fi
  echo ""
  echo "=============================="
  echo " 成功  全 $(wc -l <"$actual" | tr -d ' ') 表の件数が、ファイルと一致"
  echo "=============================="
  FINISHED=1
}

case "${1:-backup}" in
  setup) cmd_setup ;;
  backup) cmd_backup ;;
  try-restore) cmd_try_restore "${2:-}" ;;
  *)
    FINISHED=1
    echo "使い方: $0 [setup | try-restore [ファイル]]"
    echo "引数なしで、バックアップを1回取ります。"
    exit 2
    ;;
esac
