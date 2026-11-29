type CoachPayload = {
  topic: string;
  question: string;
  fallbackReply: string;
  dailyBudget: number | null;
  todayIntake: number | null;
  goal: string;
  memories: string[];
};

const MAX_BODY_BYTES = 64 * 1024;

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readMemories(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  const memories: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      if (entry.trim()) memories.push(entry.trim());
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const content = readText(record.content ?? record.text ?? record.note);
    const kind = readText(record.kind);
    const status = readText(record.status);
    if (!content) continue;
    if (status && status !== 'active') continue;
    if (kind && kind !== 'constraint' && kind !== 'injury') continue;
    memories.push(content);
  }
  return memories;
}

function toPlainText(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>~|]/g, '')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readNestedNumber(value: unknown, keys: string[]): number | null {
  const direct = readNumber(value);
  if (direct !== null) return direct;
  if (!value || typeof value !== 'object') return null;
  const obj = value as Record<string, unknown>;
  for (const k of keys) {
    const n = readNumber(obj[k]);
    if (n !== null) return n;
  }
  return null;
}

function roundTo(value: number, step: number): number {
  return Math.max(0, Math.round(value / step) * step);
}

function dietAdvice(budget: number | null, intake: number | null, goal: string): string {
  if (budget === null || intake === null) {
    return '想把晚饭安排得更准，先告诉我今天的总预算和已经吃进去的热量，我再按缺口给你搭配具体克数。';
  }
  const gap = Math.round((budget - intake) * 10) / 10;
  if (gap <= 0) {
    return `今天预算 ${budget} 千卡，已经摄入 ${intake} 千卡，超出 ${Math.abs(gap)} 千卡。晚饭就别再补主食和油了，用一份手掌大的瘦肉或鱼虾配两大份蔬菜，口渴就喝水或无糖茶，明天把预算重新拉回来。`;
  }
  // 熟鸡胸约 165 千卡/100 克，熟米饭约 116 千卡/100 克，坚果约 600 千卡/100 克
  const meat = roundTo((gap * 0.35) / 1.65, 5);
  const rice = roundTo((gap * 0.45) / 1.16, 5);
  const nuts = roundTo((gap * 0.2) / 6, 5);
  const goalLine = goal ? `按你的目标（${goal}）来看，` : '';
  return `今天预算 ${budget} 千卡，已经摄入 ${intake} 千卡，晚饭还有 ${gap} 千卡的空间。${goalLine}可以这样配：鸡胸肉或瘦牛肉约 ${meat} 克，熟米饭约 ${rice} 克，再加一小把坚果约 ${nuts} 克，蔬菜放开吃。先按这个量吃，睡前不饿、第二天训练有劲，就是合适的缺口。`;
}

function plateauAdvice(): string {
  return '平台期先别急着加片，问题通常不在意志，而在容量和恢复。接下来两周把每个主项控制在三到五组、每组留一次余力，孤立动作各减一两组；同一肌群两次训练之间至少隔四十八小时，睡眠尽量七小时以上。如果同一个重量连续三周都卡在相同次数，就安排一周减载，重量降一成，再一点点爬回来。';
}

function liftAdvice(query: string, shoulderRisk: boolean, memories: string[]): string {
  const focus = /卧推/.test(query)
    ? '卧推'
    : /下拉|引体/.test(query)
      ? '下拉'
      : /深蹲/.test(query)
        ? '深蹲'
        : /硬拉/.test(query)
          ? '硬拉'
          : /推举/.test(query)
            ? '推举'
            : '主项';

  const injury = memories.find((memory) => /伤|痛|不适|疼|敏感|避免|不能/.test(memory));
  const caution = shoulderRisk
    ? '你之前的记录里提到肩部对过顶和推举比较敏感，所以这段时间优先用哑铃卧推、坐姿下拉这类轨迹可控的动作，暂时避开颈后推举和过顶推举，肩膀一有不适就停。'
    : injury
      ? `记录里提到过「${injury.slice(0, 40)}」，练之前先做足热身，避开会诱发不适的角度，宁可少做一组也别硬顶。`
      : '动作轨迹先稳住，肩胛收紧、下放控制两秒，别用惯性抢次数。';

  return `${focus}想突破，关键是把上次做满的组数变成下一次的起点。${caution}能稳定做满目标次数后，就加最小的重量：杠铃加 2.5 公斤，哑铃加 1 到 2 公斤，新重量先做满组数，再追求次数。一次只改一个变量，进步会更稳。`;
}

function composeCoachReply(payload: CoachPayload): string {
  const query = `${payload.topic} ${payload.question}`;
  const shoulderRisk = payload.memories.some((memory) => memory.includes('肩') && /过顶|推举|颈后/.test(memory));
  if (payload.fallbackReply && payload.fallbackReply.length >= 28) {
    const extra = shoulderRisk && /肩|推举|卧推/.test(query) && !payload.fallbackReply.includes('肩')
      ? '另外记得你左肩有旧伤，热身先把肩袖激活开，避开过顶推举。'
      : '';
    return toPlainText(`${payload.fallbackReply}${extra}`);
  }
  const parts: string[] = [];
  if (payload.fallbackReply) parts.push(payload.fallbackReply);

  const dietIntent = /吃|饮食|热量|蛋白|晚饭|晚餐|宵夜|加餐|缺口|摄入|碳水|脂肪|卡路里/.test(query);
  const plateauIntent = /平台|停滞|瓶颈|不涨|卡住|没进步|上不去|突破不了/.test(query);
  const liftIntent = /卧推|下拉|引体|划船|深蹲|硬拉|推举|渐进|加重|加片|突破/.test(query);

  if (dietIntent) {
    parts.push(dietAdvice(payload.dailyBudget, payload.todayIntake, payload.goal));
  }
  if (plateauIntent) parts.push(plateauAdvice());
  if (liftIntent) parts.push(liftAdvice(query, shoulderRisk, payload.memories));

  if (!parts.length) {
    parts.push('把你想问的训练动作、热量缺口或下一餐打算发给我，我会结合你最近三十天的手账记录给你具体建议。');
  }
  return toPlainText(parts.join('\n\n'));
}

async function askUpstream(payload: CoachPayload): Promise<string | null> {
  const apiKey = Deno.env.get('LLM_API_KEY');
  const baseUrl = Deno.env.get('LLM_BASE_URL');
  if (!apiKey || !baseUrl) return null;

  const endpoint = /\/chat\/completions$/.test(baseUrl)
    ? baseUrl
    : `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const model = Deno.env.get('LLM_MODEL') ?? 'gpt-4o-mini';
  const system = '你是 FitCheck 的中文健身教练。用自然、亲切、口语化的纯文本中文回答，禁止使用任何 Markdown 符号（例如井号、星号、短横线、反引号、大于号），不要输出列表编号。只能引用用户提供的真实数字，绝不能编造或改动它们。';
  const user = [
    payload.topic ? `主题：${payload.topic}` : '',
    payload.question ? `问题：${payload.question}` : '',
    payload.fallbackReply ? `系统草稿（可以润色，但不得改动其中的真实数字）：${payload.fallbackReply}` : '',
    payload.dailyBudget !== null ? `每日热量预算：${payload.dailyBudget} 千卡` : '',
    payload.todayIntake !== null ? `今日已摄入：${payload.todayIntake} 千卡` : '',
    payload.goal ? `目标：${payload.goal}` : '',
    payload.memories.length ? `需要避开的旧伤或约束：${payload.memories.join('；')}` : '',
  ].filter(Boolean).join('\n');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.6,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) return null;
    const data = await response.json() as {
      choices?: Array<{ message?: { content?: unknown } }>;
      response?: unknown;
      output_text?: unknown;
    };
    const raw = readText(data.choices?.[0]?.message?.content) || readText(data.response) || readText(data.output_text);
    return raw ? toPlainText(raw) : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'GET') {
    return jsonResponse({ ok: true, service: 'fitcheck-qoder-coach', runtime: 'qoder-sites-edge' });
  }

  if (req.method !== 'POST') {
    return jsonResponse(
      { ok: false, error: 'method_not_allowed', message: '只支持 GET 和 POST' },
      405,
      { allow: 'GET, POST' },
    );
  }

  const declaredLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'payload_too_large', message: '请求体不能超过 64KB' }, 400);
  }

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_body', message: '无法读取请求体' }, 400);
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'payload_too_large', message: '请求体不能超过 64KB' }, 400);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse({ ok: false, error: 'invalid_json', message: '请求体必须是 JSON 对象' }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json', message: '请求体必须是合法 JSON' }, 400);
  }

  if (body.action !== 'coach') {
    return jsonResponse(
      { ok: false, error: 'unknown_action', message: `未知的 action：${String(body.action ?? '')}` },
      400,
    );
  }

  const payload: CoachPayload = {
    topic: readText(body.topic),
    question: readText(body.question),
    fallbackReply: readText(body.fallbackReply),
    dailyBudget: readNestedNumber(body.dailyBudget, ['targetKcal', 'dailyExpenditureKcal', 'kcal']),
    todayIntake: readNestedNumber(body.todayIntake, ['kcal', 'calories', 'totalKcal']),
    goal: readText(body.goal),
    memories: readMemories(body.memories),
  };

  const upstreamReply = await askUpstream(payload);
  const reply = upstreamReply || composeCoachReply(payload);
  return jsonResponse({ ok: true, reply, source: 'qoder-edge-coach' });
});
