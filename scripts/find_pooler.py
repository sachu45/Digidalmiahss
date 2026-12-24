"""Find the Supabase pooler region for project xaimdtwotivvcidjjvsi by trying
each regional pooler host with the project's credentials."""
import os
import socket
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REF = "xaimdtwotivvcidjjvsi"

REGIONS = [
    "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1",
    "ap-northeast-2", "us-east-1", "us-east-2", "us-west-1", "us-west-2",
    "eu-central-1", "eu-central-2", "eu-west-1", "eu-west-2", "eu-west-3",
    "eu-north-1", "eu-south-1", "sa-east-1", "ca-central-1", "ap-east-1",
]

candidates = [f"aws-0-{r}.pooler.supabase.com" for r in REGIONS] + [
    f"{REF}.pooler.supabase.com",
    "pooler.supabase.com",
]

working = []
for host in candidates:
    try:
        socket.setdefaulttimeout(4)
        infos = socket.getaddrinfo(host, 6543, socket.AF_INET, socket.SOCK_STREAM)
        ip = infos[0][4][0]
        working.append((host, ip))
        print(f"[resolves IPv4] {host} -> {ip}")
    except socket.gaierror:
        pass

import psycopg

PASSWORD = os.environ["SUPABASE_DB_PASSWORD"]
for host, ip in working:
    url = f"postgresql://postgres.{REF}:{PASSWORD}@{host}:6543/postgres?sslmode=require"
    try:
        with psycopg.connect(url, connect_timeout=8) as conn:
            cur = conn.execute("select 1")
            cur.fetchall()
        print(f"[AUTH OK] {host}")
        print(f"\nUSE THIS DATABASE_URL:\npostgresql://postgres.{REF}:{PASSWORD}@{host}:6543/postgres?sslmode=require")
        break
    except Exception as exc:
        first = str(exc).splitlines()[0][:100] if str(exc) else "(none)"
        print(f"[auth failed] {host}: {first}")
