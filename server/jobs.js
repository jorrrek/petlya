// The notice board: who has taken which sheet, how far along he is, and what he is paid for it back in the town.
import { BOARD, WORK, jobOf, jobsOf } from '../shared/jobs.js';
import { PURSE } from '../shared/market.js';

export class Jobs {
  /** host: { loot, growth, send(p, msg) } */
  constructor(host) { Object.assign(this, host); }

  arrive(p) {
    const { own } = p, held = jobOf(own.job), past = own.jobbed;
    own.job = held && { day: held.day, i: held.i, done: held.done };
    own.jobbed = Number.isInteger(past?.day) && Array.isArray(past.done) ? { day: past.day, done: [0, 1, 2].filter((i) => past.done.includes(i)) } : { day: 0, done: [] };
  }
  tell(p, more) { this.send(p, { t: 'job', job: p.own.job, ...more }); }
  near(p) { return p.s[11] > 0 && Math.hypot(p.s[0] - BOARD.x, p.s[1] - BOARD.z) < BOARD.r + 2; }
  /** What he has already been paid for today. */
  paid(p) { return p.own.jobbed.day === this.loot.day ? p.own.jobbed.done : []; }
  show(p) { this.send(p, { t: 'board', day: this.loot.day, done: this.paid(p) }); }

  /** Whoever gets the experience gets it into the count as well: friends work off their sheets together. */
  fallen(f, by) {
    for (const p of this.growth.heirs(f, by)) {
      const { job } = p.own;
      if (!job) continue;
      const { kind, need } = jobsOf(job.day)[job.i];
      if (job.done >= need || !WORK[kind].kinds.includes(f.kind)) continue;
      job.done++;
      this.tell(p, { add: 1 });
    }
  }

  hear(p, m) {
    if (!['board', 'takeJob', 'leaveJob', 'payJob'].includes(m.t)) return false;
    if (!this.near(p) || p.deal) return true;
    const { own } = p, { day } = this.loot, note = (text) => this.send(p, { t: 'note', text });
    if (m.t === 'takeJob') {
      // The page may have turned while he was reading.
      if (m.day === day && [0, 1, 2].includes(m.i) && !own.job && !this.paid(p).includes(m.i)) {
        own.job = { day, i: m.i, done: 0 };
        this.loot.tell(p);
        this.tell(p, { taken: true });
      }
    } else if (m.t === 'leaveJob') {
      if (own.job) { own.job = null; this.loot.tell(p); this.tell(p); }
    } else if (m.t === 'payJob') {
      const job = jobOf(own.job);
      if (!job?.ready) return true;
      if (own.coins + job.pay > PURSE) { note('Награда не влезет в кошель. Потрать сначала.'); return true; }
      own.coins += job.pay;
      if (job.day === day) own.jobbed = { day, done: [...this.paid(p), job.i] };
      own.job = null;
      this.growth.earn(p, job.xp);
      this.loot.tell(p);
      this.tell(p, { paid: job.pay });
    }
    this.show(p);
    return true;
  }
}
