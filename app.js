const routeLinks = [...document.querySelectorAll("[data-route]")];
const pages = [...document.querySelectorAll("[data-page]")];
const exhibitionButtons = [...document.querySelectorAll("[data-exhibition-target]")];
const exhibitions = [...document.querySelectorAll("[data-exhibition]")];
const lockers = [...document.querySelectorAll("[data-locker]")];
const squadCards = [...document.querySelectorAll("[data-player]")];
const dossier = document.querySelector("#player-dossier");

const CLUB_NAME = "WACKY WOMBATS";
const LEGACY_ARCHIVE = "data/archive/basket-carriers-fc27.json";

// Everyone starts from zero at Wacky Wombats, so no season offsets apply.
const PLAYER_META = {
  Magician: { name: "LITTLE MAGICIAN", number: "14", image: "assets/little-magician-signing.webp?v=4", position: "CM / CDM" },
  Banks: { name: "ROBIN BANKS", number: "32", image: "assets/robin-banks-signing.webp?v=3", position: "ST" },
  Lamin: { name: "LAMIN JAWARA", number: "47", image: "assets/lamin-jawara-wombats.webp?v=3", position: "CM / CDM" },
};

const PLAYER_ORDER = ["Magician", "Banks", "Lamin"];
const MILESTONE_THRESHOLDS = {
  apps: [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500],
  goals: [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500],
  assists: [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500],
  contributions: [10, 25, 50, 75, 100, 200, 300, 400, 500, 750, 1000],
  motm: [5, 10, 25, 50, 75, 100, 150, 200],
};
const MILESTONE_LABELS = { apps: "APPEARANCES", goals: "GOALS", assists: "ASSISTS", contributions: "GOAL CONTRIBUTIONS", motm: "POTM AWARDS" };
const CLUB_RECORDS = [
  { key: "apps", label: "APPEARANCES", value: 99, holder: "CAR DOOR" },
  { key: "goals", label: "GOALS", value: 137, holder: "CLOSED HOLE" },
  { key: "assists", label: "ASSISTS", value: 114, holder: "RICKY BOBBY" },
  { key: "contributions", label: "GOAL CONTRIBUTIONS", value: 224, holder: "RICKY BOBBY" },
  { key: "motm", label: "POTM AWARDS", value: 43, holder: "RICKY BOBBY" },
];

const emptyStats = () => ({ archivedRows: 0, apps: 0, goals: 0, assists: 0, motm: 0, redCards: 0, ratingTotal: 0, averageRating: 0, seconds: 0, secondAssists: 0, shots: 0, passesMade: 0, passesAttempted: 0, throughPasses: 0, dribbles: 0, takeOns: 0, tacklesMade: 0, tacklesAttempted: 0, interceptions: 0, wins: 0, draws: 0, losses: 0 });

let archive = { matches: [], profiles: [], last_updated: null };
let legacy = { former_players: [] };
let currentPlayer = null;
let compareScope = "fc27";
let recordsScope = "all";
let selectedSession = null;
let compareMode = "total";
let currentScope = sessionStorage.getItem("bc-stat-scope") || "fc27";

function showRoute(name) {
  const target = pages.some((page) => page.dataset.page === name) ? name : "main";
  pages.forEach((page) => { const active = page.dataset.page === target; page.hidden = !active; page.classList.toggle("active", active); });
  routeLinks.forEach((link) => { const active = link.dataset.route === target; link.classList.toggle("active", active); if (link.closest("nav")) link.setAttribute("aria-current", active ? "page" : "false"); });
  // On phones the menu scrolls sideways; keep the current page's link in view.
  document.querySelector(".route-nav a.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  const titles = { museum: "THE MUSEUM", compare: "HEAD TO HEAD", records: "RECORD BOOK", sessions: "SESSION REPORT" };
  document.title = titles[target] ? `${titles[target]} — Wacky Wombats` : "WACKY WOMBATS — FC27";
  document.body.dataset.route = target;
}

function showExhibition(name) {
  exhibitions.forEach((item) => { item.hidden = item.dataset.exhibition !== name; });
  exhibitionButtons.forEach((button) => {
    const active = button.dataset.exhibitionTarget === name;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function recentSession(matches) {
  const ordered = [...matches].sort((a, b) => b.timestamp - a.timestamp);
  if (!ordered.length) return [];
  const selected = [ordered[0]];
  for (let index = 1; index < ordered.length; index += 1) {
    if ((ordered[index - 1].timestamp - ordered[index].timestamp) > 60 * 60) break;
    selected.push(ordered[index]);
  }
  return selected;
}

function aggregate(player, matches) {
  const totals = emptyStats();
  matches.forEach((match) => {
    const row = (match.players || []).find((item) => item.display_name === player);
    if (!row) return;
    totals.archivedRows += 1;
    // A player EA logs with 0 minutes (e.g. joined as the opponent quit) never
    // took the pitch, so the row doesn't count as an appearance.
    if (row.seconds_played !== undefined && Number(row.seconds_played) === 0) return;
    totals.apps += 1;
    totals.goals += Number(row.goals || 0); totals.assists += Number(row.assists || 0);
    totals.motm += Number(row.motm || 0); totals.redCards += Number(row.red_cards || 0);
    totals.ratingTotal += Number(row.rating || 0); totals.seconds += Number(row.seconds_played || 0);
    totals.secondAssists += Number(row.second_assists || 0); totals.shots += Number(row.shots || 0);
    totals.passesMade += Number(row.passes_made || 0); totals.passesAttempted += Number(row.passes_attempted || 0);
    totals.throughPasses += Number(row.through_passes || 0); totals.dribbles += Number(row.dribbles_completed || 0);
    totals.takeOns += Number(row.take_ons || 0); totals.tacklesMade += Number(row.tackles_made || 0);
    totals.tacklesAttempted += Number(row.tackles_attempted || 0); totals.interceptions += Number(row.interceptions || 0);
    if (match.result === "W") totals.wins += 1;
    if (match.result === "D") totals.draws += 1;
    if (match.result === "L") totals.losses += 1;
  });
  totals.averageRating = totals.apps ? totals.ratingTotal / totals.apps : 0;
  return totals;
}

function careerStats(player, fc27) {
  const base = PLAYER_META[player]?.careerBase;
  if (!base) return { ...fc27 };
  const combined = { ...fc27 };
  Object.entries(base).forEach(([key, value]) => { if (key !== "averageRating") combined[key] = Number(combined[key] || 0) + Number(value || 0); });
  combined.trackedGoals = Number(base.trackedGoals || 0) + fc27.goals;
  combined.averageRating = combined.apps ? ((base.apps * base.averageRating) + (fc27.apps * fc27.averageRating)) / combined.apps : 0;
  combined.seconds = null;
  return combined;
}

function profileFor(player) { return archive.profiles.find((profile) => profile.display_name === player) || {}; }
function formatNumber(value, decimals = 0) { return value === null || value === undefined || Number.isNaN(value) ? "—" : Number(value).toFixed(decimals); }
function percent(made, attempted) { return attempted ? `${Math.round((made / attempted) * 100)}%` : "—"; }
function per90(value, stats) { return stats.seconds ? ((Number(value || 0) * 5400) / stats.seconds).toFixed(2) : "—"; }

function officialSeasonStats(player) {
  const detailed = aggregate(player, archive.matches || []);
  const season = profileFor(player).season || {};
  if (!Object.keys(season).length) return detailed;
  const offset = PLAYER_META[player]?.seasonOffset || {};
  // The match archive is the source of truth. EA's season totals lag behind its
  // match list, so they only fill in when they count more games than the archive
  // holds, i.e. matches were missed while collection was down.
  if (Number(season.games_played || 0) - Number(offset.apps || 0) <= detailed.archivedRows) return detailed;
  const official = {
    ...detailed,
    apps: Math.max(detailed.apps, Number(season.games_played || 0) - Number(offset.apps || 0)),
    goals: Math.max(detailed.goals, Number(season.goals || 0) - Number(offset.goals || 0)),
    assists: Math.max(detailed.assists, Number(season.assists || 0) - Number(offset.assists || 0)),
    motm: Math.max(detailed.motm, Number(season.motm || 0) - Number(offset.motm || 0)),
    redCards: Math.max(detailed.redCards, Number(season.red_cards || 0) - Number(offset.redCards || 0)),
  };
  if (!PLAYER_META[player]?.seasonOffset && official.apps) official.averageRating = Number(season.average_rating || detailed.averageRating || 0);
  return official;
}

function setGroup(name, entries) {
  const group = dossier.querySelector(`[data-stat-group="${name}"]`);
  group.innerHTML = entries.map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join("");
}

// Playoff games count in FC27 and Career as well; this scope isolates them.
const playoffMatches = () => (archive.matches || []).filter((match) => match.match_type === "playoffMatch");
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const matchCount = (count) => `${count} MATCH${count === 1 ? "" : "ES"}`;

function scopeStats(player, scope) {
  if (scope === "playoffs") return aggregate(player, playoffMatches());
  const all = officialSeasonStats(player);
  if (scope === "session") return aggregate(player, recentSession(archive.matches || []));
  if (scope === "career") return careerStats(player, all);
  return all;
}

function achievedMilestones(stats) {
  const values = { ...stats, contributions: stats.goals + stats.assists };
  return Object.entries(MILESTONE_THRESHOLDS).flatMap(([metric, thresholds]) =>
    thresholds.filter((threshold) => values[metric] >= threshold).map((threshold) => ({ metric, threshold }))
  );
}

function milestonesReachedInLatestSession(player, currentStats) {
  const sessionStats = aggregate(player, recentSession(archive.matches || []));
  const current = { ...currentStats, contributions: currentStats.goals + currentStats.assists };
  const session = { ...sessionStats, contributions: sessionStats.goals + sessionStats.assists };
  return Object.entries(MILESTONE_THRESHOLDS).flatMap(([metric, thresholds]) => {
    const beforeSession = Math.max(0, Number(current[metric] || 0) - Number(session[metric] || 0));
    return thresholds
      .filter((threshold) => threshold > beforeSession && threshold <= Number(current[metric] || 0))
      .map((threshold) => ({ metric, threshold }));
  });
}

function nextMilestone(stats) {
  const values = { ...stats, contributions: stats.goals + stats.assists };
  return Object.entries(MILESTONE_THRESHOLDS).flatMap(([metric, thresholds]) => {
    const target = thresholds.find((threshold) => threshold > values[metric]);
    return target ? [{ metric, target, away: target - values[metric] }] : [];
  }).sort((a, b) => a.away - b.away)[0];
}

function renderLegacyTracking() {
  const totals = new Map(PLAYER_ORDER.map((player) => [player, officialSeasonStats(player)]));
  const recordsByPlayer = new Map(PLAYER_ORDER.map((player) => [player, []]));
  // Retired identities stay separate from active ones, even when a display name is reused.
  const formerPlayers = [...(legacy.former_players || []), ...(archive.former_players || [])];
  const formerStats = formerPlayers.map((player) => ({
    player: player.display_name,
    name: player.name,
    number: player.number,
    archived: true,
    stats: {
      apps: Number(player.season?.games_played || 0),
      goals: Number(player.season?.goals || 0),
      assists: Number(player.season?.assists || 0),
      motm: Number(player.season?.motm || 0),
    },
  }));
  const activeStats = PLAYER_ORDER.map((player) => ({ player, name: PLAYER_META[player].name, number: PLAYER_META[player].number, archived: false, stats: totals.get(player) }));
  const candidates = [...activeStats, ...formerStats];
  const recordHost = document.querySelector("#record-banners");
  const milestoneHost = document.querySelector("#milestone-banners");
  if (!recordHost || !milestoneHost) return;

  recordHost.innerHTML = CLUB_RECORDS.map((record) => {
    const challengers = candidates.map((candidate) => {
      const { stats } = candidate;
      return { ...candidate, value: record.key === "contributions" ? stats.goals + stats.assists : Number(stats[record.key] || 0) };
    }).sort((a, b) => b.value - a.value || Number(b.archived) - Number(a.archived));
    const leader = challengers[0];
    const broken = leader.value > record.value;
    const activeLeader = challengers.find((candidate) => !candidate.archived);
    const target = broken ? leader.value : record.value;
    const gap = Math.max(0, target + 1 - activeLeader.value);
    if (broken && !leader.archived) recordsByPlayer.get(leader.player).push({ ...record, current: leader.value });
    return `<article class="record-banner ${broken ? "record-broken" : ""}">
      <div class="record-crown">${broken && !leader.archived ? "NEW RECORD" : "CLUB RECORD"}</div>
      <span>${record.label}</span><strong>${target}</strong>
      <small>${broken ? leader.name : record.holder}</small>
      <div><b>${activeLeader.name}</b><em>${activeLeader.value} CURRENT · ${broken && !leader.archived ? "RECORD BROKEN" : `${gap} TO BREAK`}</em></div>
    </article>`;
  }).join("");

  // Only the current squad has a wall; retired identities keep their honours in the museum.
  milestoneHost.innerHTML = activeStats.map(({ name, number, stats }) => {
    const achieved = achievedMilestones(stats);
    const next = nextMilestone(stats);
    return `<article class="milestone-banner ${achieved.length ? "has-honours" : ""}">
      <header><span>${number}</span><div><small>PLAYER HONOURS</small><strong>${name}</strong></div></header>
      <div class="milestone-ribbons">${achieved.length ? achieved.map((item) => `<span><b>${item.threshold}</b>${MILESTONE_LABELS[item.metric]}</span>`).join("") : `<p>THE FIRST BANNER AWAITS.</p>`}</div>
      ${next ? `<footer><span>NEXT LANDMARK</span><b>${next.target} ${MILESTONE_LABELS[next.metric]}</b><small>${next.away} AWAY</small></footer>` : ""}
    </article>`;
  }).join("");

  squadCards.forEach((card) => {
    card.querySelector(".achievement-ribbon")?.remove();
    card.querySelector(".club-record-ribbon")?.remove();
    card.classList.remove("has-club-record");

    const playerRecords = recordsByPlayer.get(card.dataset.player) || [];
    if (playerRecords.length) {
      const banner = document.createElement("div");
      banner.className = "club-record-ribbon";
      const recordSummary = playerRecords.map((record) => `${record.label} ${record.current}`).join(" · ");
      const formerSummary = playerRecords.map((record) => `${record.holder} ${record.value}`).join(" · ");
      banner.innerHTML = `<span>BC · CLUB RECORD HOLDER</span><strong>${recordSummary}</strong><small>FC26 MARKS SURPASSED · ${formerSummary}</small>`;
      card.classList.add("has-club-record");
      card.prepend(banner);
    }

    const achievedThisSession = milestonesReachedInLatestSession(card.dataset.player, totals.get(card.dataset.player));
    const latest = achievedThisSession.at(-1);
    if (!latest) return;
    const ribbon = document.createElement("span");
    ribbon.className = "achievement-ribbon";
    const extra = achievedThisSession.length > 1 ? ` · +${achievedThisSession.length - 1} MORE` : "";
    ribbon.textContent = `★ ${latest.threshold} ${MILESTONE_LABELS[latest.metric]}${extra}`;
    card.querySelector(".squad-card-body").prepend(ribbon);
  });
}

// Head to head: one row per stat, one column per current player.
// kind sets formatting; per90 rows switch to a rate in Per 90 mode; best marks
// rows where the highest value leads (rows without it are never highlighted).
const ratio = (made, attempted) => (attempted ? (made / attempted) * 100 : null);
const COMPARE_GROUPS = [
  ["OUTPUT", [
    { label: "Appearances", kind: "count", value: (s) => s.apps, best: true },
    { label: "Minutes", kind: "count", value: (s) => (s.seconds === null ? null : s.seconds / 60), best: true },
    { label: "Goals", kind: "count", value: (s) => s.goals, per90: true, best: true },
    { label: "Assists", kind: "count", value: (s) => s.assists, per90: true, best: true },
    { label: "Goal contributions", kind: "count", value: (s) => s.goals + s.assists, per90: true, best: true },
    { label: "Second assists", kind: "count", value: (s) => s.secondAssists, per90: true, best: true },
    { label: "Player of the match", kind: "count", value: (s) => s.motm, per90: true, best: true },
    { label: "Average rating", kind: "rating", value: (s) => (s.apps ? s.averageRating : null), best: true },
    { label: "Match record", kind: "text", value: (s) => (s.apps ? `${s.wins}W ${s.draws}D ${s.losses}L` : null) },
    { label: "Win rate", kind: "pct", value: (s) => ratio(s.wins, s.apps), best: true },
  ]],
  ["SHOOTING", [
    { label: "Shots", kind: "count", value: (s) => s.shots, per90: true, best: true },
    { label: "Conversion", kind: "pct", value: (s) => ratio(s.goals, s.shots), best: true },
  ]],
  ["PASSING + CREATION", [
    { label: "Passes completed", kind: "count", value: (s) => s.passesMade, per90: true, best: true },
    { label: "Pass accuracy", kind: "pct", value: (s) => ratio(s.passesMade, s.passesAttempted), best: true },
    { label: "Through passes", kind: "count", value: (s) => s.throughPasses, per90: true, best: true },
  ]],
  ["POSSESSION", [
    { label: "Dribbles", kind: "count", value: (s) => s.dribbles, per90: true, best: true },
    { label: "Take-ons", kind: "count", value: (s) => s.takeOns, per90: true, best: true },
  ]],
  ["DEFENDING", [
    { label: "Tackles won", kind: "count", value: (s) => s.tacklesMade, per90: true, best: true },
    { label: "Tackle success", kind: "pct", value: (s) => ratio(s.tacklesMade, s.tacklesAttempted), best: true },
    { label: "Interceptions", kind: "count", value: (s) => s.interceptions, per90: true, best: true },
    { label: "Red cards", kind: "count", value: (s) => s.redCards },
  ]],
];

function compareValue(row, stats) {
  const raw = row.value(stats);
  if (raw === null || raw === undefined || Number.isNaN(raw)) return null;
  if (compareMode !== "per90" || !row.per90) return raw;
  return stats.seconds ? (raw * 5400) / stats.seconds : null;
}

function formatCompare(row, value) {
  if (value === null) return "—";
  if (row.kind === "text") return value;
  if (row.kind === "pct") return `${Math.round(value)}%`;
  if (row.kind === "rating") return value.toFixed(1);
  return compareMode === "per90" && row.per90 ? value.toFixed(2) : String(Math.round(value));
}

function renderCompare() {
  const table = document.querySelector("#compare-table");
  if (!table) return;
  const columns = PLAYER_ORDER.map((player) => ({ player, meta: PLAYER_META[player], stats: scopeStats(player, compareScope) }));
  const head = `<thead><tr><th scope="col"><span class="compare-corner">${compareMode === "per90" ? "PER 90 MINUTES" : "TOTALS"}</span></th>${columns.map(({ meta }) => {
    const [first, ...rest] = meta.name.split(" ");
    return `<th scope="col"><b>${meta.number}</b><span>${first}</span><strong>${rest.join(" ")}</strong></th>`;
  }).join("")}</tr></thead>`;
  const body = COMPARE_GROUPS.map(([group, rows], groupIndex) => {
    const lines = rows.map((row) => {
      const values = columns.map(({ stats }) => compareValue(row, stats));
      const numeric = values.filter((value) => typeof value === "number");
      const top = numeric.length ? Math.max(...numeric) : null;
      // Highlight a leader only when someone is ahead; a row where everyone is level shows no gold.
      const leads = row.best && top > 0 && numeric.some((value) => value !== top);
      const cells = values.map((value) => {
        const leader = leads && value !== null && Math.abs(value - top) < 1e-9;
        return `<td class="${[leader && "is-leader", row.kind === "text" && "is-text"].filter(Boolean).join(" ")}">${formatCompare(row, value)}</td>`;
      }).join("");
      return `<tr><th scope="row">${row.label}${compareMode === "per90" && row.per90 ? "<small>/90</small>" : ""}</th>${cells}</tr>`;
    }).join("");
    return `<tbody><tr class="compare-group"><th colspan="${columns.length + 1}" scope="rowgroup"><span>${String(groupIndex + 1).padStart(2, "0")}</span>${group}</th></tr>${lines}</tbody>`;
  }).join("");
  table.innerHTML = head + body;

  const sessionMatches = recentSession(archive.matches || []);
  const total = (archive.matches || []).length;
  const scopeText = compareScope === "session"
    ? (sessionMatches.length ? `LATEST SESSION · ${matchCount(sessionMatches.length)} · ${new Date(sessionMatches[0].timestamp * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase()}` : "NO SESSION YET")
    : compareScope === "playoffs"
      ? (playoffMatches().length ? `PLAYOFFS · ${matchCount(playoffMatches().length)}` : "NO PLAYOFF GAMES YET")
      : `${compareScope === "career" ? "WACKY WOMBATS CAREER" : "FC27 RECORD"} · ${matchCount(total)}`;
  document.querySelector("#compare-context").textContent = compareMode === "per90"
    ? `${scopeText} · RATES USE MINUTES PLAYED, SO SHORT SPELLS SWING THEM`
    : scopeText;
  document.querySelectorAll("[data-compare-scope]").forEach((button) => {
    const active = button.dataset.compareScope === compareScope;
    button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-compare-mode]").forEach((button) => {
    const active = button.dataset.compareMode === compareMode;
    button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active));
  });
}

function renderPlayoffs() {
  const section = document.querySelector("#playoff-section");
  if (!section) return;
  const matches = [...playoffMatches()].sort((a, b) => b.timestamp - a.timestamp);
  section.hidden = !matches.length;
  if (!matches.length) return;

  const count = (result) => matches.filter((match) => match.result === result).length;
  const goalsFor = matches.reduce((sum, match) => sum + Number(match.score_for || 0), 0);
  const goalsAgainst = matches.reduce((sum, match) => sum + Number(match.score_against || 0), 0);
  const gd = goalsFor - goalsAgainst;
  const record = [["PLAYED", matches.length], ["WON", count("W")], ["DRAWN", count("D")], ["LOST", count("L")], ["GOALS FOR", goalsFor], ["AGAINST", goalsAgainst], ["DIFFERENCE", `${gd > 0 ? "+" : ""}${gd}`]];
  document.querySelector("#playoff-record").innerHTML = record.map(([label, value]) => `<div><strong>${value}</strong><small>${label}</small></div>`).join("");
  document.querySelector("#playoff-line").textContent = `${count("W")}W ${count("D")}D ${count("L")}L · PLAYOFF GAMES ALSO COUNT IN FC27`;

  const totals = PLAYER_ORDER.map((player) => ({ player, stats: aggregate(player, matches) }));
  const leader = (label, key) => {
    const top = Math.max(...totals.map(({ stats }) => stats[key]));
    const names = top > 0 ? totals.filter(({ stats }) => stats[key] === top).map(({ player }) => PLAYER_META[player].name).join(" · ") : "—";
    return `<div><small>${label}</small><strong>${names}</strong><b>${top > 0 ? top : ""}</b></div>`;
  };
  document.querySelector("#playoff-leaders").innerHTML = leader("TOP SCORER", "goals") + leader("TOP ASSISTER", "assists");

  document.querySelector("#playoff-results").innerHTML = matches.map((match) => {
    const date = new Date(match.timestamp * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();
    const scorers = (match.players || []).filter((row) => Number(row.goals) > 0)
      .sort((a, b) => b.goals - a.goals)
      .map((row) => `${escapeHtml(PLAYER_META[row.display_name]?.name.split(" ").pop() || row.display_name)} ${row.goals}`).join(" · ");
    return `<li>
      <span class="playoff-date">${date}</span>
      <span class="playoff-opponent"><strong>${escapeHtml(match.opponent?.name || "Unknown club")}</strong><small>${scorers || "NO GOALSCORERS"}${match.winner_by_dnf ? " · OPPONENT QUIT" : ""}</small></span>
      <span class="playoff-score">${match.score_for}–${match.score_against}</span>
      <span class="playoff-result result-${match.result.toLowerCase()}">${match.result}</span>
    </li>`;
  }).join("");
}

// Record book: single-game bests and runs from the Wacky Wombats archive.
// Rows where a player logged 0 minutes never count (see aggregate()).
const tookPitch = (row) => Boolean(row) && !(row.seconds_played !== undefined && Number(row.seconds_played) === 0);
const chronological = (matches) => [...matches].sort((a, b) => a.timestamp - b.timestamp);
const shortDate = (timestamp) => new Date(timestamp * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();
const clockTime = (timestamp) => new Date(timestamp * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const playerName = (displayName) => escapeHtml(PLAYER_META[displayName]?.name || String(displayName).toUpperCase());
const matchLine = (match) => `vs ${escapeHtml(match.opponent?.name || "Unknown club")} · ${shortDate(match.timestamp)} · ${match.result} ${match.score_for}–${match.score_against}`;
const COMPETITION = { leagueMatch: "LEAGUE", playoffMatch: "PLAYOFF", friendlyMatch: "FRIENDLY" };

const SINGLE_GAME_RECORDS = [
  { label: "GOALS", value: (r) => r.goals },
  { label: "ASSISTS", value: (r) => r.assists },
  { label: "GOAL CONTRIBUTIONS", value: (r) => Number(r.goals) + Number(r.assists) },
  { label: "SECOND ASSISTS", value: (r) => r.second_assists },
  { label: "SHOTS", value: (r) => r.shots },
  { label: "PASSES COMPLETED", value: (r) => r.passes_made },
  { label: "PASS ACCURACY", kind: "pct", note: "MIN. 20 PASSES", value: (r) => (r.passes_attempted >= 20 ? (r.passes_made / r.passes_attempted) * 100 : null) },
  { label: "THROUGH PASSES", value: (r) => r.through_passes },
  { label: "DRIBBLES", value: (r) => r.dribbles_completed },
  { label: "TAKE-ONS", value: (r) => r.take_ons },
  { label: "TACKLES WON", value: (r) => r.tackles_made },
  { label: "TACKLE SUCCESS", kind: "pct", note: "MIN. 5 TACKLES", value: (r) => (r.tackles_attempted >= 5 ? (r.tackles_made / r.tackles_attempted) * 100 : null) },
  { label: "INTERCEPTIONS", value: (r) => r.interceptions },
];
// Clean sheets only count for games played in goal or defence (EA's per-match position).
const DEFENSIVE_POSITIONS = new Set(["goalkeeper", "defender"]);
const playedInDefence = (row) => DEFENSIVE_POSITIONS.has(row.position_group);
const CLEAN_SHEET_NOTE = "GK OR DEFENCE ONLY";
const CLEAN_SHEET_RUN = { label: "CLEAN SHEET RUN", note: CLEAN_SHEET_NOTE, eligible: playedInDefence, test: (row, match) => Number(match.score_against) === 0 };

const PLAYER_STREAKS = [
  { label: "SCORING RUN", test: (r) => r.goals > 0 },
  { label: "ASSIST RUN", test: (r) => r.assists > 0 },
  { label: "GOAL CONTRIBUTION RUN", test: (r) => r.goals + r.assists > 0 },
  { label: "POTM RUN", test: (r) => r.motm > 0 },
];
const TEAM_RUNS = [
  { label: "WINNING RUN", test: (m) => m.result === "W" },
  { label: "UNBEATEN RUN", test: (m) => m.result !== "L" },
  { label: "SCORING RUN", test: (m) => Number(m.score_for) > 0 },
];
const PLAYOFF_TOTALS = [
  { label: "APPEARANCES", key: "apps" }, { label: "GOALS", key: "goals" }, { label: "ASSISTS", key: "assists" },
  { label: "GOAL CONTRIBUTIONS", value: (s) => s.goals + s.assists }, { label: "PLAYER OF THE MATCH", key: "motm" },
  { label: "AVERAGE RATING", kind: "rating", note: "MIN. 2 APPS", value: (s) => (s.apps >= 2 ? s.averageRating : null) },
  { label: "SHOTS", key: "shots" }, { label: "PASSES COMPLETED", key: "passesMade" }, { label: "DRIBBLES", key: "dribbles" },
  { label: "TACKLES WON", key: "tacklesMade" }, { label: "INTERCEPTIONS", key: "interceptions" },
];

// Every entry tied on the top value, earliest first; no record until someone gets above zero.
function topEntries(entries) {
  const values = entries.map((entry) => entry.value).filter((value) => value !== null && value !== undefined && !Number.isNaN(value));
  const top = values.length ? Math.max(...values) : 0;
  if (!(top > 0)) return { value: null, holders: [] };
  return { value: top, holders: entries.filter((entry) => entry.value !== null && Math.abs(entry.value - top) < 1e-9) };
}

function singleGameRecord(def, matches) {
  const entries = [];
  chronological(matches).forEach((match) => (match.players || []).forEach((row) => {
    // An "Any" game credits one player with the whole team's numbers (see collect.py).
    if (!tookPitch(row) || row.any_position) return;
    const value = def.value(row);
    entries.push({ value: value === null ? null : Number(value), who: playerName(row.display_name), detail: matchLine(match) });
  }));
  return topEntries(entries);
}

// Longest stretches of consecutive entries passing `test`, every one of that length.
function longestRuns(entries, test) {
  const runs = [];
  let start = 0;
  let length = 0;
  entries.forEach((entry, index) => {
    if (test(entry)) { if (!length) start = index; length += 1; return; }
    if (length) runs.push({ start, end: index - 1, length });
    length = 0;
  });
  if (length) runs.push({ start, end: entries.length - 1, length, current: true });
  const best = Math.max(0, ...runs.map((run) => run.length));
  return runs.filter((run) => best > 0 && run.length === best);
}

const runDetail = (first, last) => (first === last ? shortDate(first) : `${shortDate(first)} → ${shortDate(last)}`);

// A player's run counts consecutive appearances, so games they missed don't break it.
function playerStreakRecord(def, matches) {
  const ordered = chronological(matches);
  const names = [...new Set(ordered.flatMap((match) => (match.players || []).map((row) => row.display_name)))];
  const entries = names.flatMap((name) => {
    const apps = ordered.map((match) => ({ match, row: (match.players || []).find((row) => row.display_name === name) }))
      .filter(({ row }) => tookPitch(row) && (!def.eligible || def.eligible(row)));
    return longestRuns(apps, ({ row, match }) => def.test(row, match)).map((run) => ({
      value: run.length, current: run.current, who: playerName(name), detail: runDetail(apps[run.start].match.timestamp, apps[run.end].match.timestamp),
    }));
  });
  return topEntries(entries);
}

function cleanSheetRecord(matches) {
  const names = [...new Set(matches.flatMap((match) => (match.players || []).map((row) => row.display_name)))];
  return topEntries(names.map((name) => {
    const games = matches.filter((match) => (match.players || []).some((row) => row.display_name === name && tookPitch(row) && playedInDefence(row)));
    const clean = games.filter((match) => Number(match.score_against) === 0).length;
    return { value: clean, who: playerName(name), detail: `${clean} IN ${games.length} GAME${games.length === 1 ? "" : "S"} IN GOAL OR DEFENCE` };
  }));
}

function teamRunRecord(def, matches) {
  const ordered = chronological(matches);
  return topEntries(longestRuns(ordered, def.test).map((run) => ({
    value: run.length, current: run.current, who: "WACKY WOMBATS", detail: runDetail(ordered[run.start].timestamp, ordered[run.end].timestamp),
  })));
}

function playoffTotalRecord(def, matches) {
  return topEntries(PLAYER_ORDER.map((player) => {
    const stats = aggregate(player, matches);
    const value = def.value ? def.value(stats) : stats[def.key];
    return { value: stats.apps ? value : null, who: playerName(player), detail: `${stats.apps} PLAYOFF APP${stats.apps === 1 ? "" : "S"}` };
  }));
}

function recordCard(def, record, unit) {
  const { value, holders } = record;
  const text = value === null ? "—" : def.kind === "pct" ? `${Math.round(value)}%` : def.kind === "rating" ? value.toFixed(1) : String(value);
  const shown = holders.slice(0, 3);
  const list = value === null
    ? `<p class="record-empty">NOT SET YET</p>`
    : `<ul>${shown.map((holder) => `<li><b>${holder.who}</b><span>${holder.detail}${holder.current ? " <i>CURRENT</i>" : ""}</span></li>`).join("")}</ul>${holders.length > 3 ? `<p class="record-more">+${holders.length - 3} MORE</p>` : ""}`;
  return `<article class="record-card${holders.some((holder) => holder.current) ? " is-current" : ""}">
    <header><small>${def.label}</small>${def.note ? `<em>${def.note}</em>` : ""}</header>
    <strong>${text}${unit && value !== null ? `<span>${unit}</span>` : ""}</strong>
    ${list}
  </article>`;
}

function renderRecords() {
  const host = document.querySelector("#record-book");
  if (!host) return;
  const playoffs = recordsScope === "playoffs";
  const matches = playoffs ? playoffMatches() : archive.matches || [];
  const section = (index, title, cards) => `<section class="record-section"><h2><span>${String(index).padStart(2, "0")}</span>${title}</h2><div class="record-grid">${cards.join("")}</div></section>`;
  const single = SINGLE_GAME_RECORDS.map((def) => recordCard(def, singleGameRecord(def, matches)));
  const streaks = PLAYER_STREAKS.map((def) => recordCard(def, playerStreakRecord(def, matches), "GAMES"));
  const team = TEAM_RUNS.map((def) => recordCard(def, teamRunRecord(def, matches), "GAMES"));
  const cleanSheets = [
    recordCard({ label: "CLEAN SHEETS", note: CLEAN_SHEET_NOTE }, cleanSheetRecord(matches)),
    recordCard(CLEAN_SHEET_RUN, playerStreakRecord(CLEAN_SHEET_RUN, matches), "GAMES"),
  ];
  const sections = playoffs
    ? [["SINGLE-GAME RECORDS · PLAYOFF GAMES", single], ["PLAYOFF TOTALS", PLAYOFF_TOTALS.map((def) => recordCard(def, playoffTotalRecord(def, matches)))], ["PLAYER STREAKS · PLAYOFF GAMES", streaks], ["CLEAN SHEETS · PLAYOFF GAMES", cleanSheets], ["TEAM RUNS · PLAYOFF GAMES", team]]
    : [["SINGLE-GAME RECORDS", single], ["PLAYER STREAKS", streaks], ["CLEAN SHEETS", cleanSheets], ["TEAM RUNS", team]];
  host.innerHTML = matches.length ? sections.map(([title, cards], index) => section(index + 1, title, cards)).join("") : `<p class="record-empty-page">${playoffs ? "NO PLAYOFF GAMES YET." : "NO MATCHES YET."}</p>`;
  document.querySelector("#records-context").textContent = `${playoffs ? "PLAYOFF GAMES ONLY" : "ALL GAMES"} · ${matchCount(matches.length)} · STREAKS COUNT CONSECUTIVE APPEARANCES ACROSS SESSIONS`;
  document.querySelectorAll("[data-records-scope]").forEach((button) => {
    const active = button.dataset.recordsScope === recordsScope;
    button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active));
  });
}

// Match centre: one session at a time, oldest session first in the list.
function sessionsOf(matches) {
  const ordered = chronological(matches);
  const sessions = [];
  ordered.forEach((match, index) => {
    if (!index || match.timestamp - ordered[index - 1].timestamp > 60 * 60) sessions.push([]);
    sessions[sessions.length - 1].push(match);
  });
  return sessions;
}

const resultLine = (matches) => ["W", "D", "L"].map((result) => `${matches.filter((match) => match.result === result).length}${result}`).join(" ");
const MATCH_ROWS = [
  ["MINUTES", (r) => Math.round(Number(r.seconds_played || 0) / 60)],
  ["GOALS", (r) => r.goals], ["ASSISTS", (r) => r.assists], ["RATING", (r) => Number(r.rating || 0).toFixed(1)],
  ["SHOTS", (r) => r.shots], ["SECOND ASSISTS", (r) => r.second_assists],
  ["PASSES", (r) => `${r.passes_made}/${r.passes_attempted}`], ["PASS ACCURACY", (r) => percent(r.passes_made, r.passes_attempted)],
  ["THROUGH PASSES", (r) => r.through_passes], ["DRIBBLES", (r) => r.dribbles_completed],
  ["TACKLES", (r) => `${r.tackles_made}/${r.tackles_attempted}`], ["INTERCEPTIONS", (r) => r.interceptions],
];

function matchCard(match, number) {
  const rows = (match.players || []).filter(tookPitch)
    .sort((a, b) => (PLAYER_ORDER.indexOf(a.display_name) + 1 || 99) - (PLAYER_ORDER.indexOf(b.display_name) + 1 || 99));
  const benched = (match.players || []).filter((row) => !tookPitch(row)).map((row) => playerName(row.display_name));
  const anyPosition = (match.players || []).filter((row) => tookPitch(row) && row.any_position).map((row) => playerName(row.display_name));
  const head = `<tr><th scope="col"><span class="compare-corner">GAME ${number}</span></th>${rows.map((row) => `<th scope="col">${row.motm > 0 ? '<i class="potm-star" title="Player of the match">★ POTM</i>' : ""}<strong>${playerName(row.display_name).split(" ").pop()}</strong></th>`).join("")}</tr>`;
  const body = MATCH_ROWS.map(([label, value]) => `<tr><th scope="row">${label}</th>${rows.map((row) => `<td>${value(row)}</td>`).join("")}</tr>`).join("");
  return `<article class="match-card">
    <header>
      <div><small>${clockTime(match.timestamp)} · <b class="comp comp-${(COMPETITION[match.match_type] || "LEAGUE").toLowerCase()}">${COMPETITION[match.match_type] || "LEAGUE"}</b>${match.winner_by_dnf ? " · OPPONENT QUIT" : ""}</small>
      <h3>${escapeHtml(match.opponent?.name || "Unknown club")}</h3></div>
      <div class="match-score"><strong>${match.score_for}–${match.score_against}</strong><span class="playoff-result result-${match.result.toLowerCase()}">${match.result}</span></div>
    </header>
    ${rows.length ? `<table class="compare-table match-table"><thead>${head}</thead><tbody>${body}</tbody></table>` : ""}
    ${benched.length ? `<p class="match-note">${benched.join(" · ")} joined but didn't play (0 minutes), so it isn't counted.</p>` : ""}
    ${anyPosition.length ? `<p class="match-note">${anyPosition.join(" · ")} played the "Any" position, so EA credited them with the whole team's passes and tackles. This game doesn't count towards single-game records.</p>` : ""}
  </article>`;
}

function renderSessions() {
  const select = document.querySelector("#session-select");
  if (!select) return;
  const sessions = sessionsOf(archive.matches || []);
  const summary = document.querySelector("#session-summary");
  const list = document.querySelector("#session-matches");
  if (!sessions.length) { select.innerHTML = ""; summary.innerHTML = `<p class="record-empty-page">NO SESSIONS YET.</p>`; list.innerHTML = ""; return; }
  const index = Math.min(Math.max(selectedSession ?? sessions.length - 1, 0), sessions.length - 1);
  const session = sessions[index];

  select.innerHTML = sessions.map((games, i) => `<option value="${i}">SESSION ${i + 1} · ${shortDate(games[0].timestamp)} · ${matchCount(games.length)} · ${resultLine(games)}</option>`).reverse().join("");
  select.value = String(index);
  document.querySelector('[data-session-step="-1"]').disabled = index === 0;
  document.querySelector('[data-session-step="1"]').disabled = index === sessions.length - 1;

  const goalsFor = session.reduce((sum, match) => sum + Number(match.score_for || 0), 0);
  const goalsAgainst = session.reduce((sum, match) => sum + Number(match.score_against || 0), 0);
  const playoffs = session.filter((match) => match.match_type === "playoffMatch").length;
  const tiles = [["GAMES", session.length], ["WON", session.filter((m) => m.result === "W").length], ["DRAWN", session.filter((m) => m.result === "D").length], ["LOST", session.filter((m) => m.result === "L").length], ["GOALS FOR", goalsFor], ["AGAINST", goalsAgainst]];
  const players = PLAYER_ORDER.map((player) => ({ player, stats: aggregate(player, session) })).filter(({ stats }) => stats.apps);
  summary.innerHTML = `<div class="session-head">
      <p class="compare-context">SESSION ${index + 1} OF ${sessions.length} · ${shortDate(session[0].timestamp)} · ${clockTime(session[0].timestamp)}–${clockTime(session[session.length - 1].timestamp)}${playoffs ? ` · ${playoffs} PLAYOFF GAME${playoffs === 1 ? "" : "S"}` : ""}</p>
      <div class="playoff-record session-record">${tiles.map(([label, value]) => `<div><strong>${value}</strong><small>${label}</small></div>`).join("")}</div>
      <table class="compare-table session-players"><thead><tr><th scope="col"><span class="compare-corner">SESSION TOTALS</span></th>${["APPS", "G", "A", "AVG", "POTM"].map((label) => `<th scope="col"><strong>${label}</strong></th>`).join("")}</tr></thead>
      <tbody>${players.map(({ player, stats }) => `<tr><th scope="row">${playerName(player)}</th><td>${stats.apps}</td><td>${stats.goals}</td><td>${stats.assists}</td><td>${stats.averageRating.toFixed(1)}</td><td>${stats.motm}</td></tr>`).join("")}</tbody></table>
    </div>`;
  list.innerHTML = session.map((match, i) => matchCard(match, i + 1)).join("");
}

function renderDossier() {
  if (!currentPlayer) return;
  const meta = PLAYER_META[currentPlayer];
  const profile = profileFor(currentPlayer);
  const stats = scopeStats(currentPlayer, currentScope);
  const historicCareer = currentScope === "career" && Boolean(meta.careerBase);
  const contribution = stats.goals + stats.assists;
  dossier.querySelector("#dossier-image").src = meta.image;
  dossier.querySelector("#dossier-image").alt = `${meta.name} in the Basket Carriers kit`;
  dossier.querySelector("#dossier-number").textContent = meta.number;
  dossier.querySelector("#dossier-name").textContent = meta.name;
  dossier.querySelector("#dossier-position").textContent = meta.position;
  dossier.querySelector("#dossier-height").textContent = profile.height_cm ? `${profile.height_cm} CM` : "—";
  dossier.querySelector("#dossier-minutes").textContent = stats.seconds === null ? `${formatNumber(aggregate(currentPlayer, archive.matches || []).seconds / 60)} FC27` : formatNumber(stats.seconds / 60);
  dossier.querySelector("#dossier-scope-label").textContent = currentScope === "session" ? "LATEST SESSION" : currentScope === "career" ? "WACKY WOMBATS CAREER" : currentScope === "playoffs" ? "PLAYOFF RECORD" : "FC27 RECORD";
  dossier.querySelector("#dossier-updated").textContent = archive.last_updated ? `UPDATED ${new Date(archive.last_updated).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).toUpperCase()}` : "AWAITING LIVE ARCHIVE";
  dossier.querySelectorAll("[data-scope]").forEach((button) => button.classList.toggle("active", button.dataset.scope === currentScope));
  dossier.querySelectorAll("[data-dossier-stat]").forEach((element) => {
    const key = element.dataset.dossierStat;
    element.textContent = key === "averageRating" ? (stats.apps ? formatNumber(stats[key], 1) : "—") : formatNumber(stats[key]);
  });
  setGroup("output", [["GOAL CONTRIBUTIONS", contribution], ["PLAYER OF THE MATCH", stats.motm], ["SECOND ASSISTS", stats.secondAssists], [historicCareer ? "FC27 MATCH RECORD" : "MATCH RECORD", `${stats.wins}W · ${stats.draws}D · ${stats.losses}L`], ["GOALS / 90", per90(stats.goals, stats)], ["ASSISTS / 90", per90(stats.assists, stats)], ["G+A / 90", per90(contribution, stats)], ["SECOND ASSISTS / 90", per90(stats.secondAssists, stats)]]);
  setGroup("shooting", [[historicCareer ? "TRACKED SHOTS" : "SHOTS", stats.shots], [historicCareer ? "TRACKED CONVERSION" : "CONVERSION", percent(historicCareer ? stats.trackedGoals : stats.goals, stats.shots)], ["SHOTS / 90", per90(stats.shots, stats)], ["RED CARDS", stats.redCards]]);
  setGroup("passing", [["PASSES COMPLETED", stats.passesMade], ["PASSES ATTEMPTED", stats.passesAttempted], ["PASS ACCURACY", percent(stats.passesMade, stats.passesAttempted)], ["THROUGH PASSES", stats.throughPasses], ["PASSES / 90", per90(stats.passesMade, stats)], ["THROUGH PASSES / 90", per90(stats.throughPasses, stats)]]);
  setGroup("possession", [["DRIBBLES", stats.dribbles], ["TAKE-ONS", stats.takeOns], ["DRIBBLES / 90", per90(stats.dribbles, stats)], ["TAKE-ONS / 90", per90(stats.takeOns, stats)]]);
  setGroup("defending", [["TACKLES WON", stats.tacklesMade], ["TACKLES ATTEMPTED", stats.tacklesAttempted], ["TACKLE SUCCESS", percent(stats.tacklesMade, stats.tacklesAttempted)], ["INTERCEPTIONS", stats.interceptions], ["TACKLES WON / 90", per90(stats.tacklesMade, stats)], ["INTERCEPTIONS / 90", per90(stats.interceptions, stats)]]);
  dossier.querySelector("#dossier-note").textContent = historicCareer ? "FC26 minutes were not supplied by EA, so Career per-90 values are intentionally left blank. All raw Career totals remain combined." : "Per-90 figures use verified match minutes. A Session closes after a 60-minute break between matches.";
}

function openDossier(player) {
  currentPlayer = player;
  const latest = Math.max(0, ...(archive.matches || []).map((match) => Number(match.timestamp || 0)));
  if (!sessionStorage.getItem("bc-stat-scope")) currentScope = latest && ((Date.now() / 1000) - latest) < (12 * 60 * 60) ? "session" : "fc27";
  renderDossier();
  if (!dossier.open) dossier.showModal();
}

function updateMainCards() {
  squadCards.forEach((card) => {
    const stats = officialSeasonStats(card.dataset.player);
    card.querySelectorAll("[data-card-stat]").forEach((element) => {
      const key = element.dataset.cardStat;
      element.textContent = key === "averageRating" ? (stats.apps ? formatNumber(stats[key], 1) : "—") : formatNumber(stats[key]);
    });
  });
  const detailedGames = (archive.matches || []).length;
  const summary = archive.club?.playoff_summary;
  const useSummary = Number(summary?.games_played || 0) > detailedGames;
  const games = useSummary ? Number(summary.games_played) : detailedGames;
  const wins = useSummary ? Number(summary.wins) : (archive.matches || []).filter((match) => match.result === "W").length;
  const draws = useSummary ? Number(summary.draws) : (archive.matches || []).filter((match) => match.result === "D").length;
  const losses = useSummary ? Number(summary.losses) : (archive.matches || []).filter((match) => match.result === "L").length;
  const goalsFor = useSummary ? Number(summary.goals_for) : (archive.matches || []).reduce((sum, match) => sum + Number(match.score_for || 0), 0);
  const goalsAgainst = useSummary ? Number(summary.goals_against) : (archive.matches || []).reduce((sum, match) => sum + Number(match.score_against || 0), 0);
  const gd = useSummary ? Number(summary.goal_difference) : goalsFor - goalsAgainst;
  document.querySelector("#data-summary").textContent = games ? `${games} MATCHES · ${wins}W ${draws}D ${losses}L · GD ${gd >= 0 ? "+" : ""}${gd}` : "AWAITING FIRST MATCH";
  const lastUpdated = Date.parse(archive.last_updated || "");
  const archiveDelayed = !Number.isFinite(lastUpdated) || Date.now() - lastUpdated > 6 * 60 * 60 * 1000;
  document.querySelector("#data-status").textContent = !archive.club ? "WAITING FOR CLUB" : archiveDelayed ? "ARCHIVE DELAYED" : games ? "LIVE ARCHIVE" : "AWAITING MATCH";
  renderLegacyTracking();
  renderPlayoffs();
  renderCompare();
  renderRecords();
  renderSessions();
}

async function loadArchive() {
  try {
    const [live, frozen] = await Promise.all([
      fetch(`data/matches.json?ts=${Date.now()}`, { cache: "no-store" }),
      fetch(LEGACY_ARCHIVE, { cache: "no-store" }),
    ]);
    if (!live.ok || !frozen.ok) throw new Error("archive unavailable");
    const current = await live.json();
    legacy = await frozen.json();
    // Until the collector finds Wacky Wombats, data/matches.json still holds the
    // retired Basket Carriers archive, which must not count for the new squad.
    if (String(current.club?.name || "").toUpperCase() === CLUB_NAME) archive = current;
    updateMainCards();
  } catch (error) {
    document.querySelector("#data-summary").textContent = "ARCHIVE TEMPORARILY UNAVAILABLE";
    document.querySelector("#data-status").textContent = "RETRYING NEXT REFRESH";
  }
}

window.addEventListener("hashchange", () => showRoute(location.hash.slice(1)));
showRoute(location.hash.slice(1));
exhibitionButtons.forEach((button) => button.addEventListener("click", () => showExhibition(button.dataset.exhibitionTarget)));

lockers.forEach((locker) => {
  const trigger = locker.querySelector(".locker-trigger");
  const record = locker.querySelector(".locker-record");
  trigger.addEventListener("click", () => {
    const opening = !locker.classList.contains("is-lit");
    lockers.forEach((item) => { item.classList.remove("is-lit"); item.querySelector(".locker-trigger").setAttribute("aria-expanded", "false"); item.querySelector(".locker-record").setAttribute("aria-hidden", "true"); });
    if (opening) { locker.classList.add("is-lit"); trigger.setAttribute("aria-expanded", "true"); record.setAttribute("aria-hidden", "false"); }
  });
});

squadCards.forEach((card) => {
  card.addEventListener("click", () => openDossier(card.dataset.player));
  card.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDossier(card.dataset.player); } });
});

document.querySelectorAll("[data-compare-scope]").forEach((button) => button.addEventListener("click", () => { compareScope = button.dataset.compareScope; renderCompare(); }));
document.querySelector("#session-select").addEventListener("change", (event) => { selectedSession = Number(event.target.value); renderSessions(); });
document.querySelectorAll("[data-session-step]").forEach((button) => button.addEventListener("click", () => {
  const last = sessionsOf(archive.matches || []).length - 1;
  selectedSession = Math.min(Math.max((selectedSession ?? last) + Number(button.dataset.sessionStep), 0), last);
  renderSessions();
}));
document.querySelectorAll("[data-records-scope]").forEach((button) => button.addEventListener("click", () => { recordsScope = button.dataset.recordsScope; renderRecords(); }));
document.querySelectorAll("[data-compare-mode]").forEach((button) => button.addEventListener("click", () => { compareMode = button.dataset.compareMode; renderCompare(); }));

dossier.querySelector(".dossier-close").addEventListener("click", () => dossier.close());
dossier.addEventListener("click", (event) => { if (event.target === dossier) dossier.close(); });
dossier.querySelectorAll("[data-scope]").forEach((button) => button.addEventListener("click", () => { currentScope = button.dataset.scope; sessionStorage.setItem("bc-stat-scope", currentScope); renderDossier(); }));

loadArchive();
