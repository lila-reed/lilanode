import { z } from 'zod';

/** 百炼音色设计与音色查询共用同一端点。 */
const DEFAULT_ENDPOINT = 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/customization';
const DEFAULT_TIMEOUT_MS = 60_000;

export interface QwenVoiceDesignOptions {
  /** 可选的北京业务空间专属地址。 */
  endpoint?: string;
  /** 包含读取响应体的总超时。 */
  timeoutMs?: number;
}

const DESIGN = z.object({
  targetModel: z.string().trim().min(1), voicePrompt: z.string().trim().min(1).max(500),
  previewText: z.string().trim().min(15).max(200), prefix: z.string().regex(/^[A-Za-z0-9]{1,10}$/),
  language: z.enum(['zh', 'en']), sampleRate: z.union([z.literal(16000), z.literal(24000), z.literal(48000)]),
});
const CREATED = z.object({
  voice_id: z.string(), target_model: z.string().optional(),
  preview_audio: z.object({ data: z.base64().min(1), response_format: z.literal('wav').optional() }),
});
const LIST = z.object({
  voice_list: z.array(z.object({
    voice_id: z.string(), target_model: z.string().optional(), status: z.string().optional(), gmt_create: z.string().optional(),
  })),
});

/** 仅返回可供选择的音色元数据，不传递云端保存的提示词。 */
export interface QwenDesignedVoice {
  voiceId: string;
  targetModel: string;
  status: string;
  createdAt: string;
}

function safeEndpoint(endpoint: string): string {
  let url: URL;
  try { url = new URL(endpoint); } catch { throw new Error('音色设计 endpoint 无效'); }
  const allowedHost = url.hostname === 'dashscope.aliyuncs.com'
    || /^[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com$/i.test(url.hostname);
  if (url.protocol !== 'https:' || !allowedHost || url.port || url.username || url.password || url.search || url.hash
    || url.pathname !== '/api/v1/services/audio/tts/customization') {
    throw new Error('音色设计 endpoint 无效');
  }
  return url.toString();
}

/** 创建音色会产生云端资源，不自动重试。错误中不传递上游响应或请求头。 */
export function createQwenVoiceDesign(apiKey: string, fetchImpl: typeof fetch = fetch, options: QwenVoiceDesignOptions = {}) {
  if (!apiKey.trim()) throw new Error('千问 API key 不能为空');
  const endpoint = safeEndpoint(options.endpoint ?? DEFAULT_ENDPOINT);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('音色设计 timeoutMs 无效');

  async function post<T>(schema: z.ZodType<T>, input: object, parameters?: object): Promise<T> {
    const signal = AbortSignal.timeout(timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST', redirect: 'error', signal,
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'voice-enrollment', input, parameters }),
      });
    } catch {
      throw new Error(signal.aborted ? '音色设计请求超时' : '音色设计网络请求失败');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`音色设计请求失败（HTTP ${response.status}）`);
    }
    const payload = await response.json().catch(() => undefined);
    if (signal.aborted) throw new Error('音色设计请求超时');
    const parsed = z.object({ output: schema, code: z.never().optional() }).safeParse(payload);
    if (!parsed.success) throw new Error('音色设计响应无效');
    return parsed.data.output;
  }

  return {
    /** 以描述和台词创建绑定指定合成模型的音色，并返回 WAV 预览。 */
    async create(request: z.infer<typeof DESIGN>) {
      const parsed = DESIGN.safeParse(request);
      if (!parsed.success) throw new Error('音色设计参数无效');
      const input = parsed.data;
      const output = await post(CREATED, {
        action: 'create_voice', target_model: input.targetModel, voice_prompt: input.voicePrompt,
        preview_text: input.previewText, prefix: input.prefix, language_hints: [input.language],
      }, { sample_rate: input.sampleRate, response_format: 'wav' });
      const voiceId = output.voice_id;
      const targetModel = output.target_model ?? input.targetModel;
      const audio = output.preview_audio.data;
      if (!voiceId.startsWith(`${input.targetModel}-vd-`)
        || targetModel !== input.targetModel) {
        throw new Error('音色设计响应缺少必需字段');
      }
      return { voiceId, targetModel, audio };
    },
    /** 以零为起点查询，过滤复刻音色之前判断是否有下一页。 */
    async list(pageIndex: number, pageSize: number): Promise<{ voices: QwenDesignedVoice[]; hasMore: boolean }> {
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || !Number.isInteger(pageSize) || pageSize < 1) {
        throw new Error('音色列表分页参数无效');
      }
      const output = await post(LIST, { action: 'list_voice', page_index: pageIndex, page_size: pageSize });
      const raw = output.voice_list;
      const voices = raw.flatMap(item => {
        const voiceId = item.voice_id;
        if (!voiceId.includes('-vd-')) return [];
        const targetModel = item.target_model ?? voiceId.split('-vd-')[0];
        return [{ voiceId, targetModel, status: item.status ?? '', createdAt: item.gmt_create ?? '' }];
      });
      return { voices, hasMore: raw.length >= pageSize };
    },
  };
}
