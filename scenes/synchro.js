'use strict';
/**
 * Banc d'essai de la synchro.
 * Tous les téléphones flashent au même instant, et défilent ensemble.
 * Si le flash est simultané partout : la régie est prête.
 */
module.exports = {
  id: 'synchro',
  title: "Banc d'essai",
  order: 1,
  defaultRole: 'light',

  onEnter(ctx) {
    this.t0 = ctx.now();
    this.state = { period: 4000 };
    this.pulseAt = 0;
  },

  view(c) {
    return {
      type: 'flow',
      index: c.slot || 0,
      period: this.state.period,
      pulseAt: this.pulseAt,
      t0: this.t0,
    };
  },

  stage(ctx) {
    return {
      type: 'synchro',
      count: ctx.phones().length,
      period: this.state.period,
      pulseAt: this.pulseAt,
      t0: this.t0,
    };
  },

  controls() {
    return [
      {
        type: 'range', id: 'period', label: 'Période', min: 1000, max: 8000, step: 500,
        value: this.state.period, unit: 'ms',
      },
      { type: 'button', id: 'pulse', label: 'Flash maintenant', tone: 'primary' },
    ];
  },

  cmd(id, value, ctx) {
    if (id === 'period') this.state.period = Number(value) || 4000;
    if (id === 'pulse') this.pulseAt = ctx.now();
    ctx.push();
  },
};
