'use strict';
/**
 * Buzzer : la preuve que les téléphones parlent à la régie.
 * Le premier qui appuie gagne. Base des votes et des scores du Just Dance.
 */
module.exports = {
  id: 'buzzer',
  title: 'Buzzer',
  order: 3,
  defaultRole: 'player',

  onEnter() {
    this.state = { question: 'Qui buzzera le premier ?', open: true, winner: null, order: [] };
  },

  view(c) {
    const w = this.state.winner;
    if (!this.state.open) {
      return {
        type: 'result',
        label: w && w.id === c.id ? 'Gagné !' : 'Trop tard',
        value: w ? w.name : '—',
      };
    }
    return {
      type: 'pad',
      title: 'Buzzer',
      text: this.state.question,
      big: true,
      buttons: [{ id: 'buzz', label: 'BUZZ', tone: 'hot' }],
    };
  },

  stage(ctx) {
    return {
      type: 'buzzer',
      question: this.state.question,
      winner: this.state.winner,
      order: this.state.order,
      count: ctx.phones().length,
    };
  },

  controls() {
    return [
      { type: 'text', id: 'question', label: 'Question', value: this.state.question },
      { type: 'button', id: 'reset', label: 'Nouvelle manche', tone: 'primary' },
    ];
  },

  act(c, msg, ctx) {
    if (msg.type !== 'press' || msg.target !== 'buzz' || !this.state.open) return;
    this.state.open = false;
    this.state.winner = { id: c.id, name: c.name, slot: c.slot };
    this.state.order.push(c.name);
    ctx.push();
  },

  cmd(id, value, ctx) {
    if (id === 'reset') {
      this.state.open = true;
      this.state.winner = null;
    }
    if (id === 'question') this.state.question = String(value).slice(0, 120);
    ctx.push();
  },
};
