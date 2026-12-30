import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
createApp(config).listen(config.port, () => {
  console.log(`BrightBloom is running on http://localhost:${config.port}`);
  if (config.demo) console.log('DEMO MODE: sign-in codes are shown on screen and payments are simulated. Do not use on a live site.');
});
