# Shared by backup.sh and restore.sh (docs/OPERATIONS.md). Sourced, not run.
#
# Connection details go to the PostgreSQL client tools through PG* environment variables, never
# on the command line, so passwords don't show up in `ps` or in shell history. The tools run on
# this machine when installed (any host), or inside the local Docker Compose `db` container
# (local databases only), which has the matching PostgreSQL 16 client.
#
# Production (M12): with HARU_COMPOSE_FILE set (in .env on the server, e.g.
# docker-compose.prod.yml), the tools run inside that file's `db` container and connect over its
# local socket as its own user, so no database password is needed on the host (and no Node).

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

die() {
  echo "✘ $*" >&2
  exit 1
}

# Prints a variable from the environment, or else from .env, without echoing anything else.
env_value() {
  local name="$1"
  if [[ -n "${!name:-}" ]]; then
    printf '%s' "${!name}"
  elif [[ -f "$ROOT_DIR/.env" ]]; then
    sed -n -E "s/^${name}=[\"']?([^\"']*)[\"']?[[:space:]]*$/\1/p" "$ROOT_DIR/.env" | tail -n 1
  fi
}

# The production Compose file, or empty for the normal URL mode.
compose_file() {
  env_value HARU_COMPOSE_FILE
}

# Picks the database to work on: the URL's (exported as PG* variables), or in Compose mode the
# container's database `name` (default haru).
use_target_database() {
  local url="$1" name="${2:-}"
  if [[ -n "$(compose_file)" ]]; then
    [[ -f "$ROOT_DIR/$(compose_file)" ]] || die "HARU_COMPOSE_FILE names a file that doesn't exist."
    PGHOST="the db container"
    PGDATABASE="${name:-haru}"
    [[ "$PGDATABASE" =~ ^[a-z_][a-z0-9_]*$ ]] || die "The database name must be lower-case letters, digits and _."
    export PGDATABASE
    unset PGUSER PGPASSWORD PGPORT PGSSLMODE
    return
  fi
  use_database_url "$url"
}

# Splits a postgresql:// URL into PG* variables (exported). Prisma's `schema` parameter is
# dropped; `sslmode` is kept.
use_database_url() {
  local url="$1"
  [[ -n "$url" ]] || die "No database URL. Set DATABASE_URL (see .env.example)."
  local parsed
  parsed="$(DB_URL="$url" node -e '
    let u;
    try { u = new URL(process.env.DB_URL); } catch { process.exit(2); }
    if (!/^postgres(ql)?:$/.test(u.protocol)) process.exit(2);
    const v = [u.hostname, u.port || "5432", decodeURIComponent(u.username),
      decodeURIComponent(u.password), decodeURIComponent(u.pathname.slice(1)),
      u.searchParams.get("sslmode") || ""];
    if (!v[0] || !v[4] || v.some((s) => s.includes("\n"))) process.exit(2);
    process.stdout.write(v.join("\n"));
  ')" || die "The database URL is not a valid postgresql:// URL with a host and database name."
  {
    IFS= read -r PGHOST
    IFS= read -r PGPORT
    IFS= read -r PGUSER
    IFS= read -r PGPASSWORD
    IFS= read -r PGDATABASE
    # The last value may be empty, and $( ) strips the newline after it.
    IFS= read -r PGSSLMODE || true
  } <<<"$parsed"
  export PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
  if [[ -n "$PGSSLMODE" ]]; then export PGSSLMODE; else unset PGSSLMODE; fi
}

is_local_host() {
  [[ "$PGHOST" == "localhost" || "$PGHOST" == "127.0.0.1" || "$PGHOST" == "::1" ]]
}

# Runs a PostgreSQL client tool (pg_dump, pg_restore, psql) with stdin/stdout passed through.
pg_tool() {
  local tool="$1"
  shift
  if [[ -n "$(compose_file)" ]]; then
    docker compose -f "$ROOT_DIR/$(compose_file)" exec -T -e PGDATABASE db \
      sh -c 'PGUSER="$POSTGRES_USER" exec "$@"' sh "$tool" "$@"
  elif command -v "$tool" >/dev/null 2>&1; then
    "$tool" "$@"
  elif is_local_host && docker compose -f "$ROOT_DIR/docker-compose.yml" ps --status running db 2>/dev/null | grep -q db; then
    # Inside the container the server is on its own port 5432, whatever the host maps it to.
    PGHOST=127.0.0.1 PGPORT=5432 docker compose -f "$ROOT_DIR/docker-compose.yml" exec -T \
      -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE db "$tool" "$@"
  else
    die "$tool was not found. Install the PostgreSQL 16 client tools, or start the local database with pnpm db:up."
  fi
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}

check_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum -c --quiet "$@"; else shasum -a 256 -c --quiet "$@"; fi
}

# Where cookie type images live (D-43). Must match IMAGE_STORAGE_DIR used by the app.
image_dir() {
  local dir
  dir="$(env_value IMAGE_STORAGE_DIR)"
  dir="${dir:-storage/cookie-images}"
  [[ "$dir" = /* ]] || dir="$ROOT_DIR/$dir"
  printf '%s' "$dir"
}
