import { TEAM_RANGE } from '../shared/team.js';

const nearby = (a, b) => a.s[11] > 0 && b.s[11] > 0 &&
  Math.hypot(a.s[0] - b.s[0], a.s[1] - b.s[1]) <= TEAM_RANGE;

// Membership belongs to a live connection. Only teammates receive each other's IDs as allies.
export function createTeams(players, send) {
  function sync() {
    const grouped = [], busy = [];
    for (const p of players.values()) {
      if (p.team) grouped.push(p.id);
      if (p.invite) busy.push(p.id);
    }
    for (const p of players.values()) {
      const invite = p.invite;
      send(p.ws, { t: 'team', grouped, busy,
        allies: p.team ? [...p.team].filter(q => q !== p).map(q => q.id) : [],
        from: invite?.to === p ? invite.from.id : null,
        to: invite?.from === p ? invite.to.id : null });
    }
  }

  function cancel({ from, to }) {
    from.invite = to.invite = null;
  }

  function leave(p) {
    if (p.invite) cancel(p.invite);
    const team = p.team;
    if (!team) return;
    team.delete(p);
    p.team = null;
    if (team.size === 1) for (const last of team) last.team = null;
  }

  function act(p, { action, id }) {
    const q = players.get(id), invite = p.invite;
    if (action === 'leave' && p.team) {
      if (api.bound(p)) return send(p.ws, { t: 'note', text: 'Проклятые земли держат отряд. Сначала выйдите все.' });
      leave(p);
    } else if (action === 'cancel' && invite && (invite.from === q || invite.to === q) && q !== p) {
      cancel(invite);
    } else if (action === 'accept' && invite && invite.from === q && invite.to === p) {
      cancel(invite);
      if (Date.now() < invite.until && nearby(p, q) && !(p.team && q.team)) {
        const team = p.team || q.team || new Set();
        team.add(p).add(q);
        p.team = q.team = team;
      }
    } else if (action === 'invite' && q && q !== p && !invite && !q.invite &&
        !(p.team && q.team) && nearby(p, q) && !(Date.now() < p.nextInvite)) {
      p.nextInvite = Date.now() + 2000;
      p.invite = q.invite = { from: p, to: q, until: Date.now() + 15000 };
    } else return;
    sync();
  }

  function tick(now) {
    let changed = false;
    for (const p of players.values()) {
      const invite = p.invite;
      if (invite && (now >= invite.until || !nearby(invite.from, invite.to))) {
        cancel(invite);
        changed = true;
      }
    }
    if (changed) sync();
  }
  const api = { sync, act, leave, tick, bound: () => false };
  return api;
}
