(function (root, factory) {
  const scene = factory();
  if (typeof module === 'object' && module.exports) module.exports = scene;
  else (root.RegieScenes = root.RegieScenes || []).push(scene);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Banc d'essai : tous les téléphones flashent au même instant.
  // Si le flash est simultané d'un bout à l'autre de la salle, la régie est prête.
  return {
    id: 'synchro',
    title: "Banc d'essai",
    order: 1,
    defaultRole: 'light',

    onEnter(ctx) {
      this.state = { period: 4000, pulseAt: 0, t0: ctx.now() };
    },

    view(c) {
      const s = this.state;
      return {
        type: 'flow',
        index: c.slot || 0,
        period: s.period,
        pulseAt: s.pulseAt,
        t0: s.t0,
      };
    },

    stage(ctx) {
      const s = this.state;
      return {
        type: 'synchro',
        count: ctx.phones().length,
        period: s.period,
        pulseAt: s.pulseAt,
        t0: s.t0,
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
      if (id === 'pulse') this.state.pulseAt = ctx.now();
      ctx.push();
    },
  };
});
