import { buffer } from 'node:stream/consumers';

export interface SpeechVoice {
  id: string;
  name: string;
  previewUrl?: string;
}

export interface SpeechRequest {
  text: string;
  voice: string;
  model?: string;
}

/** 默认输出 MP3。指定服务商原生格式时，返回该格式的原始字节。 */
export interface SpeechService<Options = never> {
  listVoices(search?: string): Promise<SpeechVoice[]>;
  synthesize(request: SpeechRequest, options?: Options): Promise<Buffer>;
}

function validate({ text, voice }: SpeechRequest) {
  if (!text.trim() || !voice.trim()) throw new Error('合成文本和音色 ID 不能为空');
}

// 宿主注入 SDK，公共库只要求实际使用的方法，调用方仍保有完整的原生类型。
interface ElevenClient {
  voices: {
    search(query: { search?: string; pageSize: number; nextPageToken?: string }): Promise<{
      voices: { voiceId: string; name?: string; previewUrl?: string }[];
      hasMore: boolean;
      nextPageToken?: string;
    }>;
  };
  textToSpeech: {
    convert(voice: string, request: { text: string; modelId?: string; outputFormat?: 'mp3_44100_128' }): Promise<ReadableStream<Uint8Array>>;
  };
}

export function createElevenLabsSpeech<Client extends ElevenClient>(client: Client) {
  type Options = Omit<Parameters<Client['textToSpeech']['convert']>[1], 'text' | 'modelId'>;
  return {
    client,
    async listVoices(search?: string) {
      const voices: SpeechVoice[] = [];
      const seen = new Set<string>();
      let nextPageToken: string | undefined;
      do {
        const page = await client.voices.search({ search, pageSize: 100, nextPageToken });
        for (const { voiceId, name, previewUrl } of page.voices) {
          voices.push({ id: voiceId, name: name || voiceId, previewUrl });
        }
        if (!page.hasMore) break;
        nextPageToken = page.nextPageToken;
        if (!nextPageToken || seen.has(nextPageToken)) throw new Error('ElevenLabs 音色分页标记无效');
        seen.add(nextPageToken);
      } while (nextPageToken);
      return voices;
    },
    async synthesize(request: SpeechRequest, options?: Options) {
      validate(request);
      const audio = await client.textToSpeech.convert(request.voice, {
        outputFormat: 'mp3_44100_128', ...options, text: request.text, modelId: request.model,
      });
      return buffer(audio);
    },
  } satisfies SpeechService<Options> & { client: Client };
}

/** 千问 SDK 0.1.0 无音色查询方法。默认提供部分 3.1 Flash 系统音色，允许替换或直接传入其他 ID。 */
export const qwenVoices: readonly SpeechVoice[] = [
  { id: 'longanhuan_v3.1', name: '龙安欢' },
  { id: 'longanlingxin_v3.1', name: '龙安灵心' },
  { id: 'longanfengyue_v3.1', name: '龙安风悦' },
  { id: 'xunanchuan_v3.1', name: '许南川' },
  { id: 'yeqinghe_v3.1', name: '叶清禾' },
  { id: 'longjin_v3.1', name: '龙津' },
  { id: 'longnan_v3.1', name: '龙楠' },
  { id: 'longtian_v3.1', name: '龙天' },
];

type QwenFactory = (options: { voice: string; model?: string; parameters?: { format?: 'mp3' } }) => {
  synthesize(text: string): Promise<Buffer>;
  on(event: 'error', listener: (error: Error) => void): unknown;
  close(): void;
};

export function createQwenSpeech<Create extends QwenFactory>(
  createSynthesizer: Create, voices: readonly SpeechVoice[] = qwenVoices,
) {
  type Options = Omit<Parameters<Create>[0], 'voice' | 'model'>;
  return {
    createSynthesizer,
    async listVoices(search = '') {
      const keyword = search.trim().toLowerCase();
      return voices.filter(({ id, name }) => [id, name].some(value => value.toLowerCase().includes(keyword)));
    },
    async synthesize(request: SpeechRequest, options?: Options) {
      validate(request);
      const synth = createSynthesizer({
        ...options, voice: request.voice, model: request.model,
        parameters: { format: 'mp3', ...options?.parameters },
      });
      // 一次性接口也会通过 Promise 拒绝传递错误，避免 SDK 重复打印服务端原文。
      synth.on('error', () => {});
      try {
        return await synth.synthesize(request.text);
      } finally {
        synth.close();
      }
    },
  } satisfies SpeechService<Options> & { createSynthesizer: Create };
}
