import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQwenVoiceDesign, isQwenCloneAudio } from './voice_design.js';

test('validates clone URL and bounded base64 audio without large regex work', () => {
  assert.equal(isQwenCloneAudio('https://audio.example.org/sample.wav'), true);
  assert.equal(isQwenCloneAudio('http://user:pass@audio.example.org/a.wav'), false);
  assert.equal(isQwenCloneAudio('ftp://audio.example.org/a.wav'), false);
  assert.equal(isQwenCloneAudio('data:audio/wav;base64,YWJj'), true);
  assert.equal(isQwenCloneAudio('data:audio/mpeg;base64,'), false);
  assert.equal(isQwenCloneAudio('data:audio/wav;base64,@@@'), false);
  assert.equal(isQwenCloneAudio(`data:audio/mp4;base64,${'A'.repeat(14 * 1024 * 1024)}`), false);
});

test('clones from URL and local data URL, hiding transport details', async () => {
  const requests: any[] = [];
  const client = createQwenVoiceDesign('private-key', async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ output: { voice_id: 'qwen3-tts-flash-host-unique', target_model: 'qwen3-tts-flash' } });
  });
  const audioUrl = 'https://audio.example.org/voice.wav';
  assert.deepEqual(await client.clone({ targetModel: 'qwen3-tts-flash', prefix: 'host', audio: audioUrl }), {
    voiceId: 'qwen3-tts-flash-host-unique', targetModel: 'qwen3-tts-flash',
  });
  await client.clone({ targetModel: 'qwen3-tts-flash', prefix: 'host', audio: 'data:audio/wav;base64,YWJj' });
  assert.equal(requests[0].input.audio, audioUrl);
  assert.equal(requests[0].input.action, 'create_voice');
  assert.equal(requests[0].input.target_model, 'qwen3-tts-flash');
  assert.equal(requests[1].input.audio, 'data:audio/wav;base64,YWJj');
  let calls = 0;
  const broken = createQwenVoiceDesign('private-key', async () => { calls++; throw new Error('private-key and URL leaked'); });
  await assert.rejects(broken.clone({ targetModel: 'cosy', prefix: 'voice', audio: audioUrl }), error =>
    error instanceof Error && !error.message.includes('private-key') && !error.message.includes(audioUrl));
  assert.equal(calls, 1);
});

test('creates WAV preview with API fields and hides transport errors', async () => {
  let called: RequestInit | undefined;
  const client = createQwenVoiceDesign('secret', async (_url, init) => {
    called = init;
    return Response.json({ output: { voice_id: 'cosy-vd-demo-1', target_model: 'cosy', preview_audio: { data: 'd2F2' } } });
  });
  const result = await client.create({ targetModel: 'cosy', voicePrompt: 'calm', previewText: '这里是一段用于验证音色设计接口的预览台词。', prefix: 'demo', language: 'zh', sampleRate: 24000 });
  assert.deepEqual(result, { voiceId: 'cosy-vd-demo-1', targetModel: 'cosy', audio: 'd2F2' });
  assert.equal((called?.headers as Record<string, string>).authorization, 'Bearer secret');
  assert.deepEqual(JSON.parse(String(called?.body)), { model: 'voice-enrollment', input: {
    action: 'create_voice', target_model: 'cosy', voice_prompt: 'calm', preview_text: '这里是一段用于验证音色设计接口的预览台词。', prefix: 'demo', language_hints: ['zh'],
  }, parameters: { sample_rate: 24000, response_format: 'wav' } });
  const broken = createQwenVoiceDesign('secret', async () => { throw new Error('secret token in raw error'); });
  await assert.rejects(broken.list(0, 10), error => error instanceof Error && !error.message.includes('secret token'));
});

test('lists only designed voices, uses zero-based pagination, and reports raw page fullness', async () => {
  let request: any;
  const client = createQwenVoiceDesign('secret', async (_url, init) => {
    request = JSON.parse(String(init?.body));
    return Response.json({ output: { voice_list: [
      { voice_id: 'cosy-vd-abc', status: 'OK', gmt_create: '2026-12-17' },
      { voice_id: 'cloned-voice', status: 'OK', gmt_create: '2026-12-16' },
    ] } });
  });
  const page = await client.list(0, 2);
  assert.deepEqual(request.input, { action: 'list_voice', page_index: 0, page_size: 2 });
  assert.deepEqual(page, { voices: [{ voiceId: 'cosy-vd-abc', targetModel: 'cosy', status: 'OK', createdAt: '2026-12-17' }], hasMore: true });
});

test('optionally lists mixed clone pages and preserves raw pagination semantics', async () => {
  const client = createQwenVoiceDesign('secret', async () => Response.json({ output: { voice_list: [
    { voice_id: 'qwen3-tts-flash-vd-demo-id' },
    { voice_id: 'qwen3-tts-flash-host-unique' },
  ] } }));
  const page = await client.list(3, 2, true);
  assert.deepEqual(page.voices.map(voice => [voice.voiceId, voice.targetModel]), [
    ['qwen3-tts-flash-vd-demo-id', 'qwen3-tts-flash'],
    ['qwen3-tts-flash-host-unique', 'qwen3-tts-flash'],
  ]);
  assert.equal(page.hasMore, true);
});

test('refuses unsafe endpoints, unexpected models and invalid previews without retries', async () => {
  const input = {
    targetModel: 'qwen-audio-3.1-tts-flash', voicePrompt: '清晰自然的青年女声',
    previewText: '这里是一段用于验证音色设计接口的预览台词。', prefix: 'demo', language: 'zh', sampleRate: 24000,
  } as const;
  const voice_id = input.targetModel + '-vd-demo-1';
  assert.throws(() => createQwenVoiceDesign('secret', undefined, { endpoint: 'https://example.org/' }));
  for (const output of [
    { voice_id, target_model: 'other', preview_audio: { data: 'd2F2' } },
    { voice_id, preview_audio: { data: 'invalid!' } },
    { voice_id, preview_audio: { data: 'd2F2', response_format: 'pcm' } },
  ]) {
    let calls = 0;
    const client = createQwenVoiceDesign('secret', async () => {
      calls++;
      return Response.json({ output });
    });
    await assert.rejects(client.create(input), /音色设计/);
    assert.equal(calls, 1);
  }
});
