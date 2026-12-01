"""Append only the designated verification store to a Docker env file.

Called on the server after database preflight. Never prints file contents.
"""
import os
import re
import sys
import tempfile
from pathlib import Path

SHOP = "collection-filter-pro.myshopify.com"


def updated_environment(source):
    lines = source.splitlines()
    def field(name):
        matches = [line.split("=", 1)[1] for line in lines if line.startswith(name + "=")]
        if len(matches) > 1:
            raise ValueError("Duplicate rollout setting")
        return matches[0] if matches else ""
    value = field("APP_ROADMAP_SHOPS")
    stores = list(dict.fromkeys(store.strip().lower() for store in value.split(",") if store.strip()))
    if any(not re.fullmatch(r"[a-z0-9][a-z0-9-]*\.myshopify\.com", store) for store in stores):
        raise ValueError("Invalid existing allowlist; review it privately")
    disabled = field("APP_JOBS_DISABLED")
    if disabled not in ("", "true", "false"):
        raise ValueError("Unrecognized worker flag")
    if disabled == "true" and any(store != SHOP for store in stores):
        raise ValueError("Enabling the worker would affect other disabled stores")
    stores = list(dict.fromkeys(stores + [SHOP]))
    replacements = {"APP_ROADMAP_SHOPS": ",".join(stores), "APP_JOBS_DISABLED": "false"}
    result = []
    for line in lines:
        key = line.split("=", 1)[0]
        if key in replacements:
            result.append(key + "=" + replacements.pop(key))
        else:
            result.append(line)
    result.extend(key + "=" + value for key, value in replacements.items())
    return "\n".join(result) + "\n"


def main(filename):
    target = Path(filename).resolve(strict=True)
    # Preserve secret file ownership/mode; create the replacement in the same directory.
    before = target.stat()
    source = target.read_text(encoding="utf-8")
    updated = updated_environment(source)
    descriptor, temporary = tempfile.mkstemp(prefix=".wishlist-rollout-", dir=target.parent)
    try:
        os.fchmod(descriptor, before.st_mode & 0o777)
        os.fchown(descriptor, before.st_uid, before.st_gid)
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as output:
            output.write(updated)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("Expected the private environment file path")
        main(sys.argv[1])
    except Exception:
        print("Rollout environment update failed; inspect the private server configuration.", file=sys.stderr)
        sys.exit(1)
