(function (root, factory) {
  const scene = factory();
  if (typeof module === 'object' && module.exports) module.exports = scene;
  else (root.RegieScenes = root.RegieScenes || []).push(scene);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Lumière : les téléphones deviennent des sources de couleur pilotées en direct.
  // C'est la couche visuelle réutilisable pour un spectacle.
  const SWATCHES = ['#ff2d55', '#ff8a00', '#ffd60a', '#25d07a', '#22c3e6', '#5b8cff', '#a259ff', '#ffffff'];

  return {
    id: 'lampe',
    title: 'Lumière',
    order: 2,
    defaultRole: 'light',

    onEnter(ctx) {
      this.state = { color: '#ff2d55', mode: 'static', pulseAt: 0, t0: ctx.now() };
    },

    view(c) {
      const s = this.state;
      if (s.mode === 'rainbow') {
        return { type: 'flow', mode: 'rainbow', index: c.slot || 0, period: 6000, pulseAt: s.pulseAt, t0: s.t0 };
      }
      return { type: 'color', color: s.color, pulseAt: s.pulseAt, t0: s.t0 };
    },

    stage(ctx) {
      const s = this.state;
      return {
        type: 'wall',
        mode: s.mode,
        color: s.color,
        count: ctx.phones().length,
        pulseAt: s.pulseAt,
        t0: s.t0,
      };
    },

    controls() {
      return [
        { type: 'colors', id: 'color', label: 'Couleur', value: this.state.color, colors: SWATCHES },
        { type: 'button', id: 'rainbow', label: 'Arc-en-ciel', tone: this.state.mode === 'rainbow' ? 'primary' : 'plain' },
        { type: 'button', id: 'static', label: 'Couleur fixe' },
        { type: 'button', id: 'pulse', label: 'Flash', tone: 'primary' },
      ];
    },

    cmd(id, value, ctx) {
      const s = this.state;
      if (id === 'color') {
        s.color = String(value).slice(0, 16);
        s.mode = 'static';
      }
      if (id === 'rainbow') s.mode = 'rainbow';
      if (id === 'static') s.mode = 'static';
      if (id === 'pulse') s.pulseAt = ctx.now();
      ctx.push();
    },
  };
});
