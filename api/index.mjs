// The backend as one Vercel function: the build (vercel.json) compiles backend/src/vercel.ts to backend/dist/vercel.js.
// SERVERLESS must be set before the backend reads its configuration.
process.env.SERVERLESS = "true";
const { default: handler } = await import("../backend/dist/vercel.js");
export default handler;
