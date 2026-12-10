const questionCount = 5;

function leaders(game) {
  const highest = Math.max(...Object.values(game.scores));
  return game.order.filter(id => highest > 0 && game.scores[id] === highest);
}

function finish(game, winner = null) {
  game.active = false;
  game.deadline = null;
  game.winner = winner;
}

export function createRace(questions, duration, wrongAnswer) {
  const question = game => questions[game.deck[game.round - 1]];
  function next(game, now, player = null) {
    game.reveal = { number: game.round, answer: question(game).answer, player };
    if (player) game.scores[player]++;
    if (game.round === game.total) {
      const winners = leaders(game);
      return finish(game, winners.length === 1 ? winners[0] : null);
    }
    game.round++;
    game.deadline = now + duration;
  }

  return {
    race: true,
    start(_mode, ids, now) {
      const pool = questions.map((_, index) => index);
      const deck = Array.from({ length: questionCount }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      return { active: true, simultaneous: true, order: ids, words: [], deck,
        scores: Object.fromEntries(ids.map(id => [id, 0])), round: 1, total: questionCount,
        deadline: now + duration, reveal: null, winner: null };
    },
    tick(game, now) {
      if (game?.active && now >= game.deadline) next(game, now);
    },
    leave(game, id) {
      if (!game?.active || !game.order.includes(id)) return;
      game.order = game.order.filter(player => player !== id);
      delete game.scores[id];
      if (game.order.length < 2) finish(game, game.order[0]);
    },
    end: finish,
    submit(game, id, action, value, now, round) {
      if (!game?.active || !game.order.includes(id)) throw Error('진행 중인 라운드에 참가해야 합니다.');
      if (round !== game.round || now >= game.deadline) throw Error('문제가 바뀌었습니다. 새 문제를 확인하세요.');
      if (action !== 'word') throw Error('이 게임에서는 패스할 수 없습니다.');
      if (value.normalize('NFC') !== question(game).answer) throw Error(wrongAnswer);
      next(game, now, id);
    },
    view(game) {
      if (!game) return game;
      const { deck, ...publicGame } = game;
      return { ...publicGame, prompt: question(game).prompt };
    },
  };
}

