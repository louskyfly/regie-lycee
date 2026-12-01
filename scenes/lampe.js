'use strict';
/**
 * Lumière : les téléphones deviennent des sources de couleur, pilotées en direct.
 * C'est la couche visuelle réutilisable pour le Just Dance et le karaoké.
 */
const SWATCHES = ['#ff2d55', '#ff8a00', '#ffd60a', '#25d07a', '#22c3e6', '#5b8cff', '#a259ff', '#ffffff'];

module.exports = {
  id: 'lampe',
  title: 'Lumière',
  order: 2,
  defaultRole: 'light',

  onEnter(ctx) {
    this.t0 = ctx.now();
    this.pulseAt = 0;
    this.state = { color: '#ff2d55', mode: 'static' };
  },

  view(c) {
    if (this.state.mode === 'rainbow') {
      return { type: 'flow', mode: 'rainbow', index: c.slot || 0, period: 6000, pulseAt: this.pulseAt, t0: this.t0 };
    }
    return { type: 'color', color: this.state.color, pulseAt: this.pulseAt, t0: this.t0 };
  },

  stage(ctx) {
    return {
      type: 'wall',
      mode: this.state.mode,
      color: this.state.color,
      count: ctx.phones().length,
      pulseAt: this.pulseAt,
      t0: this.t0,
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
    if (id === 'color') {
      this.state.color = String(value).slice(0, 16);
      this.state.mode = 'static';
    }
    if (id === 'rainbow') this.state.mode = 'rainbow';
    if (id === 'static') this.state.mode = 'static';
    if (id === 'pulse') this.pulseAt = ctx.now();
    ctx.push();
  },
};
