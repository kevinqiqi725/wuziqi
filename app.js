const BOARD_SIZE = 15;
const EMPTY = "";
const BLACK = "black";
const WHITE = "white";
const POLL_INTERVAL = 1200;

const boardEl = document.querySelector("#board");
const statusText = document.querySelector("#statusText");
const roleText = document.querySelector("#roleText");
const turnText = document.querySelector("#turnText");
const connectionBadge = document.querySelector("#connectionBadge");
const blackInfo = document.querySelector("#blackInfo");
const whiteInfo = document.querySelector("#whiteInfo");
const moveCountEl = document.querySelector("#moveCount");
const roomCodeText = document.querySelector("#roomCodeText");
const roomInput = document.querySelector("#roomInput");
const connectionHint = document.querySelector("#connectionHint");
const toast = document.querySelector("#toast");

const localBtn = document.querySelector("#localBtn");
const resetBtn = document.querySelector("#resetBtn");
const createRoomBtn = document.querySelector("#createRoomBtn");
const joinRoomBtn = document.querySelector("#joinRoomBtn");
const copyRoomBtn = document.querySelector("#copyRoomBtn");

let board = createEmptyBoard();
let currentTurn = BLACK;
let gameOver = false;
let winningCells = [];
let mode = "local";
let localMark = null;
let roomCode = "";
let peerConnection = null;
let dataChannel = null;
let connected = false;
let pollTimer = null;
let toastTimer = null;

const rtcConfig = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

renderBoard();
updateUi();

localBtn.addEventListener("click", () => {
  closePeer();
  mode = "local";
  localMark = null;
  roomCode = "";
  connected = false;
  resetGame(false);
  showToast("已切回本地双人模式。");
});

resetBtn.addEventListener("click", () => {
  resetGame(true);
});

createRoomBtn.addEventListener("click", async () => {
  try {
    closePeer();
    resetGame(false);
    mode = "online";
    localMark = BLACK;
    roomCode = randomRoomCode();
    setupPeerConnection();
    dataChannel = peerConnection.createDataChannel("gomoku");
    setupDataChannel(dataChannel);

    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    await waitForIceGathering(peerConnection);
    await api(`/api/rooms/${roomCode}`, {
      method: "POST",
      body: { offer: peerConnection.localDescription },
    });

    startHostPolling();
    updateUi();
    showToast(`房间 ${roomCode} 已创建，把房间号发给朋友。`);
  } catch (error) {
    showError("创建房间失败", error);
  }
});

joinRoomBtn.addEventListener("click", async () => {
  try {
    const code = normalizeRoomCode(roomInput.value);
    if (!code) {
      showToast("请输入 4 位房间号。");
      return;
    }

    closePeer();
    resetGame(false);
    mode = "online";
    localMark = WHITE;
    roomCode = code;
    setupPeerConnection();
    peerConnection.addEventListener("datachannel", (event) => {
      dataChannel = event.channel;
      setupDataChannel(dataChannel);
    });

    const room = await api(`/api/rooms/${roomCode}`);
    if (!room.offer) {
      throw new Error("没有找到这个房间，确认房间号是否正确。");
    }

    await peerConnection.setRemoteDescription(room.offer);
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    await waitForIceGathering(peerConnection);
    await api(`/api/rooms/${roomCode}/answer`, {
      method: "POST",
      body: { answer: peerConnection.localDescription },
    });

    connectionHint.textContent = "已提交加入请求，正在自动连接房主。";
    updateUi();
    showToast("已加入房间，正在连接。");
  } catch (error) {
    showError("加入房间失败", error);
    mode = "local";
    localMark = null;
    roomCode = "";
    updateUi();
  }
});

copyRoomBtn.addEventListener("click", async () => {
  if (!roomCode) {
    showToast("请先创建房间。");
    return;
  }

  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try {
    await navigator.clipboard.writeText(link);
    showToast("房间链接已复制。");
  } catch {
    showToast(`房间号是 ${roomCode}，也可以手动发给朋友。`);
  }
});

roomInput.addEventListener("input", () => {
  roomInput.value = normalizeRoomCode(roomInput.value);
});

const initialRoom = new URLSearchParams(location.search).get("room");
if (initialRoom) {
  roomInput.value = normalizeRoomCode(initialRoom);
}

function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(EMPTY));
}

function renderBoard() {
  boardEl.innerHTML = "";

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const cell = document.createElement("button");
      cell.className = "cell";
      cell.type = "button";
      cell.dataset.row = row;
      cell.dataset.col = col;
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-label", `${row + 1} 行 ${col + 1} 列`);
      cell.addEventListener("click", () => handleCellClick(row, col));
      boardEl.appendChild(cell);
    }
  }

  paintBoard();
}

function paintBoard() {
  const winKeySet = new Set(winningCells.map(([row, col]) => `${row}-${col}`));

  [...boardEl.children].forEach((cell) => {
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    const mark = board[row][col];
    cell.innerHTML = "";
    cell.classList.toggle("win", winKeySet.has(`${row}-${col}`));

    if (mark) {
      const stone = document.createElement("span");
      stone.className = `stone ${mark}`;
      stone.setAttribute("aria-hidden", "true");
      cell.appendChild(stone);
      cell.setAttribute("aria-label", `${row + 1} 行 ${col + 1} 列，${mark === BLACK ? "黑棋" : "白棋"}`);
    } else {
      cell.setAttribute("aria-label", `${row + 1} 行 ${col + 1} 列，空位`);
    }
  });
}

function handleCellClick(row, col) {
  if (gameOver) {
    showToast("这一局已经结束啦，点“重新开局”再来一盘。");
    return;
  }

  if (board[row][col]) {
    showToast("这里已经有棋子了。");
    return;
  }

  if (mode === "online") {
    if (!connected) {
      showToast("还没有连接成功，等房间状态变成 P2P 已连接。");
      return;
    }

    if (currentTurn !== localMark) {
      showToast("还没轮到你哦。");
      return;
    }
  }

  const moveMark = currentTurn;
  applyMove(row, col, moveMark);
  sendMessage({ type: "move", row, col, mark: moveMark });
}

function applyMove(row, col, mark, fromRemote = false) {
  if (board[row][col] || gameOver) {
    return;
  }

  board[row][col] = mark;
  const result = findWinner(row, col, mark);
  if (result) {
    gameOver = true;
    winningCells = result;
    paintBoard();
    updateUi(`${labelFor(mark)}连成五子，赢啦！`);
    showToast(`${labelFor(mark)}胜利，撒花！`);
    return;
  }

  if (getMoveCount() === BOARD_SIZE * BOARD_SIZE) {
    gameOver = true;
    paintBoard();
    updateUi("棋盘下满了，平局。");
    showToast("平局，也很可爱。");
    return;
  }

  currentTurn = opposite(mark);
  paintBoard();
  updateUi(fromRemote ? "收到对方落子。" : undefined);
}

function findWinner(row, col, mark) {
  const directions = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];

  for (const [dr, dc] of directions) {
    const line = [[row, col]];
    collectDirection(line, row, col, dr, dc, mark);
    collectDirection(line, row, col, -dr, -dc, mark);

    if (line.length >= 5) {
      return line;
    }
  }

  return null;
}

function collectDirection(line, row, col, dr, dc, mark) {
  let nextRow = row + dr;
  let nextCol = col + dc;

  while (
    nextRow >= 0 &&
    nextRow < BOARD_SIZE &&
    nextCol >= 0 &&
    nextCol < BOARD_SIZE &&
    board[nextRow][nextCol] === mark
  ) {
    line.push([nextRow, nextCol]);
    nextRow += dr;
    nextCol += dc;
  }
}

function resetGame(shouldNotifyPeer) {
  board = createEmptyBoard();
  currentTurn = BLACK;
  gameOver = false;
  winningCells = [];
  paintBoard();
  updateUi();

  if (shouldNotifyPeer && mode === "online" && connected) {
    sendMessage({ type: "reset" });
  }
}

function setupPeerConnection() {
  peerConnection = new RTCPeerConnection(rtcConfig);
  connected = false;

  peerConnection.addEventListener("connectionstatechange", () => {
    const state = peerConnection.connectionState;
    if (state === "connected") {
      connected = true;
      stopPolling();
      connectionHint.textContent = "P2P 已连接。黑棋先手，轮到自己时点击棋盘落子。";
      sendMessage({ type: "sync", board, currentTurn, gameOver });
      showToast("P2P 连接成功，可以开局啦。");
    } else if (["failed", "disconnected", "closed"].includes(state)) {
      connected = false;
      if (state !== "closed") {
        showToast("连接断开了，可以重新创建房间。");
      }
    }
    updateUi();
  });
}

function setupDataChannel(channel) {
  channel.addEventListener("open", () => {
    connected = true;
    stopPolling();
    connectionHint.textContent = "P2P 已连接。黑棋先手，轮到自己时点击棋盘落子。";
    sendMessage({ type: "sync", board, currentTurn, gameOver });
    updateUi();
    showToast("联机通道已打开。");
  });

  channel.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    handlePeerMessage(message);
  });

  channel.addEventListener("close", () => {
    connected = false;
    updateUi();
  });
}

function handlePeerMessage(message) {
  if (message.type === "move") {
    applyMove(message.row, message.col, message.mark, true);
    return;
  }

  if (message.type === "reset") {
    resetGame(false);
    showToast("对方重新开局了。");
    return;
  }

  if (message.type === "sync") {
    board = Array.isArray(message.board) ? message.board : createEmptyBoard();
    currentTurn = message.currentTurn || BLACK;
    gameOver = Boolean(message.gameOver);
    winningCells = [];
    paintBoard();
    updateUi("已同步对局。");
  }
}

function sendMessage(message) {
  if (dataChannel && dataChannel.readyState === "open") {
    dataChannel.send(JSON.stringify(message));
  }
}

function startHostPolling() {
  stopPolling();
  connectionHint.textContent = `房间 ${roomCode} 已创建，等待朋友输入房间号加入。`;
  pollTimer = window.setInterval(async () => {
    try {
      const room = await api(`/api/rooms/${roomCode}`);
      if (room.answer && peerConnection && !peerConnection.currentRemoteDescription) {
        await peerConnection.setRemoteDescription(room.answer);
        connectionHint.textContent = "收到朋友加入请求，正在自动连接。";
        updateUi();
      }
    } catch (error) {
      console.warn("轮询房间失败", error);
    }
  }, POLL_INTERVAL);
}

function stopPolling() {
  if (pollTimer) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function closePeer() {
  stopPolling();

  if (dataChannel) {
    dataChannel.close();
  }

  if (peerConnection) {
    peerConnection.close();
  }

  dataChannel = null;
  peerConnection = null;
  connected = false;
  roomCodeText.textContent = "----";
  connectionHint.textContent = "小提示：两端打开同一个局域网地址，房主创建房间后把 4 位房间号发给朋友。";
}

function waitForIceGathering(connection) {
  if (connection.iceGatheringState === "complete") {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const timeoutId = window.setTimeout(resolve, 4000);
    connection.addEventListener("icegatheringstatechange", () => {
      if (connection.iceGatheringState === "complete") {
        window.clearTimeout(timeoutId);
        resolve();
      }
    });
  });
}

async function api(path, options = {}) {
  const signalServer = String(window.GOMOKU_SIGNAL_SERVER || "").replace(/\/$/, "");
  const url = signalServer ? `${signalServer}${path}` : path;
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(payload.error || "服务器请求失败");
  }

  return payload;
}

function updateUi(customStatus) {
  const moveCount = getMoveCount();
  const turnLabel = labelFor(currentTurn);
  const onlineRole = localMark ? `你执${labelFor(localMark)}` : "联机模式";

  roleText.textContent = mode === "online" ? onlineRole : "本地双人";
  blackInfo.textContent = mode === "online" && localMark === BLACK ? "你" : "先手";
  whiteInfo.textContent = mode === "online" && localMark === WHITE ? "你" : "后手";
  moveCountEl.textContent = String(moveCount);
  roomCodeText.textContent = roomCode || "----";
  turnText.textContent = gameOver ? "本局结束" : `${turnLabel}回合`;
  connectionBadge.textContent = mode === "online" ? (connected ? "P2P 已连接" : "等待连接") : "未联机";
  connectionBadge.classList.toggle("connected", connected);

  if (customStatus) {
    statusText.textContent = customStatus;
  } else if (gameOver) {
    statusText.textContent = "本局已经结束，可以重新开局。";
  } else if (mode === "online" && !connected) {
    statusText.textContent = localMark === BLACK ? `房间 ${roomCode} 等待朋友加入。` : `正在加入房间 ${roomCode}。`;
  } else if (mode === "online") {
    statusText.textContent = currentTurn === localMark ? "轮到你落子。" : "等待对方落子。";
  } else {
    statusText.textContent = `${turnLabel}落子。`;
  }
}

function randomRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function normalizeRoomCode(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 4);
}

function getMoveCount() {
  return board.flat().filter(Boolean).length;
}

function opposite(mark) {
  return mark === BLACK ? WHITE : BLACK;
}

function labelFor(mark) {
  return mark === BLACK ? "黑棋" : "白棋";
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("show");
  }, 2400);
}

function showError(prefix, error) {
  console.error(prefix, error);
  showToast(`${prefix}：${error.message || "请稍后再试"}`);
}
