"""Change matching factor background colours using the PRSM 4 API.

Run with Python 3; no additional packages are needed.
"""

import json
import sys
import time
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOM_ID = "ABC-DEF-GHI-JKL"
BASE_URL = "https://prsm.uk/prsm4/api/map"
OLD_COLOR = "rgb(154, 219, 180)"
NEW_COLOR = "rgb(255, 0, 0)"
MAP_URL = f"{BASE_URL}/{quote(ROOM_ID, safe='')}"

last_request_time = 0.0


def request(path, method="GET", body=None):
    """Make sequential requests at least 100 ms apart and parse the JSON response."""
    global last_request_time
    wait = max(0, 0.1 - (time.monotonic() - last_request_time))
    if wait:
        time.sleep(wait)
    last_request_time = time.monotonic()

    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    http_request = Request(f"{MAP_URL}{path}", data=data, headers=headers, method=method)
    try:
        response = urlopen(http_request, timeout=30)
    except HTTPError as error:
        response = error

    with response:
        status = response.status
        if not isinstance(status, int):
            raise RuntimeError(f"Expected an HTTP status code, got {status!r}")
        reason = response.reason
        text = response.read().decode("utf-8", errors="replace")
    try:
        result = json.loads(text)
    except json.JSONDecodeError as error:
        raise RuntimeError(f"HTTP {status}: invalid JSON response: {text[:200]}") from error
    if not 200 <= status < 300:
        message = result.get("error", reason) if isinstance(result, dict) else reason
        raise RuntimeError(f"HTTP {status}: {message}")
    return result


def normalize_color(color):
    """Ignore differences in case and spacing when comparing colour strings."""
    return "".join(color.split()).lower()


def background_color(factor, styles):
    """Resolve the override before the factor's shared style."""
    overrides = factor.get("overrides")
    if overrides is None:
        overrides = {}
    if not isinstance(overrides, dict):
        raise ValueError(f"Invalid overrides for factor {factor['id']}")
    color = overrides.get("background-color")
    if color is None:
        style = styles.get(factor.get("style"))
        if style is None:
            style = {}
        if not isinstance(style, dict) or not isinstance(style.get("css", {}), dict):
            raise ValueError(f"Invalid style for factor {factor['id']}")
        color = style.get("css", {}).get("background-color")
    if not isinstance(color, str):
        raise ValueError(f"Cannot determine the background colour of factor {factor['id']}")
    return color


def main():
    """Find matching factors and update their individual background overrides."""
    print(f"Reading room {ROOM_ID}...")

    # This endpoint returns complete factor records, including styles and overrides.
    map_data = request("/allFactorsAndLinks")
    if not isinstance(map_data, dict) or not isinstance(map_data.get("factors"), list):
        raise ValueError("The API response does not contain a factors array")
    factors = map_data["factors"]
    print(f"Found {len(factors)} factors.")

    # Fetch styles once, rather than making a separate request for every factor.
    style_entries = request("/styles")
    if not isinstance(style_entries, list):
        raise ValueError("The API response does not contain a styles array")
    styles = dict(style_entries)

    # Resolve every colour before making any changes.
    matches = []
    for factor in factors:
        if not isinstance(factor, dict) or not isinstance(factor.get("id"), str):
            raise ValueError("A factor has no valid ID")
        if normalize_color(background_color(factor, styles)) == normalize_color(OLD_COLOR):
            matches.append(factor)
    print(f"Found {len(matches)} factors with background colour {OLD_COLOR}.")

    updated = 0
    for factor in matches:
        try:
            # An override changes this factor without changing its shared style.
            request(
                f"/factor/{quote(factor['id'], safe='')}",
                method="PATCH",
                body={"update": {"overrides": {"background-color": NEW_COLOR}}},
            )
        except (OSError, ValueError, TypeError, RuntimeError) as error:
            print(f"Could not confirm update of factor {factor['id']}: {error}", file=sys.stderr)
            print(f"{updated} updates were confirmed before the program stopped.", file=sys.stderr)
            print("The last update may have succeeded; check the map before retrying.", file=sys.stderr)
            return 1
        updated += 1
        print(f"Updated \"{factor.get('label') or ''}\" ({factor['id']}).")

    print(f"Complete: {updated} factors updated to {NEW_COLOR}.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, TypeError, RuntimeError) as error:
        print(f"Error: {error}", file=sys.stderr)
        sys.exit(1)
