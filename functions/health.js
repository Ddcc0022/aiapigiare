// functions/health.js — health endpoint cho Pages Function
import worker from "../worker/src/index.js";

export const onRequest = async (context) => {
  return worker.fetch(context.request, context.env, context);
};
