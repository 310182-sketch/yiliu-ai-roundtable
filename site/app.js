const AGENTS = [
  { id: 'strategist', name: '沐沐', role: '策略師', mark: '沐', bg: '#fff1e8', fg: '#bd744d', tag: '定義目標' },
  { id: 'challenger', name: '以安', role: '挑戰者', mark: '安', bg: '#eef1fb', fg: '#6474ad', tag: '檢查盲點' },
  { id: 'researcher', name: 'Nori', role: '研究員', mark: 'N', bg: '#eaf5f2', fg: '#4d8978', tag: '補上證據' },
  { id: 'synthesizer', name: 'Atlas', role: '整理師', mark: 'A', bg: '#f2edfa', fg: '#8265a8', tag: '收斂行動' }
];
const INITIAL_TOPIC = '如何用 AI 減少小團隊的會議準備時間？';
const SEED_MESSAGES = [
  { agent: 'strategist', round: 1, text: '先把目標說得具體一點：希望每週少花時間準備會議，同時維持決策品質。與其從「導入 AI」出發，不如先找出最耗時的準備環節。' },
  { agent: 'challenger', round: 1, text: '我同意聚焦準備時間，但要小心只看省了幾分鐘。如果會議紀錄不完整，大家可能反而花更多時間補上下文，這也該納入評估。' },
  { agent: 'researcher', round: 1, text: '可以先回看最近四週的會議：準備耗時、會後追問次數、決策延遲。這些基準資料會幫我們判斷，問題究竟卡在哪個環節。' },
  { agent: 'synthesizer', round: 1, text: '先選一場固定週會試跑兩週。AI 協助整理會前摘要與待決清單，人仍確認議程和決策；週末再比較時間與追問數，決定要不要擴大。' }
];

const $ = id => document.getElementById(id);
const topicField = $('topic');
const thread = $('thread');
const storageKey = 'yiliu-roundtable-v2';
let state = {
  topic: INITIAL_TOPIC,
  messages: SEED_MESSAGES.map(message => ({ ...message })),
  active: AGENTS.map(agent => agent.id),
  round: 1,
  thinking: false,
  currentAgent: null,
  seededDemo: true
};
let modelStatus = { configured: false, connected: false, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' };
let apiMode = 'detecting';

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
  if (saved && typeof saved.topic === 'string' && Array.isArray(saved.messages) && Array.isArray(saved.active)) {
    state.topic = saved.topic;
    state.messages = saved.messages;
    state.active = saved.active.filter(id => AGENTS.some(agent => agent.id === id));
    state.round = Number.isInteger(saved.round) ? Math.max(1, saved.round) : 1;
    state.seededDemo = saved.seededDemo === true || (saved.seededDemo === undefined && saved.messages.length === SEED_MESSAGES.length && saved.messages.every((message, index) => message.text === SEED_MESSAGES[index].text));
  }
} catch {}

function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      topic: state.topic, messages: state.messages, active: state.active,
      round: state.round, seededDemo: state.seededDemo
    }));
  } catch {}
}

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  let body = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) throw new Error(body.error || `本機服務回覆 ${response.status}`);
  return body;
}

function providerEndpoint() {
  const base = modelStatus.baseUrl.replace(/\/+$/, '');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

async function completeWithProvider(messages, maxTokens = 700) {
  if (!modelStatus.apiKey) throw new Error('請先輸入模型服務的 API 金鑰。');
  let response;
  try {
    response = await fetch(providerEndpoint(), {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${modelStatus.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelStatus.model, messages, temperature: 0.7, max_tokens: maxTokens, stream: false })
    });
  } catch {
    throw new Error('無法從這個網站連上模型服務。請確認 API 網址正確，且服務允許瀏覽器跨網域連線。');
  }
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    const reason = data?.error?.message || `服務回覆 ${response.status}`;
    throw new Error(`模型服務錯誤：${String(reason).slice(0, 260)}`);
  }
  const content = data?.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.map(part => part?.text || '').join('') : content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('模型沒有傳回文字，請確認模型名稱和服務設定。');
  return text.trim();
}

function updateModelStatus() {
  const status = $('connectionStatus');
  const dot = document.createElement('i'); dot.className = 'status-dot';
  dot.style.background = modelStatus.connected ? '#69a47d' : '#d4a34e';
  status.replaceChildren(dot, document.createTextNode(modelStatus.connected ? `已連接 · ${modelStatus.model}` : modelStatus.configured ? `金鑰已設定 · ${modelStatus.model}` : '尚未連接模型 · 範例對話'));
  $('settingsButtonText').textContent = modelStatus.configured ? '模型設定' : '連接模型';
  $('baseUrlInput').value = modelStatus.baseUrl || 'https://api.deepseek.com/v1';
  $('modelInput').value = modelStatus.model || 'deepseek-chat';
  $('clearSettings').hidden = !modelStatus.configured;
  $('apiKeyInput').required = !modelStatus.configured;
  if (apiMode === 'browser') {
    $('keyPrivacyNote').textContent = '金鑰只保存在此分頁的記憶體，請勿使用共享電腦。請求會直接從瀏覽器送往你填入的模型服務，不會送到網站主機；重新整理後需重新輸入。';
    $('footerPrivacy').textContent = '公開網站模式：模型金鑰只保存在目前分頁記憶體';
  } else {
    $('keyPrivacyNote').textContent = '金鑰會儲存在這台電腦，只由本機服務轉送給你選擇的模型服務，不會回傳到網頁。';
    $('footerPrivacy').textContent = 'API 金鑰儲存在這台電腦的本機設定中';
  }
  if (modelStatus.configured && state.seededDemo) {
    state.messages = [];
    state.round = 0;
    state.seededDemo = false;
    renderThread(); updateSummary(); saveState();
  }
}

async function refreshModelStatus() {
  try {
    modelStatus = await apiRequest('/api/status');
    apiMode = 'backend';
    updateModelStatus();
    if (!modelStatus.configured) openSettings();
  } catch {
    apiMode = 'browser';
    modelStatus = { configured: false, connected: false, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' };
    updateModelStatus();
  }
}

function openSettings() {
  $('settingsFeedback').textContent = '';
  $('settingsFeedback').classList.remove('success');
  $('apiKeyInput').value = '';
  $('settingsBackdrop').hidden = false;
  $('apiKeyInput').focus();
}
function closeSettings() { $('settingsBackdrop').hidden = true; }

function renderAgents() {
  const list = $('agentList');
  list.replaceChildren();
  AGENTS.forEach(agent => {
    const label = document.createElement('label');
    label.className = 'agent-option' + (state.active.includes(agent.id) ? '' : ' off');
    const icon = document.createElement('span');
    icon.className = 'person-icon'; icon.style.background = agent.bg; icon.style.color = agent.fg; icon.textContent = agent.mark;
    const copy = document.createElement('span'); copy.className = 'person-copy';
    const name = document.createElement('span'); name.className = 'person-name'; name.textContent = agent.name;
    const role = document.createElement('span'); role.className = 'person-role'; role.textContent = agent.role;
    copy.append(name, role);
    const input = document.createElement('input'); input.type = 'checkbox'; input.checked = state.active.includes(agent.id);
    input.setAttribute('aria-label', `邀請 ${agent.name}（${agent.role}）`);
    input.addEventListener('change', () => {
      state.active = input.checked ? [...state.active, agent.id] : state.active.filter(id => id !== agent.id);
      renderAgents(); saveState();
    });
    label.append(icon, copy, input); list.append(label);
  });
  updateCounts();
}

function addDayDivider() {
  const divider = document.createElement('div');
  divider.className = 'day-divider'; divider.textContent = '討論開始'; return divider;
}

function renderMessage(message) {
  const isUser = message.agent === 'user';
  const agent = AGENTS.find(item => item.id === message.agent) || { name: 'AI', role: '討論夥伴', mark: 'AI', bg: '#edf1ed', fg: '#526454', tag: '回應' };
  const item = document.createElement('article'); item.className = 'message' + (isUser ? ' user' : '');
  const avatar = document.createElement('div'); avatar.className = 'message-avatar';
  avatar.style.background = isUser ? '#e9efe9' : agent.bg;
  avatar.style.color = isUser ? '#58705d' : agent.fg;
  avatar.textContent = isUser ? '你' : agent.mark;
  const body = document.createElement('div'); body.className = 'message-body';
  const meta = document.createElement('div'); meta.className = 'message-meta';
  const name = document.createElement('strong'); name.textContent = isUser ? '你' : agent.name;
  const role = document.createElement('span'); role.textContent = isUser ? '補充想法' : agent.role;
  const tag = !isUser ? document.createElement('span') : null;
  if (tag) { tag.className = 'agent-tag'; tag.textContent = agent.tag; }
  const time = document.createElement('span'); time.textContent = message.time || '剛剛';
  meta.append(name, role); if (tag) meta.append(tag); meta.append(time);
  const bubble = document.createElement('div'); bubble.className = 'message-bubble'; bubble.textContent = message.text;
  body.append(meta, bubble); item.append(avatar, body); return item;
}

function renderThread() {
  thread.replaceChildren(addDayDivider());
  if (!state.messages.length) {
    const empty = document.createElement('div'); empty.className = 'empty-state';
    empty.textContent = '討論室已準備好，先輸入問題或開始新一輪。'; thread.append(empty);
  } else state.messages.forEach(message => thread.append(renderMessage(message)));
  if (state.thinking) {
    const agent = AGENTS.find(item => item.id === state.currentAgent) || AGENTS.find(item => state.active.includes(item.id)) || AGENTS[0];
    const typingMessage = document.createElement('div'); typingMessage.className = 'message';
    const avatar = document.createElement('div'); avatar.className = 'message-avatar'; avatar.style.background = agent.bg; avatar.style.color = agent.fg; avatar.textContent = agent.mark;
    const body = document.createElement('div'); body.className = 'message-body';
    const meta = document.createElement('div'); meta.className = 'message-meta';
    const name = document.createElement('strong'); name.textContent = agent.name;
    const label = document.createElement('span'); label.textContent = '正在整理想法…'; meta.append(name, label);
    const dots = document.createElement('div'); dots.className = 'typing'; dots.setAttribute('aria-label', 'AI 正在思考');
    for (let index = 0; index < 3; index++) dots.append(document.createElement('span'));
    body.append(meta, dots); typingMessage.append(avatar, body); thread.append(typingMessage);
  }
  $('messageCount').textContent = `${state.messages.length} 則訊息`;
  $('roundLabel').textContent = `第 ${Math.max(1, state.round)} 輪`;
  thread.scrollTop = thread.scrollHeight;
}

function updateCounts() {
  const count = state.active.length;
  $('participantCount').textContent = `${count} 位參與者`;
  $('rosterCount').textContent = `${count} 位已加入`;
  $('startButton').disabled = count === 0 || state.thinking;
  $('sendButton').disabled = count === 0 || state.thinking;
  $('newSession').disabled = state.thinking;
  $('threadStatus').textContent = state.thinking ? 'AI 正在交流' : (count ? '討論進行中' : '請加入至少一位角色');
}

function focusText() { return topicField.value.trim() || '目前的討論主題'; }

function updateSummary() {
  const focus = state.topic.trim() || '這項提議';
  const hasSeveralMessages = state.messages.filter(message => message.agent !== 'user').length > 2;
  $('consensus').textContent = hasSeveralMessages
    ? `先用小範圍試行「${focus}」，並把目標轉成短期可觀察的結果。`
    : `先釐清「${focus}」要改善的對象與結果，再決定如何開始。`;
  $('caution').textContent = '同時記錄可能的副作用和反例，避免只看單一指標就做判斷。';
  $('nextStep').textContent = '選一個小規模情境，記錄目前基準，約定兩週後依結果檢視。';
}

function syncTopic() {
  state.topic = focusText();
  $('discussionTitle').textContent = state.topic;
  $('sessionName').textContent = state.topic.length > 18 ? state.topic.slice(0, 18) + '…' : state.topic;
  updateSummary(); saveState();
}

function prepareRealDiscussion() {
  if (state.seededDemo) {
    state.messages = []; state.round = 0; state.seededDemo = false;
    renderThread();
  }
}

function modelHistory() {
  return state.messages.slice(-20).map(message => {
    if (message.agent === 'user') return { role: 'user', content: message.text };
    const agent = AGENTS.find(item => item.id === message.agent);
    return { role: 'assistant', content: `${agent ? `${agent.name}（${agent.role}）` : '討論夥伴'}：${message.text}` };
  });
}

async function askAgent(agent, prompt) {
  const history = modelHistory();
  let text;
  if (apiMode === 'backend') {
    const response = await apiRequest('/api/chat', {
      method: 'POST', body: JSON.stringify({ agent, prompt, history })
    });
    text = response.text;
  } else {
    const roleProfiles = {
      strategist: '你是策略師沐沐。先釐清目標、對象和成功指標，提出可執行方向。',
      challenger: '你是挑戰者以安。檢查假設、代價、反例和可能副作用，保持建設性。',
      researcher: '你是研究員 Nori。指出需要哪些證據、基準或使用者資料，區分已知與未知。',
      synthesizer: '你是整理師 Atlas。承接前面的觀點，整理共識、分歧和清楚的下一步。'
    };
    const system = `${roleProfiles[agent.id]}\n請使用繁體中文簡潔回答（約 70 至 130 字），直接對討論內容提出一個有用貢獻。閱讀前文並承接其他角色，不要虛構外部查證或聲稱已執行動作。`;
    text = await completeWithProvider([
      { role: 'system', content: system }, ...history,
      { role: 'user', content: prompt }
    ]);
  }
  modelStatus.connected = true;
  updateModelStatus();
  return text;
}

async function inviteAgents(prompt) {
  const participants = AGENTS.filter(agent => state.active.includes(agent.id));
  for (const agent of participants) {
    state.currentAgent = agent.id;
    renderThread();
    const text = await askAgent(agent, prompt);
    state.messages.push({ agent: agent.id, round: state.round, text, time: '剛剛' });
    renderThread(); saveState(); updateSummary();
  }
}

function setThinking(value) {
  state.thinking = value;
  if (!value) state.currentAgent = null;
  $('startButton').querySelector('span').textContent = value ? 'AI 正在討論…' : '讓 AI 再談一輪';
  updateCounts(); renderThread();
}

async function runRound() {
  if (state.thinking || !state.active.length) return;
  if (!modelStatus.configured) { openSettings(); return; }
  syncTopic(); prepareRealDiscussion(); state.round += 1; setThinking(true);
  try {
    await inviteAgents(`請就討論主題「${state.topic}」提出你的看法。承接前文，提供具體且不重複的觀點。`);
  } catch (error) {
    toast(error.message || '無法取得模型回覆，請檢查連線設定。');
  } finally {
    setThinking(false); updateSummary(); saveState();
  }
}

async function sendMessage() {
  const input = $('messageInput'); const text = input.value.trim();
  if (!text || state.thinking || !state.active.length) return;
  if (!modelStatus.configured) { openSettings(); return; }
  syncTopic(); prepareRealDiscussion();
  state.messages.push({ agent: 'user', text });
  input.value = ''; input.style.height = '24px'; state.round += 1;
  setThinking(true); saveState();
  try {
    await inviteAgents('請直接回應使用者最新的補充，並自然承接前面的討論。');
  } catch (error) {
    toast(error.message || '無法取得模型回覆，請檢查連線設定。');
  } finally {
    setThinking(false); updateSummary(); saveState();
  }
}

function toast(message) {
  const element = $('toast'); element.textContent = message; element.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => element.classList.remove('show'), 2800);
}

function summaryText() {
  return `議流｜討論摘要\n主題：${state.topic}\n\n共同方向：${$('consensus').textContent}\n\n還要留意：${$('caution').textContent}\n\n建議下一步：${$('nextStep').textContent}`;
}

topicField.addEventListener('input', syncTopic);
document.querySelectorAll('.suggestion').forEach(button => button.addEventListener('click', () => {
  topicField.value = button.dataset.topic; syncTopic(); topicField.focus();
}));
$('startButton').addEventListener('click', runRound);
$('sendButton').addEventListener('click', sendMessage);
$('openSettings').addEventListener('click', openSettings);
$('closeSettings').addEventListener('click', closeSettings);
$('settingsBackdrop').addEventListener('click', event => { if (event.target === $('settingsBackdrop')) closeSettings(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('settingsBackdrop').hidden) closeSettings(); });
$('messageInput').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); }
});
$('messageInput').addEventListener('input', event => {
  event.target.style.height = '24px'; event.target.style.height = Math.min(event.target.scrollHeight, 95) + 'px';
});

$('settingsForm').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = $('saveSettings'); const feedback = $('settingsFeedback');
  feedback.textContent = ''; feedback.classList.remove('success');
  submit.disabled = true; submit.textContent = '正在儲存與測試…';
  try {
    const enteredKey = $('apiKeyInput').value || modelStatus.apiKey || '';
    const nextSettings = { baseUrl: $('baseUrlInput').value.trim(), model: $('modelInput').value.trim(), apiKey: enteredKey };
    if (apiMode === 'browser' && new URL(nextSettings.baseUrl).protocol !== 'https:') {
      throw new Error('公開網站需使用 HTTPS 的模型 API 網址。');
    }
    if (apiMode === 'backend') {
      modelStatus = await apiRequest('/api/settings', { method: 'POST', body: JSON.stringify(nextSettings) });
    } else {
      if (!nextSettings.apiKey) throw new Error('請填入服務提供的 API 金鑰。');
      modelStatus = { ...nextSettings, configured: true, connected: false };
    }
    $('apiKeyInput').value = ''; updateModelStatus();
    try {
      if (apiMode === 'backend') {
        await apiRequest('/api/test', { method: 'POST', body: '{}' });
      } else {
        await completeWithProvider([
          { role: 'system', content: '請使用繁體中文簡短回覆。' },
          { role: 'user', content: '這是連線測試，請只回覆「連線成功」。' }
        ], 32);
      }
      modelStatus.connected = true; updateModelStatus();
      feedback.textContent = `連線成功，已連上 ${modelStatus.model}。`;
      feedback.classList.add('success'); toast('AI 模型已連線');
      setTimeout(closeSettings, 800);
    } catch (error) {
      modelStatus.connected = false; updateModelStatus();
      feedback.textContent = `設定已儲存，但連線測試失敗：${error.message}`;
    }
  } catch (error) {
    feedback.textContent = error.message || '無法儲存模型設定。';
  } finally {
    submit.disabled = false; submit.textContent = '儲存並測試連線';
  }
});

$('clearSettings').addEventListener('click', async () => {
  const feedback = $('settingsFeedback');
  try {
    if (apiMode === 'backend') {
      modelStatus = await apiRequest('/api/settings', { method: 'DELETE' });
    } else {
      modelStatus = { configured: false, connected: false, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '' };
    }
    modelStatus.connected = false;
    updateModelStatus(); feedback.textContent = '已清除已儲存的模型金鑰。'; feedback.classList.remove('success');
  } catch (error) { feedback.textContent = error.message || '無法清除設定。'; }
});

$('newSession').addEventListener('click', () => {
  state.messages = []; state.round = 0; state.topic = focusText(); state.seededDemo = false;
  $('discussionTitle').textContent = state.topic;
  $('sessionName').textContent = state.topic.length > 18 ? state.topic.slice(0, 18) + '…' : state.topic;
  renderThread(); updateSummary(); saveState(); toast('新討論已準備好');
});

$('copySummary').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(summaryText()); toast('摘要已複製'); }
  catch { toast('無法存取剪貼簿，請手動選取摘要'); }
});

topicField.value = state.topic;
$('discussionTitle').textContent = state.topic;
$('sessionName').textContent = state.topic.length > 18 ? state.topic.slice(0, 18) + '…' : state.topic;
renderAgents(); renderThread(); updateSummary(); refreshModelStatus();
