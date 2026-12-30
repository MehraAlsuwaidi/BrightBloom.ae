// Vercel's entry point. Running it yourself uses server/index.js instead (npm start).
import express from 'express';
import { loadConfig } from './server/config.js';
import { createApp } from './server/app.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(createApp(loadConfig()));

export default app;
