let remoteToken = null; // Held in JS memory during session
let ws = null;

function setStatus(text) {
  document.getElementById('conn-status').textContent = text;
}

function connectWs() {
  if (!remoteToken) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws?role=remote&token=${encodeURIComponent(remoteToken)}`);
  ws.onopen = () => setStatus('Connected');
  ws.onclose = (ev) => {
    setStatus(ev.code === 4001 ? 'Session expired' : 'Reconnecting...');
    if (ev.code !== 4001) setTimeout(connectWs, 2500);
  };
}

function sendCmd(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

document.getElementById('pair-btn').onclick = async () => {
  const pin = document.getElementById('pin-input').value.trim();
  const deviceName = document.getElementById('device-name').value.trim();
  const errEl = document.getElementById('pair-error');
  errEl.textContent = '';
  try {
    const resp = await fetch('/api/remote/pair', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({pin, deviceName}),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      errEl.textContent = data.error || 'Pairing failed';
      return;
    }
    remoteToken = data.token;
    document.getElementById('pair-card').classList.add('hidden');
    document.getElementById('remote-pad').classList.remove('hidden');
    connectWs();
  } catch {
    errEl.textContent = 'Network error reaching NovaTV OS';
  }
};

document.querySelectorAll('[data-cmd]').forEach((btn) => {
  btn.onclick = () => sendCmd({type: btn.dataset.cmd});
});

document.getElementById('send-text-btn').onclick = () => {
  const input = document.getElementById('remote-text');
  sendCmd({type: 'text:input', text: input.value});
  input.value = '';
};

const touchpad = document.getElementById('touchpad');
let lastX = null;
let lastY = null;
let moved = false;

touchpad.addEventListener('pointerdown', (e) => {
  lastX = e.clientX;
  lastY = e.clientY;
  moved = false;
  touchpad.setPointerCapture(e.pointerId);
});

touchpad.addEventListener('pointermove', (e) => {
  if (lastX === null) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
    moved = true;
    sendCmd({type: 'touchpad:move', dx, dy});
  }
  lastX = e.clientX;
  lastY = e.clientY;
});

touchpad.addEventListener('pointerup', () => {
  if (!moved) sendCmd({type: 'touchpad:click'});
  lastX = null;
  lastY = null;
});
