import { expectedRelease, verifyRelease } from './release.js';

export default async function setup(config) {
  const expected = await expectedRelease();
  const deadline = Date.now() + 120_000;
  let lastError;
  do {
    try {
      await verifyRelease(config.projects[0].use.baseURL, expected);
      console.log(`HTTPS release ready: ${expected.sha} (HTML and all assets match)`);
      return async () => {
        await verifyRelease(config.projects[0].use.baseURL, expected);
        console.log('HTTPS release unchanged after smoke');
      };
    } catch (error) { lastError = error; }
    if (Date.now() >= deadline) break;
    await new Promise(resolve => setTimeout(resolve, 3_000));
  } while (Date.now() < deadline);
  throw new Error(`Release readiness failed: ${lastError.message}`);
}
