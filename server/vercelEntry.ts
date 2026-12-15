// Entry point for the Vercel serverless function that serves every /api/* route.
// The real-time WebSocket bridge (/live) needs a long-lived server and is not
// available on Vercel; the client falls back to the REST endpoints instead.
import { createApiApp } from './apiApp.ts';

export default createApiApp();
