import assert from 'node:assert/strict';

export async function enableRetainedVoiceFeatures(context) {
  await context.route('**/app.js',async route=>{
    const response=await route.fetch();
    const source=await response.text();
    assert.ok(source.includes('const VOICE_FEATURES_ENABLED = false;'));
    await route.fulfill({response,body:source.replace('const VOICE_FEATURES_ENABLED = false;','const VOICE_FEATURES_ENABLED = true;')});
  });
}
