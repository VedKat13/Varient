import express from 'express';
import { createApp } from '../server/src/app.js';

const app = createApp({ serveClient: true });
if (typeof app !== 'function' || typeof express !== 'function') {
	throw new Error('Express app could not be initialized for Vercel.');
}

export default app;
