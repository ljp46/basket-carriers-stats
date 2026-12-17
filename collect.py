#!/usr/bin/env python3
"""Collect and preserve EA FC Clubs matches for BASKET CARRIERS."""

from __future__ import annotations

import json
import os
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "config.json"
DATA_PATH = ROOT / "data" / "matches.json"
STATUS_PATH = ROOT / "data" / "status.json"
BASE_URL = "https://proclubs.ea.com/api/fc"
MATCH_TYPES = ("leagueMatch", "friendlyMatch", "playoffMatch")
MILESTONE_THRESHOLDS = {
    "games_played": (10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500),
    "goals": (10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500),
    "assists": (10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500),
    "contributions": (10, 25, 50, 75, 100, 200, 300, 400, 500, 750, 1000),
    "motm": (5, 10, 25, 50, 75, 100, 150, 200),
}

# Decoded from EA's match event counters and re-verified against the first six
# FC27 BASKET CARRIERS matches.
EVENT_CODES = {
    "second_assists": "218",
    "through_passes": "152",
    "dribbles_completed": "174",
    "take_ons": "112",
    "interceptions": "6",
}

HEADERS = {
    "accept": "application/json",
    "accept-language": "en-US,en;q=0.9",
    "sec-ch-ua": '"Google Chrome";v="141", "Not?A_Brand";v="8", "Chromium";v="141"',
    "sec-fetch-site": "same-origin",
    "user-agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
    ),
}


def load_json(path: Path, fallback: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return fallback


def write_json_atomic(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(prefix=path.name, dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(value, handle, indent=2, ensure_ascii=False, sort_keys=True)
            handle.write("\n")
        os.replace(temporary_name, path)
    finally:
        if os.path.exists(temporary_name):
            os.unlink(temporary_name)


def request_json(endpoint: str, params: dict[str, str]) -> Any:
    url = f"{BASE_URL}/{endpoint}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(url, headers=HEADERS)
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            if exc.code == 403:
                # EA sometimes refuses the runner's default TLS fingerprint.
                # A browser-compatible HTTP transport can still fetch the same
                # public endpoint without changing the archive format.
                try:
                    from curl_cffi import requests as browser_requests
                    response = browser_requests.get(
                        url,
                        headers={"accept": "application/json", "sec-fetch-site": "same-origin"},
                        impersonate="chrome",
                        timeout=25,
                    )
                    response.raise_for_status()
                    return response.json()
                except Exception as fallback_error:
                    raise RuntimeError(f"EA HTTP 403; browser transport failed: {fallback_error}") from fallback_error
            last_error = exc
            if attempt < 2:
                time.sleep(2 ** attempt)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_error = exc
            if attempt < 2:
                time.sleep(2 ** attempt)
    raise RuntimeError(f"EA request failed after three attempts: {last_error}")


def as_int(value: Any, default: int = 0) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def as_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def parse_events(raw: str | None) -> dict[str, int]:
    parsed: dict[str, int] = {}
    for item in (raw or "").split(","):
        if not item or ":" not in item:
            continue
        key, value = item.split(":", 1)
        parsed[key] = as_int(value)
    return parsed


def display_name(gamertag: str, aliases: dict[str, str]) -> str:
    direct = aliases.get(gamertag)
    if direct:
        return direct
    lowered = gamertag.casefold()
    return next((alias for name, alias in aliases.items() if name.casefold() == lowered), gamertag)


def match_display_name(gamertag: str, timestamp: int, config: dict[str, Any]) -> str:
    """Keep retired identities attached to the matches they actually played."""
    history = config.get("player_identity_history", {})
    entries = history.get(gamertag)
    if entries is None:
        lowered = gamertag.casefold()
        entries = next((value for name, value in history.items() if name.casefold() == lowered), [])
    for entry in entries or []:
        through = as_int(entry.get("through_timestamp"), -1)
        if through >= 0 and timestamp <= through:
            return str(entry.get("display_name") or gamertag)
    return display_name(gamertag, config["players"])


def matching_club_ids(payload: Any, club_name: str) -> list[str]:
    """Return every exact-name club ID from EA's leaderboard search response."""
    wanted = club_name.casefold().strip()
    found: set[str] = set()

    def visit(value: Any) -> None:
        if isinstance(value, list):
            for item in value:
                visit(item)
            return
        if not isinstance(value, dict):
            return

        info = value.get("clubInfo") if isinstance(value.get("clubInfo"), dict) else value
        name = info.get("name") or info.get("clubName")
        club_id = info.get("clubId") or info.get("club_id") or info.get("id")
        if name and club_id and str(name).casefold().strip() == wanted:
            found.add(str(club_id))

        for child in value.values():
            if child is not info:
                visit(child)

    visit(payload)
    return sorted(found)


def exact_club_records(payload: Any, club_name: str) -> list[dict[str, Any]]:
    """Return exact-name leaderboard rows while preserving their aggregate stats."""
    wanted = club_name.casefold().strip()
    records: list[dict[str, Any]] = []

    def visit(value: Any) -> None:
        if isinstance(value, list):
            for item in value:
                visit(item)
            return
        if not isinstance(value, dict):
            return
        info = value.get("clubInfo") if isinstance(value.get("clubInfo"), dict) else {}
        name = value.get("clubName") or value.get("name") or info.get("name")
        if name and str(name).casefold().strip() == wanted:
            records.append(value)
            # A leaderboard row can contain clubInfo; do not record it twice.
            return
        for child in value.values():
            if child is not info:
                visit(child)

    visit(payload)
    return records


def matching_overall_stats(payload: Any, club_id: str) -> dict[str, Any] | None:
    """Unwrap EA's aggregate club stats response for the requested club."""
    wanted = str(club_id)
    found: dict[str, Any] | None = None

    def visit(value: Any) -> None:
        nonlocal found
        if found is not None:
            return
        if isinstance(value, list):
            for item in value:
                visit(item)
            return
        if not isinstance(value, dict):
            return
        if str(value.get("clubId")) == wanted and (
            "gamesPlayed" in value or "gamesPlayedPlayoff" in value
        ):
            found = value
            return
        for child in value.values():
            visit(child)

    visit(payload)
    return found


def match_records(payload: Any) -> list[dict[str, Any]]:
    """Return match rows from either EA's legacy list or a new response envelope."""
    records: list[dict[str, Any]] = []

    def visit(value: Any) -> None:
        if isinstance(value, list):
            for item in value:
                visit(item)
            return
        if not isinstance(value, dict):
            return
        if value.get("matchId") is not None and isinstance(value.get("clubs"), dict):
            records.append(value)
            return
        for child in value.values():
            visit(child)

    visit(payload)
    return records


def playoff_summary(record: dict[str, Any]) -> dict[str, int]:
    """Normalize the current leaderboard row used when EA withholds match details."""
    wins = as_int(record.get("wins"))
    draws = as_int(record.get("ties"))
    losses = as_int(record.get("losses"))
    # The leaderboard's W/D/L cover every competitive game, playoffs included;
    # gamesPlayedPlayoff counts playoff games only, so it can't be the total.
    games_played = wins + draws + losses
    goals_for = as_int(record.get("goals"))
    goals_against = as_int(record.get("goalsAgainst"))
    return {
        "games_played": games_played,
        "wins": wins,
        "draws": draws,
        "losses": losses,
        "points": wins * 3 + draws,
        "goals_for": goals_for,
        "goals_against": goals_against,
        "goal_difference": goals_for - goals_against,
        "clean_sheets": as_int(record.get("cleanSheets")),
    }


def match_has_configured_player(raw: dict[str, Any], club_id: str, config: dict[str, Any]) -> bool:
    """Archive every match from our known club, even before a new account is named.

    For other same-name club IDs, require a known player to avoid mixing clubs.
    """
    if str(club_id) == str(config["club_id"]):
        return True
    own_players = raw.get("players", {}).get(str(club_id), {})
    configured = {name.casefold() for name in config["players"]}
    return any(
        str(player.get("playername") or player_id).casefold() in configured
        for player_id, player in own_players.items()
    )


def normalize_profile(raw: dict[str, Any], aliases: dict[str, str]) -> dict[str, Any]:
    gamertag = raw.get("name", "Unknown")
    return {
        "display_name": display_name(gamertag, aliases),
        "gamertag": gamertag,
        "pro_name": raw.get("proName"),
        "height_cm": as_int(raw.get("proHeight")) or None,
        "overall": as_int(raw.get("proOverall")) or None,
        "nationality_id": raw.get("proNationality"),
        "preferred_position": raw.get("favoritePosition"),
        "position_id": raw.get("proPos"),
        "season": {
            "games_played": as_int(raw.get("gamesPlayed")),
            "win_rate": as_int(raw.get("winRate")),
            "goals": as_int(raw.get("goals")),
            "assists": as_int(raw.get("assists")),
            "average_rating": as_float(raw.get("ratingAve")),
            "motm": as_int(raw.get("manOfTheMatch")),
            "red_cards": as_int(raw.get("redCards")),
        },
    }


def merge_profiles(profiles: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Combine multiple EA accounts that belong to one dashboard player.

    EA reports season totals per account. A player changing accounts should not
    create a duplicate dossier or discard the totals already earned on the old
    account, so profiles sharing a display name are folded into one row.
    Metadata comes from the first (current) account returned by EA while season
    counters are added together.
    """
    merged: dict[str, dict[str, Any]] = {}
    rating_weights: dict[str, tuple[float, int]] = {}
    season_keys = ("games_played", "goals", "assists", "motm", "red_cards")

    for profile in profiles:
        player = str(profile.get("display_name") or profile.get("gamertag") or "Unknown")
        season = profile.get("season", {})
        games = as_int(season.get("games_played"))
        rating = as_float(season.get("average_rating"))

        if player not in merged:
            merged[player] = {**profile, "season": dict(season)}
            rating_weights[player] = (rating * games, games)
            continue

        target_season = merged[player]["season"]
        for key in season_keys:
            target_season[key] = as_int(target_season.get(key)) + as_int(season.get(key))

        weighted_total, weighted_games = rating_weights[player]
        weighted_total += rating * games
        weighted_games += games
        rating_weights[player] = (weighted_total, weighted_games)
        target_season["average_rating"] = weighted_total / weighted_games if weighted_games else 0.0

        # Account-level win rates cannot be added. Keep a weighted season rate.
        previous_games = max(0, weighted_games - games)
        previous_rate = as_float(target_season.get("win_rate"))
        current_rate = as_float(season.get("win_rate"))
        target_season["win_rate"] = round(
            ((previous_rate * previous_games) + (current_rate * games)) / weighted_games
        ) if weighted_games else 0

    return list(merged.values())


def normalize_player(player_id: str, raw: dict[str, Any], timestamp: int, config: dict[str, Any]) -> dict[str, Any]:
    events = parse_events(raw.get("match_event_aggregate_0"))
    interception_events: dict[str, int] = {}
    for index in range(4):
        for code, value in parse_events(raw.get(f"match_event_aggregate_{index}")).items():
            interception_events[code] = interception_events.get(code, 0) + value
    name = raw.get("playername") or player_id
    return {
        "player_id": player_id,
        "gamertag": name,
        "display_name": match_display_name(name, timestamp, config),
        "position_group": raw.get("pos", "unknown"),
        "archetype_id": raw.get("archetypeid"),
        "rating": as_float(raw.get("rating")),
        "goals": as_int(raw.get("goals")),
        "assists": as_int(raw.get("assists")),
        "shots": as_int(raw.get("shots")),
        "passes_made": as_int(raw.get("passesmade")),
        "passes_attempted": as_int(raw.get("passattempts")),
        "tackles_made": as_int(raw.get("tacklesmade")),
        "tackles_attempted": as_int(raw.get("tackleattempts")),
        "red_cards": as_int(raw.get("redcards")),
        "motm": as_int(raw.get("mom")),
        "seconds_played": as_int(raw.get("secondsPlayed")),
        "second_assists": events.get(EVENT_CODES["second_assists"], 0),
        "through_passes": events.get(EVENT_CODES["through_passes"], 0),
        "dribbles_completed": events.get(EVENT_CODES["dribbles_completed"], 0),
        "take_ons": events.get(EVENT_CODES["take_ons"], 0),
        "interceptions": interception_events.get(EVENT_CODES["interceptions"], 0),
    }


def profile_totals(profile: dict[str, Any], offsets: dict[str, Any] | None = None) -> dict[str, int]:
    season = profile.get("season", {})
    offsets = offsets or {}
    goals = max(0, as_int(season.get("goals")) - as_int(offsets.get("goals")))
    assists = max(0, as_int(season.get("assists")) - as_int(offsets.get("assists")))
    return {
        "games_played": max(0, as_int(season.get("games_played")) - as_int(offsets.get("games_played"))),
        "goals": goals,
        "assists": assists,
        "contributions": goals + assists,
        "motm": max(0, as_int(season.get("motm")) - as_int(offsets.get("motm"))),
    }


def update_milestones(
    previous: dict[str, Any], profiles: list[dict[str, Any]], matches: list[dict[str, Any]], detected_at: str,
    config: dict[str, Any],
) -> list[dict[str, Any]]:
    milestones = list(previous.get("milestones", []))
    known = {
        (item.get("player"), item.get("metric"), as_int(item.get("threshold")))
        for item in milestones
    }
    old_profiles = {item.get("display_name"): item for item in previous.get("profiles", [])}
    latest_match_id = str(matches[0]["match_id"]) if matches else None

    for profile in profiles:
        player = profile.get("display_name")
        offsets = config.get("season_stat_offsets", {}).get(player, {})
        current = profile_totals(profile, offsets)
        old_profile = old_profiles.get(player)
        old = profile_totals(old_profile, offsets) if old_profile else {}
        for metric, thresholds in MILESTONE_THRESHOLDS.items():
            for threshold in thresholds:
                if current[metric] < threshold or (player, metric, threshold) in known:
                    continue
                witnessed = bool(old_profile and old.get(metric, 0) < threshold <= current[metric])
                milestones.append({
                    "player": player,
                    "metric": metric,
                    "threshold": threshold,
                    "value_when_detected": current[metric],
                    "detected_at": detected_at,
                    "celebrate_match_id": latest_match_id if witnessed else None,
                    "baseline": not witnessed,
                })
                known.add((player, metric, threshold))
    return milestones


def normalize_match(raw: dict[str, Any], match_type: str, config: dict[str, Any]) -> dict[str, Any] | None:
    club_id = str(config["club_id"])
    clubs = raw.get("clubs", {})
    own = clubs.get(club_id)
    if not own:
        return None

    opponent_entries = [(key, value) for key, value in clubs.items() if key != club_id]
    opponent_id, opponent = opponent_entries[0] if opponent_entries else ("unknown", {})
    own_score = as_int(own.get("goals", own.get("score")))
    opponent_score = as_int(own.get("goalsAgainst", opponent.get("score")))
    result = "W" if own_score > opponent_score else "L" if own_score < opponent_score else "D"

    player_groups = raw.get("players", {})
    own_players = player_groups.get(club_id, {})
    opponent_players = player_groups.get(opponent_id, {})
    timestamp = as_int(raw.get("timestamp"))
    return {
        "match_id": str(raw.get("matchId")),
        "timestamp": timestamp,
        "played_at": datetime.fromtimestamp(timestamp, timezone.utc).isoformat(),
        "match_type": match_type,
        "result": result,
        "score_for": own_score,
        "score_against": opponent_score,
        "winner_by_dnf": bool(as_int(own.get("winnerByDnf"))),
        "opponent": {
            "club_id": opponent_id,
            "name": opponent.get("details", {}).get("name", "Unknown club"),
            "human_players": len(opponent_players),
        },
        "human_players": len(own_players),
        "players": [
            normalize_player(player_id, player, timestamp, config)
            for player_id, player in own_players.items()
        ],
    }


def main() -> None:
    config = load_json(CONFIG_PATH, None)
    if not config:
        raise SystemExit("Missing or invalid config.json")

    previous = load_json(DATA_PATH, {"matches": [], "profiles": []})
    previous_club = previous.get("club", {})
    same_club = str(previous_club.get("name", "")).casefold().strip() == config["club_name"].casefold().strip()
    # A new club can be configured before its ID is known. The first run that
    # finds it by name stores the ID in data/matches.json for later runs.
    club_id = str(config.get("club_id") or (previous_club.get("club_id") if same_club else "") or "")
    if not same_club or str(previous_club.get("club_id")) != club_id:
        previous = {"matches": [], "profiles": [], "milestones": []}
    config = {**config, "club_id": club_id}
    fetched: list[dict[str, Any]] = []
    failures: list[str] = []
    source_club_ids = {club_id} if club_id else set()
    current_playoff_summary: dict[str, int] | None = previous.get("club", {}).get("playoff_summary")
    overall_stats_by_club: dict[str, dict[str, Any]] = {}
    try:
        current_season = request_json(
            "currentSeasonLeaderboard/search",
            {"platform": config["platform"], "clubName": config["club_name"]},
        )
        current_records = exact_club_records(current_season, config["club_name"])
        source_club_ids.update(matching_club_ids(current_season, config["club_name"]))
        if current_records:
            current_playoff_summary = playoff_summary(current_records[0])
    except RuntimeError as exc:
        failures.append(f"current season search: {exc}")
    try:
        club_search = request_json(
            "allTimeLeaderboard/search",
            {"platform": config["platform"], "clubName": config["club_name"]},
        )
        source_club_ids.update(matching_club_ids(club_search, config["club_name"]))
    except RuntimeError as exc:
        failures.append(f"club search: {exc}")

    match_type_counts: dict[str, int] = {}
    match_response_shapes: dict[str, Any] = {}
    newest_by_club: dict[str, int] = {}
    for club_id in sorted(source_club_ids):
        candidate_config = {**config, "club_id": club_id}
        try:
            overall_response = request_json(
                "clubs/overallStats",
                {"platform": config["platform"], "clubIds": club_id},
            )
            overall = matching_overall_stats(overall_response, club_id)
            if overall:
                diagnostic_fields = (
                    "gamesPlayed", "gamesPlayedPlayoff", "wins", "ties", "losses",
                    "goals", "goalsAgainst", "lastMatch0", "lastMatch1", "lastMatch2",
                    "lastOpponent0", "lastOpponent1", "lastOpponent2",
                )
                overall_stats_by_club[club_id] = {
                    field: overall.get(field) for field in diagnostic_fields
                }
        except RuntimeError as exc:
            failures.append(f"{club_id}:overallStats: {exc}")
        for match_type in MATCH_TYPES:
            source_key = f"{club_id}:{match_type}"
            try:
                response = request_json(
                    "clubs/matches",
                    {
                        "platform": config["platform"],
                        "clubIds": club_id,
                        "matchType": match_type,
                        "maxResultCount": "10",
                    },
                )
                raw_matches = match_records(response)
                match_type_counts[source_key] = len(raw_matches)
                match_response_shapes[source_key] = {
                    "type": type(response).__name__,
                    "keys": sorted(response.keys()) if isinstance(response, dict) else [],
                }
                for raw_match in raw_matches:
                    if not match_has_configured_player(raw_match, club_id, config):
                        continue
                    match = normalize_match(raw_match, match_type, candidate_config)
                    if match:
                        fetched.append(match)
                        newest_by_club[club_id] = max(newest_by_club.get(club_id, 0), match["timestamp"])
            except RuntimeError as exc:
                failures.append(f"{source_key}: {exc}")

    active_club_id = max(newest_by_club, key=newest_by_club.get, default=club_id)
    waiting_for_club = not active_club_id

    profiles = previous.get("profiles", [])
    try:
        if waiting_for_club:
            raise RuntimeError(f"no club named {config['club_name']!r} with a configured player yet")
        member_response = request_json(
            "members/stats",
            {"platform": config["platform"], "clubId": active_club_id},
        )
        account_profiles = [
            normalize_profile(member, config["players"])
            for member in member_response.get("members", [])
            if display_name(member.get("name", ""), config["players"]) in config["players"].values()
        ]
        profiles = merge_profiles(account_profiles)
    except RuntimeError as exc:
        failures.append(f"members/stats: {exc}")

    by_id = {str(match["match_id"]): match for match in previous.get("matches", [])}
    for match in fetched:
        by_id[str(match["match_id"])] = match
    matches = sorted(by_id.values(), key=lambda match: match["timestamp"], reverse=True)
    # Reapply identity history across the entire archive. A replacement account
    # can be named later without losing matches that fell out of EA's recent 10.
    # Games where a player picked EA's "Any" position, controlling the whole team,
    # credit them with the team's passes and tackles. Mark those rows so the
    # dashboard can keep them out of single-game records.
    any_games = {
        gamertag.casefold(): {str(match_id) for match_id in match_ids}
        for gamertag, match_ids in config.get("any_position_games", {}).items()
    }
    for match in matches:
        for player in match.get("players", []):
            gamertag = player.get("gamertag")
            if gamertag:
                player["display_name"] = match_display_name(gamertag, match["timestamp"], config)
                if str(match["match_id"]) in any_games.get(gamertag.casefold(), set()):
                    player["any_position"] = True
                else:
                    player.pop("any_position", None)

    updated_at = datetime.now(timezone.utc).isoformat()
    milestones = update_milestones(previous, profiles, matches, updated_at, config)
    payload = {
        "club": {
            "club_id": active_club_id,
            "name": config["club_name"],
            "platform": config["platform"],
            "playoff_summary": current_playoff_summary,
        },
        "event_code_status": {
            "verified": ["second_assists", "through_passes", "dribbles_completed", "take_ons", "interceptions"],
            "pending_validation": [],
        },
        "last_updated": updated_at,
        "profiles": profiles,
        "former_players": previous.get("former_players", []),
        "milestones": milestones,
        "matches": matches,
    }
    match_sources_ok = bool(match_type_counts) and not waiting_for_club
    if match_sources_ok:
        write_json_atomic(DATA_PATH, payload)
    write_json_atomic(
        STATUS_PATH,
        {
            "ok": match_sources_ok,
            "waiting_for_club": waiting_for_club,
            "new_or_refreshed_matches": len(fetched),
            "stored_matches": len(matches),
            "profiles_refreshed": len(profiles),
            "source_club_ids": sorted(source_club_ids),
            "match_type_counts": match_type_counts,
            "match_response_shapes": match_response_shapes,
            "overall_stats": overall_stats_by_club,
            "failures": failures,
            "checked_at": payload["last_updated"],
        },
    )
    print(
        f"Stored {len(matches)} matches; fetched {len(fetched)} records from "
        f"{len(source_club_ids)} club ID(s); refreshed {len(profiles)} profiles."
    )
    print("Match sources:", json.dumps(match_type_counts, sort_keys=True))
    print("Overall stats:", json.dumps(overall_stats_by_club, sort_keys=True))
    if failures:
        print("Partial failures:", "; ".join(failures))
    if waiting_for_club:
        # Not an outage: the club has no findable matches yet. Leave the
        # archive untouched and keep the run green until the first match.
        print(f"Waiting for {config['club_name']} to appear in EA's club search.")
        return
    if not match_sources_ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
