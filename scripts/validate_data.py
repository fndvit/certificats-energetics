"""Check freshly processed data against the last validated dataset before it is committed.

Run after data_processing.py. Compares src/data/ with the same files at a git
ref (default: the ``data-last-good`` tag, falling back to HEAD) and exits 1 if
the new data looks broken, so the workflow never commits it.

    python scripts/validate_data.py [--data-dir src/data] [--baseline-ref data-last-good] [--allow-shrink]

``--allow-shrink`` skips the comparisons with the baseline (for a deliberate
large change, such as new deduplication rules); the checks on the new data
alone still run.
"""
import argparse
import io
import json
import os
import subprocess
import sys

import pandas as pd

# The new value must be at least this share of the baseline's
MIN_SHARE_OF_BASELINE = {
    "raw_certificates": 0.90,
    "certificates_after_cleaning": 0.90,
    "per_property": 0.90,
}
# Features (sections, municipalities, comarques) with certificates, vs the baseline
MIN_FEATURE_COVERAGE = 0.95
# Certificates kept after cleaning / raw certificates (0.96 in December 2026)
MIN_CLEANED_RATIO = 0.85

AGGREGATES = {
    "seccen_aggregates.json": "MUNDISSEC",
    "mun_aggregates.json": "codi_poblacio",
    "com_aggregates.json": "codi_comarca",
}
POINTS_COLUMNS = [
    "referencia_cadastral", "MUNDISSEC", "latitud", "longitud",
    "qual_energia", "qual_emissions", "emissions_de_co2", "metres_cadastre",
    "us_edifici",
]


def git_show(ref: str, path: str) -> bytes | None:
    """Return the file at ``ref:path``, or None if the ref or the file is missing."""
    result = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True)
    return result.stdout if result.returncode == 0 else None


def resolve_baseline(ref: str) -> str | None:
    for candidate in (ref, "HEAD"):
        if subprocess.run(["git", "rev-parse", "--verify", "--quiet", f"{candidate}^{{commit}}"],
                          capture_output=True).returncode == 0:
            return candidate
    return None


def is_index_column(name: str) -> bool:
    return name == "index" or name.startswith("__index_level_")


def features_with_certificates(records: list) -> int:
    return sum(1 for r in records if (r.get("count") or 0) > 0)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--data-dir", default="src/data")
    parser.add_argument("--baseline-ref", default="data-last-good")
    parser.add_argument("--baseline-path", default="src/data",
                        help="Where the data lives inside the baseline commit")
    parser.add_argument("--allow-shrink", action="store_true")
    args = parser.parse_args()

    checks: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str) -> None:
        checks.append((name, bool(ok), detail))

    def read_new(name: str) -> bytes:
        with open(os.path.join(args.data_dir, name), "rb") as f:
            return f.read()

    baseline_ref = resolve_baseline(args.baseline_ref)

    def read_base(name: str) -> bytes | None:
        return git_show(baseline_ref, f"{args.baseline_path}/{name}") if baseline_ref else None

    # --- Checks on the new data alone -------------------------------------
    stats = json.loads(read_new("dedup_stats.json"))
    ratio = stats["certificates_after_cleaning"] / max(stats["raw_certificates"], 1)
    check("cleaned / raw certificates", ratio >= MIN_CLEANED_RATIO,
          f"{ratio:.3f} (min {MIN_CLEANED_RATIO})")

    points = pd.read_parquet(io.BytesIO(read_new("certificats-points.parquet")))
    missing = [c for c in POINTS_COLUMNS if c not in points.columns]
    check("points columns", not missing, f"missing {missing}" if missing else "all present")
    check("points rows == per_property", len(points) == stats["per_property"],
          f"{len(points):,} vs {stats['per_property']:,}")

    new_aggregates = {name: json.loads(read_new(name)) for name in AGGREGATES}
    for name, key in AGGREGATES.items():
        records = new_aggregates[name]
        has_key = bool(records) and all(key in r and "count" in r for r in records[:50])
        check(f"{name} keys", has_key, f"'{key}' and 'count' present" if has_key else "missing")

    # --- Comparisons with the baseline ------------------------------------
    base_stats_raw = read_base("dedup_stats.json")
    if base_stats_raw is None:
        print(f"No baseline found (ref '{args.baseline_ref}' or HEAD): comparisons skipped.")
    elif args.allow_shrink:
        print(f"--allow-shrink: comparisons with {baseline_ref} skipped.")
    else:
        base_stats = json.loads(base_stats_raw)
        for key, share in MIN_SHARE_OF_BASELINE.items():
            new, base = stats[key], base_stats.get(key)
            if base:
                check(f"{key} vs baseline", new >= share * base,
                      f"{new:,} vs {base:,} ({new / base:.1%}, min {share:.0%})")
        if base_stats.get("latest_certificate_date"):
            check("latest certificate date", stats["latest_certificate_date"] >= base_stats["latest_certificate_date"],
                  f"{stats['latest_certificate_date']} vs {base_stats['latest_certificate_date']}")

        base_points_raw = read_base("certificats-points.parquet")
        if base_points_raw is not None:
            base_columns = pd.read_parquet(io.BytesIO(base_points_raw)).columns
            # A stored pandas index can come back as a column; it is not data
            lost = [c for c in base_columns if c not in points.columns and not is_index_column(c)]
            check("points columns vs baseline", not lost, f"lost {lost}" if lost else "none lost")

        for name in AGGREGATES:
            base_raw = read_base(name)
            if base_raw is None:
                continue
            base_records = json.loads(base_raw)
            new_n, base_n = features_with_certificates(new_aggregates[name]), features_with_certificates(base_records)
            check(f"{name} features with certificates", new_n >= MIN_FEATURE_COVERAGE * base_n,
                  f"{new_n:,} vs {base_n:,} (min {MIN_FEATURE_COVERAGE:.0%})")
            base_cols = set().union(*(r.keys() for r in base_records[:50])) if base_records else set()
            new_cols = set().union(*(r.keys() for r in new_aggregates[name][:50])) if new_aggregates[name] else set()
            lost = sorted(base_cols - new_cols)
            check(f"{name} columns vs baseline", not lost, f"lost {lost}" if lost else "none lost")

    # --- Report -----------------------------------------------------------
    print(f"Validating {args.data_dir} against {baseline_ref or 'nothing'}:")
    width = max(len(name) for name, _, _ in checks)
    for name, ok, detail in checks:
        print(f"  {'OK  ' if ok else 'FAIL'}  {name:<{width}}  {detail}")
    failed = [name for name, ok, _ in checks if not ok]
    if failed:
        print(f"\n{len(failed)} check(s) failed: the data will not be committed.")
        if not args.allow_shrink:
            print("If a large drop is expected, rerun the workflow with allow_shrink.")
        return 1
    print("\nAll checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
