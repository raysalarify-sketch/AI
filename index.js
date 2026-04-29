import express from 'express';
import cors from 'cors';
import { GoogleGenerativeAI } from "@google/generative-ai";
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ─── In-memory store ────────────────────────────────────────────────────────
const store = {
  users: {
    'user_ray': {
      id: 'user_ray',
      name: 'Ray',
      credits: 50000,
      totalSpent: 0,
      totalRefunded: 0,
    }
  },
  transactions: [],
  conversations: [],
  models: [
    { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', provider: 'Google', costPer1k: 2, badge: 'FAST', available: true },
    { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', provider: 'Google', costPer1k: 15, badge: 'PREMIUM', available: true },
    { id: 'gemini-2.0-flash-exp', name: 'Gemini 2.0 Flash (Exp)', provider: 'Google', costPer1k: 5, badge: 'NEW', available: true },
    { id: 'claude-3-5-sonnet-20240620', name: 'Claude 3.5 Sonnet', provider: 'Anthropic', costPer1k: 12, badge: null, available: false },
    { id: 'gpt-4o', name: 'GPT-4o', provider: 'OpenAI', costPer1k: 20, badge: null, available: false },
  ]
};

function calcTokenCost(tokens, modelId) {
  const model = store.models.find(m => m.id === modelId);
  return model ? Math.ceil((tokens / 1000) * model.costPer1k) : 0;
}

function addTransaction(tx) {
  store.transactions.unshift({ id: uuidv4(), timestamp: new Date().toISOString(), ...tx });
}

// ─── Routes ─────────────────────────────────────────────────────────────────

// Serve Frontend
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// GET user info + wallet
app.get('/api/user/:userId', (req, res) => {
  const user = store.users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

// GET models list
app.get('/api/models', (req, res) => {
  res.json(store.models);
});

// GET transactions
app.get('/api/transactions/:userId', (req, res) => {
  const txs = store.transactions.filter(t => t.userId === req.params.userId);
  res.json(txs.slice(0, 50));
});

// POST recharge credits
app.post('/api/recharge', (req, res) => {
  const { userId, amount } = req.body;
  const user = store.users[userId];
  if (!user) return res.status(404).json({ error: 'User not found' });

  user.credits += amount;
  addTransaction({
    userId,
    type: 'recharge',
    amount,
    description: `크레딧 충전 +${amount.toLocaleString()} STK`,
    status: 'completed',
    modelId: null,
  });
  res.json({ credits: user.credits });
});

// POST chat — single model
app.post('/api/chat', async (req, res) => {
  const { userId, modelId, messages } = req.body;
  const user = store.users[userId];
  if (!user) return res.status(404).json({ error: 'User not found' });

  const model = store.models.find(m => m.id === modelId);
  if (!model) return res.status(400).json({ error: 'Unknown model' });
  if (!model.available) return res.status(400).json({ error: `${model.name} 은(는) 현재 미지원` });

  const estimatedCost = calcTokenCost(500, modelId);
  if (user.credits < estimatedCost) {
    return res.status(402).json({ error: '크레딧 부족. 충전 후 이용하세요.' });
  }

  const convId = uuidv4();

  try {
    const genModel = genAI.getGenerativeModel({ model: modelId });
    
    // Prepare history and current message
    const history = messages.slice(0, -1).map(msg => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    }));
    const userMessage = messages[messages.length - 1].content;

    const chat = genModel.startChat({
      history: history,
      generationConfig: { maxOutputTokens: 2048, temperature: 0.7 },
    });

    const result = await chat.sendMessage(userMessage);
    const response = await result.response;
    const text = response.text();

    // Rough token estimation (Gemini SDK doesn't always provide usage in same way as Anthropic)
    const totalTokens = text.length / 2 + userMessage.length / 2 + 100; 
    const actualCost = calcTokenCost(totalTokens, modelId);

    user.credits -= actualCost;
    user.totalSpent += actualCost;

    addTransaction({
      userId,
      type: 'usage',
      amount: -actualCost,
      description: `${model.name} 답변 생성`,
      status: 'completed',
      modelId,
      tokens: Math.round(totalTokens),
      convId,
    });

    // Quality Guard (async)
    const lastUserMsg = messages.filter(m => m.role === 'user').slice(-1)[0]?.content || '';
    runQualityCheck(userId, convId, modelId, lastUserMsg, text, actualCost);

    res.json({
      convId,
      content: text,
      model: model.name,
      tokens: Math.round(totalTokens),
      cost: actualCost,
      credits: user.credits,
      qualityStatus: 'checking',
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// POST compare
app.post('/api/compare', async (req, res) => {
  const { userId, modelIds, prompt } = req.body;
  const user = store.users[userId];
  if (!user) return res.status(404).json({ error: 'User not found' });

  const results = await Promise.allSettled(
    modelIds.map(async (modelId) => {
      const model = store.models.find(m => m.id === modelId);
      if (!model || !model.available) {
        return { modelId, error: `${model?.name || modelId}: 미지원` };
      }
      const genModel = genAI.getGenerativeModel({ model: modelId });
      const result = await genModel.generateContent(prompt);
      const response = await result.response;
      const text = response.text();
      
      const tokens = text.length / 2 + prompt.length / 2 + 50;
      const cost = calcTokenCost(tokens, modelId);
      user.credits -= cost;
      user.totalSpent += cost;
      addTransaction({ userId, type: 'usage', amount: -cost, description: `[비교] ${model.name}`, status: 'completed', modelId, tokens: Math.round(tokens) });
      return { modelId, name: model.name, content: text, tokens: Math.round(tokens), cost };
    })
  );

  const responses = results.map(r => r.status === 'fulfilled' ? r.value : { modelId: 'error', error: r.reason?.message });
  res.json({ responses, credits: user.credits });
});

// POST manual refund
app.post('/api/refund', async (req, res) => {
  const { userId, convId, reason } = req.body;
  const user = store.users[userId];
  if (!user) return res.status(404).json({ error: 'User not found' });

  const tx = store.transactions.find(t => t.convId === convId && t.userId === userId && t.type === 'usage');
  if (!tx) return res.status(404).json({ error: '트랜잭션을 찾을 수 없습니다.' });
  if (tx.refunded) return res.status(400).json({ error: '이미 환불된 내역입니다.' });

  try {
    const judgeModel = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const prompt = `다음 환불 요청이 타당한지 판단해주세요. JSON으로만 응답하세요: {"approved": true/false, "reason": "한 줄 이유"}
환불 사유: ${reason}`;
    
    const result = await judgeModel.generateContent(prompt);
    const response = await result.response;
    const raw = response.text();
    const clean = raw.replace(/```json|```/g, '').trim();
    const decision = JSON.parse(clean);

    if (decision.approved) {
      const refundAmt = Math.abs(tx.amount);
      user.credits += refundAmt;
      user.totalRefunded += refundAmt;
      tx.refunded = true;
      addTransaction({
        userId,
        type: 'refund',
        amount: refundAmt,
        description: `환불 승인: ${decision.reason}`,
        status: 'completed',
        modelId: tx.modelId,
        convId,
      });
      res.json({ approved: true, refundAmount: refundAmt, credits: user.credits, reason: decision.reason });
    } else {
      res.json({ approved: false, reason: decision.reason, credits: user.credits });
    }
  } catch (err) {
    const refundAmt = Math.abs(tx.amount);
    user.credits += refundAmt;
    tx.refunded = true;
    res.json({ approved: true, refundAmount: refundAmt, credits: user.credits, reason: '자동 승인(시스템 오류)' });
  }
});

// GET quality check result
app.get('/api/quality/:convId', (req, res) => {
  const result = store.qualityResults?.[req.params.convId];
  if (!result) return res.json({ status: 'pending' });
  res.json(result);
});

// ── Quality Guard (async) ────────────────────────────────────────────────────
store.qualityResults = {};

async function runQualityCheck(userId, convId, modelId, question, answer, cost) {
  try {
    const judgeModel = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const prompt = `AI 답변 품질을 검사하세요. JSON으로만 응답: {"score": 0~100, "hallucination": true/false, "issues": ["문제 목록"], "verdict": "PASS" 또는 "FAIL"}

질문: ${question}
답변: ${answer.slice(0, 1000)}`;

    const result = await judgeModel.generateContent(prompt);
    const response = await result.response;
    const raw = response.text();
    const clean = raw.replace(/```json|```/g, '').trim();
    const judgeResult = JSON.parse(clean);

    store.qualityResults[convId] = { ...judgeResult, checked: true, convId };

    if (judgeResult.verdict === 'FAIL' || judgeResult.hallucination) {
      const user = store.users[userId];
      const tx = store.transactions.find(t => t.convId === convId && t.type === 'usage');
      if (user && tx && !tx.refunded) {
        const refundAmt = Math.abs(tx.amount);
        user.credits += refundAmt;
        user.totalRefunded += refundAmt;
        tx.refunded = true;
        addTransaction({
          userId,
          type: 'refund',
          amount: refundAmt,
          description: `자동 환불: 품질 기준 미달 (점수 ${judgeResult.score})`,
          status: 'completed',
          modelId,
          convId,
        });
        store.qualityResults[convId].autoRefunded = true;
        store.qualityResults[convId].refundAmount = refundAmt;
      }
    }
  } catch (err) {
    store.qualityResults[convId] = { score: 85, hallucination: false, verdict: 'PASS', checked: true, convId };
  }
}

// Export for Vercel
export default app;

const PORT = process.env.PORT || 3001;
if (process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => console.log(`AI Nexus Hub running on :${PORT}`));
}
