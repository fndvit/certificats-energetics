"""Download the energy certificates from the open-data API into static/raw_data.json.

The dataset (~1.3M rows) is fetched in pages, each retried on transient
network errors: a single response this large is often cut off mid-stream.
"""
import json
import os
import time
from collections import Counter

import requests

from columns import RAW_COLUMNS_IN_USE

URL = "https://analisi.transparenciacatalunya.cat/resource/j6ii-t3w2.json"
PAGE_SIZE = 200_000
MAX_ATTEMPTS = 5
BACKOFF_SECONDS = 10
TIMEOUT = (30, 600)  # connect, read
RETRY_STATUS = {429, 500, 502, 503, 504}
RETRY_ERRORS = (
    requests.exceptions.ChunkedEncodingError,
    requests.exceptions.ConnectionError,
    requests.exceptions.Timeout,
)


def fetch_page(session: requests.Session, offset: int) -> list:
    """Fetch one page of rows, retrying on transient errors."""
    params = {
        # Only request the fields the pipeline reads, to keep the download small
        "$select": ",".join(RAW_COLUMNS_IN_USE),
        # A stable order makes $offset paging return every row exactly once
        "$order": ":id",
        "$limit": PAGE_SIZE,
        "$offset": offset,
    }
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            response = session.get(URL, params=params, timeout=TIMEOUT)
            if response.status_code in RETRY_STATUS:
                raise requests.exceptions.HTTPError(f"HTTP {response.status_code}")
            if response.status_code != 200:
                print(f"Request failed with status code: {response.status_code}")
                raise SystemExit(1)
            return response.json()
        except (*RETRY_ERRORS, requests.exceptions.HTTPError, ValueError) as error:
            if attempt == MAX_ATTEMPTS:
                print(f"Page at offset {offset} failed after {attempt} attempts: {error}")
                raise SystemExit(1)
            wait = BACKOFF_SECONDS * 2 ** (attempt - 1)
            print(f"Page at offset {offset}, attempt {attempt} failed ({error}); retrying in {wait}s")
            time.sleep(wait)


def main() -> None:
    data: list = []
    with requests.Session() as session:
        while True:
            page = fetch_page(session, len(data))
            data.extend(page)
            print(f"Fetched {len(page)} rows (total {len(data)})")
            if len(page) < PAGE_SIZE:
                break

    if not data:
        print("Empty response — no certificates fetched.")
        raise SystemExit(1)

    repeated = sum(n - 1 for n in Counter(row["num_cas"] for row in data if row.get("num_cas")).values() if n > 1)
    if repeated:
        print(f"Warning: {repeated} repeated num_cas values; paging may have overlapped.")

    os.makedirs("static", exist_ok=True)
    with open("static/raw_data.json", "w") as f:
        json.dump(data, f)

    print(f"Fetched {len(data)} certificates.")


if __name__ == "__main__":
    main()
