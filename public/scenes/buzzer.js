(function (root, factory) {
  const scene = factory();
  if (typeof module === 'object' && module.exports) module.exports = scene;
  else (root.RegieScenes = root.RegieScenes || []).push(scene);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Buzzer : le premier qui appuie gagne. Base des votes et des scores.
  return {
    id: 'buzzer',
    title: 'Buzzer',
    order: 3,
    defaultRole: 'player',

    onEnter() {
      this.state = { question: 'Qui buzzera le premier ?', open: true, winner: null, order: [] };
    },

    view(c) {
      const s = this.state;
      if (!s.open) {
        return {
          type: 'result',
          label: s.winner && s.winner.id === c.id ? 'Gagné !' : 'Trop tard',
          value: s.winner ? s.winner.name : '—',
        };
      }
      return {
        type: 'pad',
        title: 'Buzzer',
        text: s.question,
        big: true,
        buttons: [{ id: 'buzz', label: 'BUZZ', tone: 'hot' }],
      };
    },

    stage(ctx) {
      const s = this.state;
      return {
        type: 'buzzer',
        question: s.question,
        winner: s.winner,
        order: s.order,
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
      const s = this.state;
      if (msg.type !== 'press' || msg.target !== 'buzz' || !s.open) return;
      s.open = false;
      s.winner = { id: c.id, name: c.name, slot: c.slot };
      s.order.push(c.name);
      ctx.push();
    },

    cmd(id, value, ctx) {
      const s = this.state;
      if (id === 'reset') {
        s.open = true;
        s.winner = null;
      }
      if (id === 'question') s.question = String(value).slice(0, 120);
      ctx.push();
    },
  };
});
