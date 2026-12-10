import server from './api/game.js';
const port = Number(process.env.PORT ?? 3000);
server.listen(port, '127.0.0.1', () => console.log('ws://127.0.0.1:' + port));

