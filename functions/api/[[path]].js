// functions/api/[[path]].js — Pages Function bọc toàn bộ backend worker
// Dùng lại worker/src/index.js (fetch handler)
import worker from "../../worker/src/index.js";

export const onRequest = async (context) => {
  return worker.fetch(context.request, context.env, context);
};
