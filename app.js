// Hula Doodle - Step 14: free draw + Challenge mode

// ---------- Page elements ----------
const pad = document.getElementById("pad");
const ctx = pad.getContext("2d");
const tinyCanvas = document.getElementById("tiny");
const tiny = tinyCanvas.getContext("2d", { willReadFrequently: true });
const headline = document.getElementById("headline");
const kicker = document.getElementById("kicker");
const bars = document.getElementById("bars");

const modeFreeButton = document.getElementById("mode-free");
const modeChallengeButton = document.getElementById("mode-challenge");
const challengeBar = document.getElementById("challenge-bar");
const roundLabel = document.getElementById("round-label");
const targetWord = document.getElementById("target-word");
const timerFill = document.getElementById("timer-fill");
const skipButton = document.getElementById("skip");
const resultsBox = document.getElementById("results");
const scoreText = document.getElementById("score");
const drawingsList = document.getElementById("drawings");

// Every line the user draws. Each line is a list of [x, y] points in canvas units (0 to 800).
const strokes = [];
let drawing = false;

// ---------- Challenge settings ----------
const ROUNDS = 5;
const ROUND_SECONDS = 20;
const WIN_CONFIDENCE = 0.6;     // first guess must be at least 60%
const WIN_STREAK = 3;           // ... 3 guesses in a row
const MIN_LINE_LENGTH = 800;    // no wins from a tiny mark

let mode = "free";              // "free" or "challenge"
let words = [];                 // the 5 words for this game
let round = 0;                  // 0 to 4
let results = [];               // { word, won, picture } for each round
let target = "";                // the word to draw now
let streak = 0;                 // correct guesses in a row
let roundActive = false;        // true while the timer runs
let deadline = 0;
let timerId = null;
let nextRoundId = null;

// ---------- 1. Load the model and the 20 names ----------
let model = null;
let labels = [];

async function loadModel() {
  headline.textContent = "Loading the AI...";
  labels = await (await fetch("model/labels.json")).json();
  model = await tf.loadLayersModel("model/model.json");
  headline.textContent = "Draw anything";
}

loadModel().catch((error) => {
  console.error(error);
  headline.textContent = "The model did not load";
});

// ---------- Drawing on the pad ----------
// Pen style: dark lines, 14 wide, with round ends
function setPen() {
  ctx.strokeStyle = "#2B1416";
  ctx.lineWidth = 14;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

// Convert a mouse/finger position on the screen into canvas units (0 to 800)
function toCanvasPoint(event) {
  const box = pad.getBoundingClientRect();
  const x = (event.clientX - box.left) * (pad.width / box.width);
  const y = (event.clientY - box.top) * (pad.height / box.height);
  return [x, y];
}

// Draw every saved line again from the start (used by Undo and Clear)
function redraw() {
  ctx.clearRect(0, 0, pad.width, pad.height);
  setPen();
  for (const line of strokes) {
    ctx.beginPath();
    ctx.moveTo(line[0][0], line[0][1]);
    for (const [x, y] of line) ctx.lineTo(x, y);
    ctx.stroke();
  }
}

// Total length of all lines, in canvas units
function totalLineLength() {
  let total = 0;
  for (const line of strokes) {
    for (let i = 1; i < line.length; i++) {
      total += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    }
  }
  return total;
}

// ---------- 2. Make the 28 x 28 picture, EXACTLY like the training data ----------
function makeTinyPicture() {
  // Find the edges of the drawing
  const points = strokes.flat();
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;

  // Make the longer side 255 units and center it in a 304 x 304 box
  const scale = 255 / Math.max(width, height, 1);
  const moveX = (304 - width * scale) / 2;
  const moveY = (304 - height * scale) / 2;

  // Fill with black, then shrink everything from 304 x 304 down to 28 x 28
  tiny.setTransform(1, 0, 0, 1, 0, 0);
  tiny.fillStyle = "black";
  tiny.fillRect(0, 0, 28, 28);
  tiny.setTransform(28 / 304, 0, 0, 28 / 304, 0, 0);

  // Draw all the lines in white
  tiny.strokeStyle = "white";
  tiny.lineWidth = 16;
  tiny.lineCap = "round";
  tiny.lineJoin = "round";
  for (const line of strokes) {
    tiny.beginPath();
    for (const [x, y] of line) {
      tiny.lineTo((x - left) * scale + moveX, (y - top) * scale + moveY);
    }
    tiny.stroke();
  }

  // Read the 784 pixels. Keep the red value (0-255) and turn it into 0-1.
  const pixels = tiny.getImageData(0, 0, 28, 28).data;
  return Float32Array.from({ length: 784 }, (_, i) => pixels[i * 4] / 255);
}

// ---------- 3. Ask the model and show the top 3 ----------
function showNothing() {
  kicker.textContent = "";
  bars.innerHTML = "";
  if (model) headline.textContent = mode === "challenge" ? "Start drawing!" : "Draw anything";
  tiny.setTransform(1, 0, 0, 1, 0, 0);
  tiny.fillStyle = "black";
  tiny.fillRect(0, 0, 28, 28);
}

function showBars(best) {
  bars.innerHTML = "";
  for (const item of best) {
    const percent = Math.round(item.score * 100);

    const row = document.createElement("div");
    row.className = "bar-row";
    const name = document.createElement("span");
    name.textContent = item.name;
    const value = document.createElement("span");
    value.textContent = `${percent}%`;
    row.append(name, value);

    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.width = `${percent}%`;
    track.appendChild(fill);

    const li = document.createElement("li");
    li.append(row, track);
    bars.appendChild(li);
  }
}

function guess() {
  if (!model) return;                                  // model still loading (or failed)
  if (mode === "challenge" && !roundActive) return;    // between rounds: keep the message
  if (strokes.flat().length < 5) {                     // too little drawing to guess
    streak = 0;
    showNothing();
    return;
  }

  // tf.tidy cleans up the temporary tensors so memory does not grow
  const scores = tf.tidy(() => {
    const input = tf.tensor(makeTinyPicture(), [1, 28, 28, 1]);
    return model.predict(input).dataSync();
  });

  // Pair each score with its name, sort from highest to lowest, keep 3
  const best = Array.from(scores)
    .map((score, i) => ({ name: labels[i], score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  kicker.textContent = "Alam ko na! It is...";
  headline.textContent = best[0].name;
  showBars(best);

  if (mode === "challenge") checkWin(best[0]);
}

// ---------- 4. Guess while drawing, at most once every 90 ms ----------
let lastGuessTime = 0;
let waitingGuess = null;

function guessSoon() {
  const now = performance.now();
  const waited = now - lastGuessTime;
  if (waited >= 90) {
    lastGuessTime = now;
    guess();
  } else if (!waitingGuess) {
    // Too soon: guess once the 90 ms are up, so the last change is never missed
    waitingGuess = setTimeout(() => {
      waitingGuess = null;
      lastGuessTime = performance.now();
      guess();
    }, 90 - waited);
  }
}

// ---------- 5. Challenge mode ----------
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function setMode(newMode) {
  mode = newMode;
  const isChallenge = mode === "challenge";
  modeFreeButton.classList.toggle("active", !isChallenge);
  modeChallengeButton.classList.toggle("active", isChallenge);
  modeFreeButton.setAttribute("aria-pressed", String(!isChallenge));
  modeChallengeButton.setAttribute("aria-pressed", String(isChallenge));
  challengeBar.hidden = !isChallenge;
}

// Stop every challenge timer
function stopChallenge() {
  roundActive = false;
  clearInterval(timerId);
  timerId = null;
  clearTimeout(nextRoundId);
  nextRoundId = null;
  clearTimeout(waitingGuess);
  waitingGuess = null;
}

function startChallenge() {
  if (!model) return;                   // the headline already says "Loading the AI..."
  stopChallenge();
  setMode("challenge");
  resultsBox.hidden = true;
  words = shuffle([...labels]).slice(0, ROUNDS);
  round = 0;
  results = [];
  startRound();
}

function startRound() {
  target = words[round];
  streak = 0;
  strokes.length = 0;
  redraw();

  roundLabel.textContent = `Round ${round + 1} of ${ROUNDS}`;
  targetWord.textContent = target;
  skipButton.disabled = false;
  timerFill.classList.remove("hurry");

  roundActive = true;
  showNothing();
  deadline = performance.now() + ROUND_SECONDS * 1000;
  timerId = setInterval(tick, 150);
  tick();
}

// Runs every 150 ms during a round
function tick() {
  const left = deadline - performance.now();
  const part = Math.max(0, left / (ROUND_SECONDS * 1000));
  timerFill.style.width = `${part * 100}%`;
  timerFill.classList.toggle("hurry", left < 5000);

  if (left <= 0) {
    endRound("time");
    return;
  }
  // Keep guessing while the pen rests, so a finished drawing can still win
  if (!drawing && strokes.length > 0) guessSoon();
}

function checkWin(top) {
  if (!roundActive) return;
  const correct = top.name === target
    && top.score >= WIN_CONFIDENCE
    && totalLineLength() >= MIN_LINE_LENGTH;
  streak = correct ? streak + 1 : 0;
  if (streak >= WIN_STREAK) endRound("won");
}

// how: "won", "time", or "skip"
function endRound(how) {
  if (!roundActive) return;
  stopChallenge();
  drawing = false;
  skipButton.disabled = true;

  results.push({ word: target, won: how === "won", picture: pad.toDataURL("image/png") });

  if (how === "won") {
    kicker.textContent = "Tama! You drew";
    headline.textContent = `${target}!`;
  } else {
    kicker.textContent = how === "time" ? "Time's up! The word was" : "Skipped! The word was";
    headline.textContent = target;
  }

  // Short pause, then the next round (or the score screen)
  nextRoundId = setTimeout(() => {
    nextRoundId = null;
    round++;
    if (round < ROUNDS) startRound();
    else showResults();
  }, 1800);
}

function showResults() {
  const wins = results.filter((r) => r.won).length;
  scoreText.textContent = `Score: ${wins} / ${ROUNDS}`;

  drawingsList.innerHTML = "";
  for (const r of results) {
    const img = document.createElement("img");
    img.src = r.picture;
    img.alt = `Your drawing of ${r.word}`;
    const caption = document.createElement("span");
    caption.className = r.won ? "won" : "lost";
    caption.textContent = `${r.won ? "✓" : "✗"} ${r.word}`;
    const li = document.createElement("li");
    li.append(img, caption);
    drawingsList.appendChild(li);
  }
  resultsBox.hidden = false;
}

function startFreeDraw() {
  stopChallenge();
  setMode("free");
  resultsBox.hidden = true;
  strokes.length = 0;
  redraw();
  showNothing();
}

// In Challenge mode, drawing is only allowed while the timer runs
function canDraw() {
  return mode === "free" || roundActive;
}

// ---------- Pointer events (mouse, finger, and pen) ----------
pad.addEventListener("pointerdown", (event) => {
  if (!canDraw()) return;
  event.preventDefault();
  drawing = true;
  pad.setPointerCapture(event.pointerId);
  strokes.push([toCanvasPoint(event)]);
  redraw();
  guessSoon();
});

pad.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  const line = strokes[strokes.length - 1];
  const [lastX, lastY] = line[line.length - 1];
  const [x, y] = toCanvasPoint(event);
  line.push([x, y]);

  // Draw only the newest small piece
  setPen();
  ctx.beginPath();
  ctx.moveTo(lastX, lastY);
  ctx.lineTo(x, y);
  ctx.stroke();

  guessSoon();
});

function stopDrawing() {
  if (!drawing) return;
  drawing = false;
  guessSoon();
}
pad.addEventListener("pointerup", stopDrawing);
pad.addEventListener("pointercancel", stopDrawing);

// ---------- Buttons ----------
document.getElementById("undo").addEventListener("click", () => {
  if (!canDraw()) return;
  strokes.pop();
  redraw();
  streak = 0;
  guess();
});

document.getElementById("clear").addEventListener("click", () => {
  if (!canDraw()) return;
  strokes.length = 0;
  redraw();
  streak = 0;
  showNothing();
});

skipButton.addEventListener("click", () => endRound("skip"));
modeFreeButton.addEventListener("click", startFreeDraw);
modeChallengeButton.addEventListener("click", startChallenge);
document.getElementById("play-again").addEventListener("click", startChallenge);
document.getElementById("back-free").addEventListener("click", startFreeDraw);

redraw();
showNothing();