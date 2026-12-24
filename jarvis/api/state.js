import { app } from "../lib/setup.js";
export const GET = request => app.getState(request);
export const POST = request => app.postState(request);
