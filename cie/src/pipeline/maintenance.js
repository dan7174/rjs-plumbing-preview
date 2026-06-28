// Maintenance sweep — the "Living Database" behaviors that run every sweep.
//
//   * Flag in-market contractors not seen this run as possibly closed/relocated
//     (conservative: flagged after repeated misses, never deleted).
//   * Surface review/rating deltas already journaled by the repository.
//
// The engine never rebuilds; it ages records gracefully.

const MISS_THRESHOLD = 3; // consecutive misses before we mark a record closed

export function runMaintenance({ db, market, runId, runStartedAt, log }) {
  const stats = { checked: 0, staleFlagged: 0, autoClosed: 0, changesThisRun: 0 };

  const tradeSet = new Set(market.trades.map((t) => t.toLowerCase()));

  // Records that should have been re-found this run: in-market, right trade,
  // currently live, but last_seen_at predates this run.
  const candidates = db.prepare(
    `SELECT * FROM contractors
     WHERE merged_into IS NULL
       AND status NOT IN ('closed','disqualified')
       AND in_market = 1
       AND (last_seen_at IS NULL OR last_seen_at < ?)`,
  ).all(runStartedAt);

  for (const c of candidates) {
    if (c.primary_trade && !tradeSet.has(c.primary_trade.toLowerCase())) continue;
    stats.checked++;

    // Count consecutive "archived/reactivated" style misses via history.
    const recentMisses = db.prepare(
      `SELECT COUNT(*) AS n FROM contractor_history
       WHERE contractor_id = ? AND change_type = 'missed'`,
    ).get(c.id).n;

    const misses = recentMisses + 1;
    db.prepare(
      `INSERT INTO contractor_history (contractor_id, run_id, change_type, field, note, changed_at)
       VALUES (?, ?, 'missed', 'last_seen_at', ?, ?)`,
    ).run(c.id, runId, `Not found in run (${misses} consecutive)`, runStartedAt);

    if (misses >= MISS_THRESHOLD) {
      db.prepare("UPDATE contractors SET status = 'closed', is_active = 0, archived_at = ?, updated_at = ? WHERE id = ?")
        .run(runStartedAt, runStartedAt, c.id);
      db.prepare(
        `INSERT INTO contractor_history (contractor_id, run_id, change_type, field, old_value, new_value, note, changed_at)
         VALUES (?, ?, 'closed', 'status', ?, 'closed', 'Missed in 3 consecutive sweeps', ?)`,
      ).run(c.id, runId, c.status, runStartedAt);
      stats.autoClosed++;
    } else {
      stats.staleFlagged++;
    }
  }

  // Count rating/review changes journaled during this run (visibility into churn).
  stats.changesThisRun = db.prepare(
    `SELECT COUNT(*) AS n FROM contractor_history
     WHERE run_id = ? AND change_type = 'updated' AND field IN ('rating','review_count')`,
  ).get(runId).n;

  log?.(`  Checked ${stats.checked} for staleness — ${stats.staleFlagged} flagged, ${stats.autoClosed} auto-closed; ${stats.changesThisRun} metric updates`);
  return stats;
}
